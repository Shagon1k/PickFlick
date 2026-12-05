import { ConflictException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { TRuntimeEnvironment } from '@pickflick/config/environment';
import type { IBillingSummary, TFreeClubChoice } from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { RUNTIME_ENVIRONMENT } from '../../config/runtime.module.js';
import { lockKey } from '../../database/advisory-lock.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
    assertActive,
    assertAdmin,
    findMembership,
    lockClub,
} from '../clubs/access/club-access.js';
import { getTierEntitlements } from '../clubs/access/club-tiers.js';
import { Transactions } from '../notifications/transactions.js';
import { BILLING_PROVIDER, BillingProviderError, type IBillingProvider } from './billing.types.js';
import { buildCheckoutRequest } from './billing-checkout.js';
import {
    assertRetryWindow,
    auditBilling,
    BILLING_TRANSACTION,
    lockBillingUser,
    refreshBilling,
    saveSnapshot,
    type TSubscription,
} from './billing-store.js';
import { getSubscriptionPlan } from './subscription-plan.js';

function hasPayableResource(account: TSubscription) {
    return Boolean(
        account.providerSubscriptionId || account.checkoutRequestId || account.providerCheckoutId,
    );
}

@Injectable()
export class BillingService {
    constructor(
        private readonly prisma: PrismaService,
        @Inject(BILLING_PROVIDER) private readonly provider: IBillingProvider,
        @Inject(RUNTIME_ENVIRONMENT) private readonly environment: TRuntimeEnvironment,
        private readonly transactions: Transactions,
    ) {}

    getOffer() {
        return { isEnabled: this.provider.isEnabled };
    }

    async get(userId: string): Promise<IBillingSummary> {
        const account = await this.transactions.write(async (tx) => {
            await lockBillingUser(tx, userId);
            const current = await tx.subscription.findUnique({ where: { userId } });
            if (!current) return null;
            this.assertEnabled();
            return refreshBilling(tx, current, this.provider);
        }, BILLING_TRANSACTION);
        return {
            ...(await this.getFreeClubChoice(userId)),
            ...this.getOffer(),
            plan: getSubscriptionPlan(account),
            status: account?.status ?? null,
            periodStart: account?.periodStart?.toISOString() ?? null,
            periodEnd: account?.periodEnd?.toISOString() ?? null,
            paidThrough: account?.paidThrough?.toISOString() ?? null,
            cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
            hasCustomer: Boolean(account?.providerCustomerId),
            hasCheckout: Boolean(account?.checkoutRequestId),
        };
    }

    async getFreeClubChoice(userId: string): Promise<TFreeClubChoice> {
        const memberships = await this.prisma.membership.findMany({
            where: {
                userId,
                role: 'ADMIN',
                status: 'ACTIVE',
                club: { lifecycle: 'ACTIVE', deletedAt: null },
            },
            select: {
                club: {
                    select: {
                        id: true,
                        name: true,
                        freeMemberLimit: true,
                        _count: { select: { memberships: { where: { status: 'ACTIVE' } } } },
                    },
                },
            },
            orderBy: { clubId: 'asc' },
        });
        const user = await this.prisma.user.findUniqueOrThrow({
            where: { id: userId },
            select: { freeClubId: true, subscription: true },
        });
        const plan = getSubscriptionPlan(user.subscription);
        return {
            plan,
            freeClubId: user.freeClubId,
            usage: {
                administeredClubs: memberships.length,
                clubs: memberships.map(({ club }) => ({
                    id: club.id,
                    name: club.name,
                    members: club._count.memberships,
                    memberLimit:
                        plan === 'PRO'
                            ? getTierEntitlements(plan).memberLimit
                            : club.freeMemberLimit,
                    freeMemberLimit: club.freeMemberLimit,
                })),
            },
        };
    }

    async selectFreeClub(userId: string, clubId: string) {
        await this.transactions.write(async (tx) => {
            await lockKey(tx, `club-admin:${userId}`);
            const clubs = await tx.membership.findMany({
                where: { userId, role: 'ADMIN', status: 'ACTIVE', club: { deletedAt: null } },
                select: { clubId: true },
                orderBy: { clubId: 'asc' },
            });
            // Match deletion's Club -> User order. Lock choices so new work cannot race a switch.
            for (const club of clubs) await lockClub(tx, club.clubId);
            await lockBillingUser(tx, userId);
            const membership = await findMembership(tx, userId, clubId);
            assertAdmin(membership);
            assertActive(membership);
            await tx.user.update({ where: { id: userId }, data: { freeClubId: clubId } });
        });
    }

