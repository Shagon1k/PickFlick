import { ForbiddenException, Injectable } from '@nestjs/common';
import type { IAdminOverview } from '@pickflick/contracts';

import { PrismaService } from '../../database/prisma.service.js';
import { getSubscriptionPlan } from '../billing/subscription-plan.js';
import { HealthService } from '../health/health.service.js';

const PRO_MONTHLY_CENTS = 500;

@Injectable()
export class AdminService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly health: HealthService,
    ) {}

    async getOverview(userId: string): Promise<IAdminOverview> {
        const overview = await this.prisma.$transaction(
            async (tx) => {
                const actor = await tx.user.findUnique({
                    where: { id: userId },
                    select: { appRole: true, status: true },
                });
                if (actor?.appRole !== 'APP_ADMIN' || actor.status !== 'ACTIVE')
                    throw new ForbiddenException();
                const now = new Date();
                const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
                const dayStart = new Date(
                    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
                );
                const users = { status: { not: 'ANONYMIZED' as const } };
                const clubs = { deletedAt: null };
                const [
                    userCount,
                    clubCount,
                    newUsers,
                    newClubs,
                    registrations,
                    clubsCreated,
                    sessionsCreated,
                    subscriptionUpdates,
                    subscriptions,
                    pendingEvents,
                ] = await Promise.all([
                    tx.user.count({ where: users }),
                    tx.club.count({ where: clubs }),
                    tx.user.count({ where: { ...users, createdAt: { gte: monthStart } } }),
                    tx.club.count({ where: { ...clubs, createdAt: { gte: monthStart } } }),
                    tx.user.count({ where: { ...users, createdAt: { gte: dayStart } } }),
                    tx.club.count({ where: { ...clubs, createdAt: { gte: dayStart } } }),
                    tx.session.count({ where: { createdAt: { gte: dayStart }, club: clubs } }),
                    tx.billingAuditEvent.count({
                        where: { createdAt: { gte: dayStart }, subscription: { user: users } },
                    }),
                    tx.subscription.findMany({
                        where: { user: users },
                        select: {
                            status: true,
                            paidThrough: true,
                            cancelAtPeriodEnd: true,
                            lastReconciledAt: true,
                            nextReconcileAt: true,
                            reconcileFailure: true,
                            providerCustomerId: true,
                        },
                    }),
                    tx.billingEvent.count({ where: { state: 'PENDING' } }),
                ]);
                const pro = subscriptions.filter(
                    (subscription) => getSubscriptionPlan(subscription, now) === 'PRO',
                ).length;
                const recurring = subscriptions.filter(
                    (subscription) =>
                        getSubscriptionPlan(subscription, now) === 'PRO' &&
                        subscription.status === 'ACTIVE' &&
                        !subscription.cancelAtPeriodEnd,
                ).length;
                const providerSubscriptions = subscriptions.filter(
                    (subscription) => subscription.providerCustomerId !== null,
                );
                const reconciled = providerSubscriptions.flatMap((subscription) =>
                    subscription.lastReconciledAt ? [subscription.lastReconciledAt.getTime()] : [],
                );
                return {
                    generatedAt: now.toISOString(),
                    monthStart: monthStart.toISOString(),
                    totals: {
                        users: userCount,
                        clubs: clubCount,
                        pro,
                        free: userCount - pro,
                        newUsers,
                        newClubs,
                        recurringRevenueCents: recurring * PRO_MONTHLY_CENTS,
                    },
                    activity: { registrations, clubsCreated, sessionsCreated, subscriptionUpdates },
                    billing: {
                        oldestReconciledAt: reconciled.length
                            ? new Date(Math.min(...reconciled)).toISOString()
                            : null,
                        unreconciled: providerSubscriptions.filter(
                            (subscription) => !subscription.lastReconciledAt,
                        ).length,
                        overdue: providerSubscriptions.filter(
                            (subscription) => subscription.nextReconcileAt <= now,
                        ).length,
                        failures: providerSubscriptions.filter(
                            (subscription) => subscription.reconcileFailure !== null,
                        ).length,
                        pendingEvents,
                    },
                };
            },
            { isolationLevel: 'RepeatableRead' },
        );
        // Authorization precedes probes as well as every aggregate read.
        return { ...overview, health: await this.health.checkReadiness() };
    }
}
