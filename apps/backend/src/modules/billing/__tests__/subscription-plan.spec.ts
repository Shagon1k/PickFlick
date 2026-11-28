import { getSubscriptionPlan } from '../subscription-plan.js';

describe('getSubscriptionPlan', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    const paidThrough = new Date('2026-12-28T12:00:00Z');
    it('should keep paid access during payment retries and scheduled cancellation', () => {
        for (const status of ['ACTIVE', 'PAYMENT_OVERDUE', 'PAUSED'] as const)
            expect(getSubscriptionPlan({ status, paidThrough }, now)).toBe('PRO');
    });
    it('should refuse unpaid, ended and expired access without waiting for reconciliation', () => {
        expect(getSubscriptionPlan(null, now)).toBe('FREE');
        for (const status of [null, 'PENDING', 'ENDED'] as const)
            expect(getSubscriptionPlan({ status, paidThrough }, now)).toBe('FREE');
        expect(getSubscriptionPlan({ status: 'ACTIVE', paidThrough: null }, now)).toBe('FREE');
        expect(getSubscriptionPlan({ status: 'ACTIVE', paidThrough: now }, now)).toBe('FREE');
        expect(
            getSubscriptionPlan({ status: 'PAYMENT_OVERDUE', paidThrough: now }, paidThrough),
        ).toBe('FREE');
    });
});
