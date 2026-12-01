import 'server-only';

import type {
    IAdminClubReceipt,
    IAdminClubs,
    IAdminOverview,
    IAdminTransferTarget,
    IAdminUsers,
    IAdminUserStatusResult,
    TAdminClubOperation,
    TAdminClubsQuery,
    TAdminUsersQuery,
    TAdminUserStatusRequest,
} from '@pickflick/contracts';

import { apiPath, requestApi } from '#lib/api.server';

export const getAdminOverview = () => requestApi<IAdminOverview>('/admin/overview');

export const getAdminUsers = (query: TAdminUsersQuery) =>
    requestApi<IAdminUsers>(
        `/admin/users?${new URLSearchParams({ q: query.q, status: query.status, page: String(query.page) })}`,
    );

export const setAdminUserStatus = (userId: string, body: TAdminUserStatusRequest) =>
    requestApi<IAdminUserStatusResult>(apiPath`/admin/users/${userId}/status`, {
        method: 'PUT',
        json: body,
    });

export const getAdminClubs = (query: TAdminClubsQuery) =>
    requestApi<IAdminClubs>(
        `/admin/clubs?${new URLSearchParams({ q: query.q, plan: query.plan, page: String(query.page) })}`,
    );
export const getAdminTransferTargets = (clubId: string) =>
    requestApi<IAdminTransferTarget[]>(apiPath`/admin/clubs/${clubId}/targets`);
export const operateAdminClub = (clubId: string, body: TAdminClubOperation) =>
    requestApi<IAdminClubReceipt>(apiPath`/admin/clubs/${clubId}/operation`, {
        method: 'PUT',
        json: body,
    });
