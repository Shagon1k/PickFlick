import type {
    IAdminOverview,
    IAdminUser,
    IAdminUsers,
    IAdminUserStatusResult,
    TAdminUserStatusRequest,
} from '@pickflick/contracts';

import { handleAdminClubs } from './admin-clubs.ts';
import { handleAdminSettings } from './admin-settings.ts';
import {
    readJson,
    rejectMethod,
    sendError,
    sendJson,
    type TMockRequest,
    type TMockResponse,
} from './mock-http.ts';

export function handleAdmin(request: TMockRequest, response: TMockResponse): boolean {
    const url = new URL(request.url ?? '/', 'http://mock.invalid');
    if (
        url.pathname !== '/admin/overview' &&
        url.pathname !== '/admin/users' &&
        url.pathname !== '/admin/settings' &&
        url.pathname !== '/admin/clubs' &&
        !/^\/admin\/clubs\/[^/]+\/(targets|operation)$/u.test(url.pathname) &&
        !/^\/admin\/users\/[^/]+\/status$/u.test(url.pathname)
    )
        return false;
    const isMutation = url.pathname.endsWith('/status') || url.pathname.endsWith('/operation');
    if (
        url.pathname !== '/admin/settings' &&
        rejectMethod(request, response, isMutation ? 'PUT' : 'GET')
    )
        return true;
    const token = request.headers.cookie?.match(/pickflick.session_token=([^;]+)/u)?.[1];
    if (!token?.startsWith('valid')) sendError(response, 401, 'UNAUTHORIZED', 'admin-auth');
    else if (!token.includes('app-admin')) sendError(response, 403, 'FORBIDDEN', 'admin-role');
    else if (token.includes('unavailable'))
        sendError(response, 503, 'SERVICE_UNAVAILABLE', 'admin-unavailable');
    else if (url.pathname === '/admin/overview') sendOverview(response, token);
    else if (url.pathname === '/admin/settings') handleAdminSettings(request, response, token);
    else if (url.pathname.startsWith('/admin/clubs'))
        handleAdminClubs(request, response, token, url);
    else if (isMutation) updateUser(request, response, token, url.pathname.split('/')[3]!);
    else sendUsers(response, token, url);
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

const usersByToken = new Map<string, IAdminUser[]>();
const receipts = new Map<string, IAdminUserStatusResult>();

function getUsers(token: string) {
    let users = usersByToken.get(token);
    if (!users) {
        const names = [
            'Alexey Gurinovich',
            'Maya Chen',
            'Daniel Kim',
            'Sarah Miller',
            'Liam Patel',
            'Emma Rossi',
        ];
        users = names.map((displayName, index) => ({
            id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, '0')}`,
            displayName,
            email: `${displayName.split(' ')[0]!.toLowerCase()}@example.invalid`,
            appRole: index === 0 ? 'APP_ADMIN' : 'USER',
            plan: index % 2 === 0 ? 'PRO' : 'FREE',
            clubCount: index + 1,
            createdAt: '2026-02-12T12:00:00.000Z',
            status: index === 4 ? 'SUSPENDED' : 'ACTIVE',
        }));
        usersByToken.set(token, users);
    }
    return users;
}

function sendUsers(response: TMockResponse, token: string, url: URL) {
    const query = url.searchParams.get('q')?.toLowerCase() ?? '';
    const status = url.searchParams.get('status') ?? 'ALL';
    const items = token.includes('empty')
        ? []
        : getUsers(token).filter(
              (user) =>
                  `${user.displayName} ${user.email}`.toLowerCase().includes(query) &&
                  (status === 'ALL' || status === user.status),
          );
    const data: IAdminUsers = { items, total: items.length, page: 1, pages: 1 };
    if (token.includes('loading')) setTimeout(() => sendJson(response, 200, data), 1500);
    else sendJson(response, 200, data);
}

function updateUser(request: TMockRequest, response: TMockResponse, token: string, id: string) {
    readJson<TAdminUserStatusRequest>(request, (body) => {
        const previous = receipts.get(`${token}:${body.requestId}`);
        if (previous) {
            sendJson(response, 200, previous);
            return;
        }
        const user = getUsers(token).find((user) => user.id === id);
        if (!user) {
            sendError(response, 404, 'NOT_FOUND', 'admin-user-missing');
            return;
        }
        if (body.confirmation !== user.displayName) {
            sendError(
                response,
                400,
                'VALIDATION_FAILED',
                'admin-confirmation',
                'CONFIRMATION_MISMATCH',
            );
            return;
        }
        if (token.includes('action-denied')) {
            sendError(response, 403, 'FORBIDDEN', 'admin-action-denied');
            return;
        }
        const result: IAdminUserStatusResult = {
            eventId: body.requestId,
            status: body.status,
            changed: user.status !== body.status,
            revokedSessions: body.status === 'SUSPENDED' ? 2 : 0,
        };
        user.status = body.status;
        receipts.set(`${token}:${body.requestId}`, result);
        if (token.includes('lost-response'))
            sendError(response, 503, 'SERVICE_UNAVAILABLE', 'admin-lost-response');
        else sendJson(response, 200, result);
    });
}
