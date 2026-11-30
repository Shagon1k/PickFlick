import { z } from 'zod';

export const ADMIN_USERS_PAGE_SIZE = 25;
export const ADMIN_USERS_SEARCH_MAX_LENGTH = 200;
export const adminUsersQuerySchema = z.strictObject({
    q: z.string().trim().max(ADMIN_USERS_SEARCH_MAX_LENGTH).default(''),
    status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED']).default('ALL'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
});
export type TAdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;

export const adminUserStatusSchema = z.strictObject({
    requestId: z.uuid(),
    status: z.enum(['ACTIVE', 'SUSPENDED']),
    confirmation: z.string().min(1).max(200),
});
export type TAdminUserStatusRequest = z.infer<typeof adminUserStatusSchema>;

export interface IAdminUser {
    id: string;
    displayName: string;
    email: string;
    appRole: 'USER' | 'APP_ADMIN';
    plan: 'FREE' | 'PRO';
    clubCount: number;
    createdAt: string;
    status: 'ACTIVE' | 'SUSPENDED';
}

export interface IAdminUsers {
    items: IAdminUser[];
    total: number;
    page: number;
    pages: number;
}

export interface IAdminUserStatusResult {
    eventId: string;
    status: 'ACTIVE' | 'SUSPENDED';
    changed: boolean;
    revokedSessions: number;
}
