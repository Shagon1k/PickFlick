import { z } from 'zod';

export const billingHistoryQuerySchema = z.strictObject({
    cursor: z.string().regex(/^\w+$/u).max(255).optional(),
});
export type TBillingHistoryQuery = z.infer<typeof billingHistoryQuerySchema>;

export const freeClubSelectionSchema = z.strictObject({ clubId: z.uuid() });
export type TFreeClubSelection = z.infer<typeof freeClubSelectionSchema>;
export const subscriptionCancellationSchema = z.strictObject({
    cancelAtPeriodEnd: z.boolean(),
    confirmation: z.literal('CONFIRM'),
});
export type TSubscriptionCancellation = z.infer<typeof subscriptionCancellationSchema>;

export type TSubscriptionStatus = 'PENDING' | 'ACTIVE' | 'PAYMENT_OVERDUE' | 'PAUSED' | 'ENDED';

export interface IBillingOffer {
    isEnabled: boolean;
}

export interface IBillingSummary extends IBillingOffer {
    plan: 'FREE' | 'PRO';
    status: TSubscriptionStatus | null;
    periodStart: string | null;
    periodEnd: string | null;
    paidThrough: string | null;
    cancelAtPeriodEnd: boolean;
    hasCustomer: boolean;
    hasCheckout: boolean;
    freeClubId: string | null;
    usage: {
        administeredClubs: number;
        clubs: {
            id: string;
            name: string;
            members: number;
            memberLimit: number;
            freeMemberLimit: number;
        }[];
    };
}

export type TFreeClubChoice = Pick<IBillingSummary, 'plan' | 'freeClubId' | 'usage'>;

export interface IBillingRedirect {
    url: string;
}

export interface IBillingInvoice {
    id: string;
    amount: number;
    currency: string;
    status: 'draft' | 'open' | 'paid' | 'uncollectible' | 'void' | null;
    createdAt: string;
    documentUrl: string | null;
}

export interface IBillingHistory {
    invoices: IBillingInvoice[];
    nextCursor: string | null;
}
