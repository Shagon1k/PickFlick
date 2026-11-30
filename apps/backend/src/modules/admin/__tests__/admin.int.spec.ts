import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { IAdminOverview } from '@pickflick/contracts';
import { testUtils } from 'better-auth/plugins';

import { AppModule } from '../../../app.module.js';
import { configureApplication } from '../../../config/configure-application.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { createUser, loadIntegrationEnvironment } from '../../../testing/integration.js';
import { removeUsers } from '../../../testing/remove-users.js';
import { AuthService } from '../../auth/auth.service.js';
import { StubBillingProvider } from '../../billing/provider/stub-billing.provider.js';
import { reconcileAccount } from '../../billing/webhooks/billing-reconciliation.js';
import { BillingWorkerService } from '../../billing/webhooks/billing-worker.service.js';
import { HealthService } from '../../health/health.service.js';
import { NotificationSignals } from '../../notifications/notification-signals.js';
import { StorageService } from '../../storage/storage.service.js';
import { AdminService } from '../admin.service.js';

describe('AdminController', () => {
    let app: NestExpressApplication;
    let prisma: PrismaService;
    let baseUrl: string;
    let userId: string;
    let adminId: string;
    let cookie: string;
    let userCookie: string;
    let ids: string[];
    const storage = { ping: async () => undefined };
    const request = (
        path = '/admin/overview',
        token = cookie,
        headers: Record<string, string> = {},
    ) => fetch(`${baseUrl}${path}`, { headers: { cookie: token, ...headers } });
    // The server response is typed at the HTTP boundary.
    const overview = async () => (await (await request()).json()) as IAdminOverview;

    beforeAll(async () => {
        const environment = loadIntegrationEnvironment();
        const moduleRef = await Test.createTestingModule({
            imports: [AppModule.register(environment)],
        })
            .overrideProvider(StorageService)
            .useValue(storage)
            .overrideProvider(NotificationSignals)
            .useValue({ publish: async () => undefined })
            .overrideProvider(AuthService)
            .useFactory({
                factory: (database: PrismaService) =>
                    new AuthService(environment, database, [testUtils()]),
                inject: [PrismaService],
            })
            .compile();
        app = moduleRef.createNestApplication<NestExpressApplication>({
            bodyParser: false,
            rawBody: true,
            logger: false,
        });
        configureApplication(app);
        await app.listen(0, '127.0.0.1');
        baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
        prisma = app.get(PrismaService);
        await app.get(BillingWorkerService).onModuleDestroy();
    });
    beforeEach(async () => {
        adminId = await createUser(prisma);
        userId = await createUser(prisma);
        ids = [adminId, userId];
        await prisma.user.update({ where: { id: adminId }, data: { appRole: 'APP_ADMIN' } });
        // Better Auth augments the context with its test-only session factory.
        const context = (await app.get(AuthService).auth.$context) as unknown as {
            test: { login(input: { userId: string }): Promise<{ headers: Headers }> };
        };
        cookie = (await context.test.login({ userId: adminId })).headers.get('cookie')!;
        userCookie = (await context.test.login({ userId })).headers.get('cookie')!;
    });
    afterEach(async () => {
        vi.restoreAllMocks();
        await removeUsers(prisma, ids);
    });
    afterAll(async () => {
        await app.close();
    });

    it('should deny forged roles, selectors, anonymous requests and unsupported streams before reading metrics', async () => {
        const health = vi.spyOn(app.get(HealthService), 'checkReadiness');
        expect((await request('/admin/overview', '')).status).toBe(401);
        expect(
            (
                await request('/admin/overview', userCookie, {
                    'x-app-role': 'APP_ADMIN',
                    'x-user-id': adminId,
                    'x-test-user': adminId,
                })
            ).status,
        ).toBe(403);
        expect(
            (await request(`/admin/overview?userId=${adminId}&appRole=APP_ADMIN`, userCookie))
                .status,
        ).toBe(403);
        expect(
            (await request('/admin/stream', userCookie, { accept: 'text/event-stream' })).status,
        ).toBe(404);
        expect(
            (await request('/admin/overview', userCookie, { accept: 'text/event-stream' })).status,
        ).toBe(403);
        expect(health).not.toHaveBeenCalled();
        await expect(app.get(AdminService).getOverview(userId)).rejects.toThrow('Forbidden');
        const profile = (await (await request('/account', userCookie)).json()) as {
            appRole: string;
        };
        expect(profile.appRole).toBe('USER');
        const mutation = await fetch(`${baseUrl}/account/profile`, {
            method: 'PUT',
            headers: { cookie: userCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ displayName: 'Test User', locale: 'en', appRole: 'APP_ADMIN' }),
        });
        expect(mutation.status).toBe(400);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).appRole).toBe(
            'USER',
        );
    });

    it('should deny role removal, suspension and session revocation on subsequent requests', async () => {
        expect((await request()).status).toBe(200);
        await prisma.user.update({ where: { id: adminId }, data: { appRole: 'USER' } });
        expect((await request()).status).toBe(403);
        await prisma.user.update({
            where: { id: adminId },
            data: { appRole: 'APP_ADMIN', status: 'SUSPENDED' },
        });
        expect((await request()).status).toBe(401);
        await prisma.user.update({ where: { id: adminId }, data: { status: 'ACTIVE' } });
        expect((await request()).status).toBe(401);
    });

    it('should reconcile aggregates to canonical data, paid-through boundaries and saved provider state without private fields', async () => {
        const baseline = await overview();
        const now = new Date();
        const future = new Date(now.getTime() + 86400_000);
        const past = new Date(now.getTime() - 86400_000);
        for (const [status, paidThrough, shouldCancel] of [
            ['ACTIVE', future, false],
            ['ACTIVE', future, true],
            ['PAYMENT_OVERDUE', future, false],
            ['PAUSED', future, false],
            ['ACTIVE', past, false],
            ['PENDING', future, false],
            ['ENDED', future, false],
        ] as const) {
            const id = await createUser(prisma);
            ids.push(id);
            await prisma.subscription.create({
                data: {
                    userId: id,
                    status,
                    plan: 'PRO',
                    paidThrough,
                    cancelAtPeriodEnd: shouldCancel,
                    providerSubscriptionId: randomUUID(),
                    providerCustomerId: randomUUID(),
                    lastReconciledAt: past,
                    nextReconcileAt: future,
                },
            });
        }
        const anonymized = await createUser(prisma);
        ids.push(anonymized);
        await prisma.user.update({ where: { id: anonymized }, data: { status: 'ANONYMIZED' } });
        const clubId = randomUUID();
        await prisma.club.create({ data: { id: clubId, name: 'Private fixture Club' } });
        await prisma.membership.create({
            data: { id: randomUUID(), clubId, userId, role: 'ADMIN' },
        });
        const response = await request();
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        const data = (await response.json()) as IAdminOverview;
        expect(data.totals).toMatchObject({
            users: baseline.totals.users + 7,
            clubs: baseline.totals.clubs + 1,
            pro: baseline.totals.pro + 4,
            free: baseline.totals.free + 3,
            recurringRevenueCents: baseline.totals.recurringRevenueCents + 500,
            newUsers: baseline.totals.newUsers + 7,
            newClubs: baseline.totals.newClubs + 1,
        });
        expect(data.activity.registrations).toBe(baseline.activity.registrations + 7);
        expect(data.activity.clubsCreated).toBe(baseline.activity.clubsCreated + 1);
        expect(data.billing.oldestReconciledAt).toBe(past.toISOString());
        expect(new Date(data.generatedAt).getTime()).toBeGreaterThanOrEqual(now.getTime());
        const serialized = JSON.stringify(data);
        expect(serialized).not.toContain('Private fixture Club');
        expect(serialized).not.toContain('@');
        expect(serialized).not.toContain(userId);
        expect(serialized).not.toContain('providerSubscriptionId');

        const account = await prisma.subscription.findUniqueOrThrow({ where: { userId: ids[2] } });
        const provider = new StubBillingProvider(true);
        const customerId = randomUUID();
        await prisma.subscription.update({
            where: { id: account.id },
            data: { providerCustomerId: customerId },
        });
        provider.subscriptions.set(account.providerSubscriptionId!, {
            id: account.providerSubscriptionId!,
            customerId,
            priceId: 'price_fixture',
            status: 'ENDED',
            periodStart: past,
            periodEnd: now,
            paidThrough: null,
            cancelAtPeriodEnd: false,
        });
        await prisma.$transaction(async (tx) => {
            const current = await tx.subscription.findUniqueOrThrow({ where: { id: account.id } });
            await reconcileAccount(tx, current, provider, now);
        });
        expect((await overview()).totals.pro).toBe(data.totals.pro - 1);
        expect((await overview()).totals.recurringRevenueCents).toBe(
            data.totals.recurringRevenueCents - 500,
        );
        await prisma.club.update({
            where: { id: clubId },
            data: { deletedAt: now, lifecycle: 'ARCHIVED' },
        });
        expect((await overview()).totals.clubs).toBe(baseline.totals.clubs);
    });

    it('should expose reconciliation lag and dependency failure without provider error text', async () => {
        const baseline = await overview();
        await prisma.subscription.create({
            data: {
                userId,
                providerCustomerId: randomUUID(),
                nextReconcileAt: new Date(0),
                reconcileFailure: 'private provider failure',
            },
        });
        vi.spyOn(storage, 'ping').mockRejectedValue(new Error('private storage failure'));
        const data = await overview();
        expect(data.billing).toMatchObject({
            unreconciled: baseline.billing.unreconciled + 1,
            overdue: baseline.billing.overdue + 1,
            failures: baseline.billing.failures + 1,
        });
        expect(data.health).toEqual({
            status: 'not_ready',
            checks: [
                { name: 'database', status: 'up' },
                { name: 'objectStorage', status: 'down' },
            ],
        });
        expect(JSON.stringify(data)).not.toContain('private');
    });
});
