import type { IAdminOverview } from '@pickflick/contracts';

import {
    rejectMethod,
    sendError,
    sendJson,
    type TMockRequest,
    type TMockResponse,
} from './mock-http.ts';

export function handleAdmin(request: TMockRequest, response: TMockResponse): boolean {
    if (request.url !== '/admin/overview') return false;
    if (rejectMethod(request, response, 'GET')) return true;
    const token = request.headers.cookie?.match(/pickflick.session_token=([^;]+)/u)?.[1];
    if (!token?.startsWith('valid')) sendError(response, 401, 'UNAUTHORIZED', 'admin-auth');
    else if (!token.includes('app-admin')) sendError(response, 403, 'FORBIDDEN', 'admin-role');
    else if (token.includes('unavailable'))
        sendError(response, 503, 'SERVICE_UNAVAILABLE', 'admin-unavailable');
    else sendOverview(response, token);
    return true;
}

function sendOverview(response: TMockResponse, token: string) {
    const population = token.includes('empty') ? 0 : 1;
    const isDelayed = token.includes('delayed');
    const overview: IAdminOverview = {
        generatedAt: '2026-11-30T12:00:00.000Z',
        monthStart: '2026-11-01T00:00:00.000Z',
        totals: {
            users: 2846 * population,
            clubs: 418 * population,
            pro: 612 * population,
            free: 2234 * population,
            newUsers: 42 * population,
            newClubs: 31 * population,
            recurringRevenueCents: 300000 * population,
        },
        activity: {
            registrations: 8 * population,
            clubsCreated: 2 * population,
            sessionsCreated: 12 * population,
            subscriptionUpdates: 4 * population,
        },
        billing: {
            oldestReconciledAt: population === 0 ? null : '2026-11-30T11:45:00.000Z',
            unreconciled: 0,
            overdue: isDelayed ? 2 : 0,
            failures: isDelayed ? 1 : 0,
            pendingEvents: isDelayed ? 3 : 0,
        },
        health: {
            status: isDelayed ? 'not_ready' : 'ready',
            checks: [
                { name: 'database', status: 'up' },
                { name: 'objectStorage', status: isDelayed ? 'down' : 'up' },
            ],
        },
    };
    if (token.includes('loading')) setTimeout(() => sendJson(response, 200, overview), 1500);
    else sendJson(response, 200, overview);
}
