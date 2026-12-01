import { z } from 'zod';

export const ADMIN_CLUBS_SEARCH_MAX_LENGTH = 200;
export const ADMIN_CLUBS_PAGE_SIZE = 25;
export const adminClubsQuerySchema = z.strictObject({
    q: z.string().trim().max(ADMIN_CLUBS_SEARCH_MAX_LENGTH).default(''),
    plan: z.enum(['ALL', 'FREE', 'PRO']).default('ALL'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
});
export type TAdminClubsQuery = z.infer<typeof adminClubsQuerySchema>;

const confirmation = {
    requestId: z.uuid().toLowerCase(),
    confirmation: z.string().min(1).max(200),
};
export const adminClubOperationSchema = z.discriminatedUnion('action', [
    z.strictObject({
        ...confirmation,
        action: z.literal('TRANSFER'),
        newOwnerId: z.uuid().toLowerCase(),
    }),
    z.strictObject({ ...confirmation, action: z.literal('DELETE') }),
]);
export type TAdminClubOperation = z.infer<typeof adminClubOperationSchema>;

export interface IAdminClub {
    id: string;
    name: string;
    owner: { id: string; displayName: string } | null;
    memberCount: number;
    sessionCount: number;
    plan: 'FREE' | 'PRO';
    lifecycle: 'ACTIVE' | 'ARCHIVED';
    createdAt: string;
}
export interface IAdminClubs {
    items: IAdminClub[];
    total: number;
    page: number;
    pages: number;
}
export interface IAdminTransferTarget {
    id: string;
    displayName: string;
}
export interface IAdminClubReceipt {
    eventId: string;
    action: 'TRANSFER' | 'DELETE';
    changed: boolean;
}
