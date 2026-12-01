import type {
    IAdminClub,
    IAdminClubReceipt,
    IAdminClubs,
    IAdminTransferTarget,
    TAdminClubOperation,
} from '@pickflick/contracts';

import {
    readJson,
    sendError,
    sendJson,
    type TMockRequest,
    type TMockResponse,
} from './mock-http.ts';

const clubsByToken = new Map<string, IAdminClub[]>();
const receipts = new Map<string, IAdminClubReceipt>();
const TARGETS: IAdminTransferTarget[] = [
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001', displayName: 'Maya Chen' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000002', displayName: 'Daniel Kim' },
];
function getClubs(token: string) {
    let clubs = clubsByToken.get(token);
    if (!clubs) {
        clubs = [
            'Friday Night Film Club',
            'Sci-Fi Sundays',
            'Sunday Matinee',
            'Friday Horror Society',
            'Documentary Circle',
        ].map((name, index) => ({
            id: `cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, '0')}`,
            name,
            owner:
                index === 4
                    ? null
                    : {
                          id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000000',
                          displayName: 'Alexey Gurinovich',
                      },
            memberCount: 8 - index,
            sessionCount: index === 4 ? 0 : 47 - index,
            plan: index === 0 || index === 2 ? 'PRO' : 'FREE',
            lifecycle: index === 4 ? 'ARCHIVED' : 'ACTIVE',
            createdAt: '2026-02-14T12:00:00.000Z',
        }));
        clubsByToken.set(token, clubs);
    }
    return clubs;
}
export function handleAdminClubs(
    request: TMockRequest,
    response: TMockResponse,
    token: string,
    url: URL,
) {
    const id = url.pathname.split('/')[3];
    if (url.pathname.endsWith('/targets')) {
        sendJson(response, 200, token.includes('no-targets') ? [] : TARGETS);
        return;
    }
    if (url.pathname.endsWith('/operation')) {
        readJson<TAdminClubOperation>(request, (body) => {
            const previous = receipts.get(`${token}:${body.requestId}`);
            if (previous) {
                sendJson(response, 200, previous);
                return;
            }
            const club = getClubs(token).find((club) => club.id === id);
            if (!club) {
                sendError(response, 404, 'NOT_FOUND', 'admin-club-missing');
                return;
            }
            if (token.includes('action-denied')) {
                sendError(response, 403, 'FORBIDDEN', 'admin-club-denied');
                return;
            }
            if (club.name !== body.confirmation) {
                sendError(
                    response,
                    400,
                    'VALIDATION_FAILED',
                    'admin-club-confirmation',
                    'CONFIRMATION_MISMATCH',
                );
                return;
            }
            if (body.action === 'DELETE' && club.sessionCount) {
                sendError(response, 409, 'CONFLICT', 'admin-club-history', 'SESSION_HISTORY');
                return;
            }
            const result: IAdminClubReceipt = {
                eventId: body.requestId,
                action: body.action,
                changed: true,
            };
            if (body.action === 'TRANSFER')
                club.owner = TARGETS.find((target) => target.id === body.newOwnerId) ?? null;
            else
                clubsByToken.set(
                    token,
                    getClubs(token).filter((club) => club.id !== id),
                );
            receipts.set(`${token}:${body.requestId}`, result);
            if (token.includes('lost-response'))
                sendError(response, 503, 'SERVICE_UNAVAILABLE', 'admin-club-lost-response');
            else sendJson(response, 200, result);
        });
        return;
    }
    const search = url.searchParams.get('q')?.toLowerCase() ?? '';
    const plan = url.searchParams.get('plan') ?? 'ALL';
    const items = token.includes('empty')
        ? []
        : getClubs(token).filter(
              (club) =>
                  `${club.name} ${club.owner?.displayName ?? ''}`.toLowerCase().includes(search) &&
                  (plan === 'ALL' || plan === club.plan),
          );
    const data: IAdminClubs = { items, total: items.length, page: 1, pages: 1 };
    if (token.includes('loading')) setTimeout(() => sendJson(response, 200, data), 1500);
    else sendJson(response, 200, data);
}
