import type { TClubTier, TSubscriptionStatus } from '@pickflick/contracts';

/** Paid time expires even when provider reconciliation is delayed or unavailable. */
export function getSubscriptionPlan(
    account: { status: TSubscriptionStatus | null; paidThrough: Date | null } | null,
    now = new Date(),
): TClubTier {
    return account &&
        account.status !== null &&
        account.status !== 'PENDING' &&
        account.status !== 'ENDED' &&
        account.paidThrough &&
        account.paidThrough > now
        ? 'PRO'
        : 'FREE';
}
