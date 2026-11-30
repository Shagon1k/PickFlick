import type { IReadinessReport } from '../common/health.js';

export interface IAdminOverview {
    generatedAt: string;
    monthStart: string;
    totals: {
        users: number;
        clubs: number;
        pro: number;
        free: number;
        newUsers: number;
        newClubs: number;
        recurringRevenueCents: number;
    };
    activity: {
        registrations: number;
        clubsCreated: number;
        sessionsCreated: number;
        subscriptionUpdates: number;
    };
    billing: {
        oldestReconciledAt: string | null;
        unreconciled: number;
        overdue: number;
        failures: number;
        pendingEvents: number;
    };
    health: IReadinessReport;
}