    async setCancellation(userId: string, shouldCancel: boolean) {
        this.assertEnabled();
        await this.transactions.write(async (tx) => {
            await lockBillingUser(tx, userId);
            const current = await tx.subscription.findUnique({ where: { userId } });
            if (!current?.providerSubscriptionId)
                throw new ConflictException({ reason: 'SUBSCRIPTION_UNAVAILABLE' });
            const account = await refreshBilling(tx, current, this.provider);
            if (account.status === 'ENDED' || account.status === 'PENDING')
                throw new ConflictException({ reason: 'SUBSCRIPTION_UNAVAILABLE' });
            if (account.cancelAtPeriodEnd === shouldCancel) return;
            await saveSnapshot(
                tx,
                account,
                await this.provider.setCancellation(
                    account.providerSubscriptionId!,
                    account.providerCustomerId!,
                    shouldCancel,
                ),
            );
            await auditBilling(
                tx,
                account.id,
                shouldCancel ? 'CANCELLATION_SCHEDULED' : 'SUBSCRIPTION_RESUMED',
            );
        }, BILLING_TRANSACTION);
    }

    createPortal(userId: string) {
        this.assertEnabled();
        return this.prisma.$transaction(async (tx) => {
            await lockBillingUser(tx, userId);
            const account = await tx.subscription.findUnique({ where: { userId } });
            if (!account?.providerCustomerId)
                throw new ServiceUnavailableException({ reason: 'BILLING_NO_CUSTOMER' });
            const url = await this.provider.createPortalSession(
                account.providerCustomerId,
                `${this.environment.auth.baseUrl}/settings?tab=subscription`,
            );
            await auditBilling(tx, account.id, 'PORTAL_OPENED');
            return { url };
        }, BILLING_TRANSACTION);
    }

    listInvoices(userId: string, cursor?: string) {
        this.assertEnabled();
        return this.prisma.$transaction(async (tx) => {
            await lockBillingUser(tx, userId);
            const account = await tx.subscription.findUnique({ where: { userId } });
            if (!account?.providerCustomerId) return { invoices: [], nextCursor: null };
            return this.provider.listInvoices(account.providerCustomerId, cursor);
        }, BILLING_TRANSACTION);
    }

    async cancelForDeletion(tx: Prisma.TransactionClient, userId: string) {
        let account = await tx.subscription.findUnique({ where: { userId } });
        if (!account || !hasPayableResource(account)) return 'NOT_REQUIRED';
        this.assertEnabled();
        // Reissue a lost Checkout response using its durable identity before closing it.
        if (account.checkoutRequestId && !account.providerCheckoutId) {
            assertRetryWindow(account.checkoutStartedAt!);
            const checkout = await this.provider.createCheckoutSession(
                buildCheckoutRequest(
                    account.providerCustomerId!,
                    account.checkoutRequestId,
                    this.environment.auth.baseUrl,
                ),
            );
            account = { ...account, providerCheckoutId: checkout.id };
        }
        if (account.providerCheckoutId) {
            const checkout = await this.provider.fetchCheckoutSession(account.providerCheckoutId);
            if (checkout.customerId !== account.providerCustomerId)
                throw new BillingProviderError('BILLING_INVALID_DATA');
            if (checkout.status === 'open') await this.provider.expireCheckoutSession(checkout.id);
            if (checkout.subscriptionId)
                account = { ...account, providerSubscriptionId: checkout.subscriptionId };
        }
        if (account.providerSubscriptionId)
            account = await saveSnapshot(
                tx,
                account,
                await this.provider.cancelSubscription(
                    account.providerSubscriptionId,
                    account.providerCustomerId!,
                ),
            );
        await tx.subscription.update({
            where: { userId },
            data: {
                plan: 'FREE',
                status: account.status ? 'ENDED' : null,
                providerCheckoutId: null,
                checkoutRequestId: null,
                checkoutStartedAt: null,
            },
        });
        await auditBilling(tx, account.id, 'CANCELLED_FOR_DELETION');
        return 'CANCELLED';
    }

    private assertEnabled() {
        if (!this.provider.isEnabled) throw new BillingProviderError();
    }
}
