import {
    freeClubSelectionSchema,
    type IBillingHistory,
    type IBillingOffer,
    type IBillingSummary,
    subscriptionCancellationSchema,
    type TFreeClubChoice,
} from '@pickflick/contracts';

import {
    matchRoute,
    readJson,
    rejectMethod,
    sendError,
    sendJson,
    type TMockRequest,
    type TMockResponse,
} from './mock-http.ts';

const ROUTES = {
    '': 'GET',
    '/offer': 'GET',
    '/invoices': 'GET',
    '/checkout': 'POST',
    '/portal': 'POST',
    '/free-club': 'PUT',
    '/cancellation': 'PUT',
} as const;
const failedReads = new Set<string>();
const changes = new Map<string, { freeClubId?: string; cancelAtPeriodEnd?: boolean }>();

function summary(token: string): IBillingSummary {
    const hasSubscription = /billing-(?:pro|overdue|cancelled|pending)/u.test(token);
    let status: IBillingSummary['status'] = hasSubscription ? 'ACTIVE' : null;
    if (token.includes('overdue')) status = 'PAYMENT_OVERDUE';
    if (token.includes('pending')) status = 'PENDING';
    const plan = hasSubscription && status !== 'PENDING' ? 'PRO' : 'FREE';
    const usage = token.includes('custom-limits')
        ? { members: 9, freeMemberLimit: 10, otherFreeMemberLimit: 6 }
        : { members: 5, freeMemberLimit: 8, otherFreeMemberLimit: 8 };
    return {
        isEnabled: !token.includes('disabled'),
        plan,
        status,
        periodStart: hasSubscription ? '2026-11-25T12:00:00.000Z' : null,
        periodEnd: hasSubscription ? '2026-12-25T12:00:00.000Z' : null,
        paidThrough: hasSubscription && status !== 'PENDING' ? '2026-12-25T12:00:00.000Z' : null,
        cancelAtPeriodEnd: changes.get(token)?.cancelAtPeriodEnd ?? token.includes('cancelled'),
        hasCustomer: hasSubscription,
        hasCheckout: token.includes('pending'),
        freeClubId: changes.get(token)?.freeClubId ?? null,
        usage: {
            administeredClubs: token.includes('choice') ? 2 : 1,
            clubs: [
                {
                    id: '10000000-0000-4000-8000-000000000031',
                    name: 'Friday Night Film Club',
                    members: usage.members,
                    memberLimit: plan === 'PRO' ? 16 : usage.freeMemberLimit,
                    freeMemberLimit: usage.freeMemberLimit,
                },
                ...(token.includes('choice')
                    ? [
                          {
                              id: '10000000-0000-4000-8000-000000000032',
                              name: 'Sunday Cinema',
                              members: 9,
                              memberLimit: plan === 'PRO' ? 16 : usage.otherFreeMemberLimit,
                              freeMemberLimit: usage.otherFreeMemberLimit,
                          },
                      ]
                    : []),
            ],
        },
    };
}

function buildHistory(request: TMockRequest, token: string): IBillingHistory {
    const cursor = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams.get('cursor');
    const history: IBillingHistory = {
        invoices: summary(token).hasCustomer
            ? [
                  {
                      id: cursor ? 'invoice_previous' : 'invoice_latest',
                      amount: 605,
                      currency: 'eur',
                      status: summary(token).status === 'PENDING' ? 'open' : 'paid',
                      createdAt: '2026-11-25T12:00:00.000Z',
                      documentUrl: 'https://invoice.stripe.com/test-fixture',
                  },
              ]
            : [],
        nextCursor: summary(token).hasCustomer && !cursor ? 'invoice_latest' : null,
    };
    return history;
}

function sendBillingFailure(response: TMockResponse, route: string, token: string): boolean {
    if (route === '' && token.includes('choice-outage')) {
        sendError(
            response,
            token.includes('timeout') ? 504 : 503,
            'SERVICE_UNAVAILABLE',
            'billing',
        );
        return true;
    }
    if (token.includes('billing-retry') && !failedReads.has(token)) {
        failedReads.add(token);
        sendError(response, 503, 'SERVICE_UNAVAILABLE', 'billing');
        return true;
    }
    if (token.includes('billing-failure') && route !== '') {
        sendError(response, 503, 'SERVICE_UNAVAILABLE', 'billing');
        return true;
    }
    return false;
}

export function handleBilling(
    request: TMockRequest,
    response: TMockResponse,
    pathname: string,
    token?: string,
): boolean {
    const route = matchRoute(pathname, '/billing', ROUTES);
    if (route === undefined) return false;
    if (
        rejectMethod(
            request,
            response,
            ...(route === '/free-club' ? (['GET', 'PUT'] as const) : [ROUTES[route]]),
        )
    )
        return true;
    if (route === '/offer') {
        const offer: IBillingOffer = {
            isEnabled: Boolean(token?.includes('billing') && !token.includes('disabled')),
        };
        sendJson(response, 200, offer);
        return true;
    }
    if (!token?.startsWith('valid-')) {
        sendError(response, 401, 'UNAUTHORIZED', 'billing');
        return true;
    }
    if (route === '/free-club' && request.method === 'GET') {
        const { plan, freeClubId, usage } = summary(token);
        const choice: TFreeClubChoice = { plan, freeClubId, usage };
        sendJson(response, 200, choice);
        return true;
    }
    if (sendBillingFailure(response, route, token)) return true;
    if (route === '/free-club' || route === '/cancellation') {
        readJson(request, (body) => {
            const parsed =
                route === '/free-club'
                    ? freeClubSelectionSchema.safeParse(body)
                    : subscriptionCancellationSchema.safeParse(body);
            if (!parsed.success) return sendError(response, 400, 'VALIDATION_FAILED', 'billing');
            if ('clubId' in parsed.data)
                changes.set(token, { ...changes.get(token), freeClubId: parsed.data.clubId });
            else
                changes.set(token, {
                    ...changes.get(token),
                    cancelAtPeriodEnd: parsed.data.cancelAtPeriodEnd,
                });
            response.writeHead(204).end();
        });
    } else if (route === '') sendJson(response, 200, summary(token));
    else if (route === '/invoices') {
        sendJson(response, 200, buildHistory(request, token));
    } else
        sendJson(response, 201, {
            url: `http://127.0.0.1:41730/settings?tab=subscription&checkout=${route === '/checkout' ? 'returned' : 'portal'}`,
        });
    return true;
}
