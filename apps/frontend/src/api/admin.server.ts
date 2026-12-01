import 'server-only';

import type {
    IAdminOverview,
    IAdminUsers,
    IAdminUserStatusResult,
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
