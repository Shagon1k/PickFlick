import { z } from 'zod';

export const ADMIN_SETTINGS_CONFIRMATION = 'SAVE SETTINGS';
export const FREE_MEMBER_LIMIT_MIN = 2;
export const FREE_MEMBER_LIMIT_MAX = 50;
export const adminSettingsValuesSchema = z.strictObject({
    allowRegistrations: z.boolean(),
    maintenanceMode: z.boolean(),
    freeMemberLimit: z.number().int().min(FREE_MEMBER_LIMIT_MIN).max(FREE_MEMBER_LIMIT_MAX),
    catalogRefreshHours: z.union([z.literal(12), z.literal(24), z.literal(48)]),
    auditRetentionDays: z.union([z.literal(30), z.literal(60), z.literal(90)]),
});
export type TAdminSettingsValues = z.infer<typeof adminSettingsValuesSchema>;
export const adminSettingsCommandSchema = z.strictObject({
    requestId: z.uuid().transform((value) => value.toLowerCase()),
    expectedRevision: z.number().int().min(0),
    confirmation: z.literal(ADMIN_SETTINGS_CONFIRMATION),
    values: adminSettingsValuesSchema,
});
export type TAdminSettingsCommand = z.infer<typeof adminSettingsCommandSchema>;
export interface IAdminSettingsReceipt {
    eventId: string;
    revision: number;
    values: TAdminSettingsValues;
    changed: boolean;
}
export interface IAdminSettings {
    revision: number;
    values: TAdminSettingsValues;
    generatedAt: string;
    indicators: {
        catalog: {
            provider: 'tmdb' | 'poiskkino-thetvdb';
            enabled: boolean;
            lastCacheWriteAt: string | null;
        };
        jobs: {
            dueNominations: number;
            pendingEmails: number;
            failedEmails: number;
            pendingBilling: number;
        };
        retention: {
            lastCompletedAt: string | null;
            deletedEvents: number;
            eligibleEvents: number;
        };
    };
}
