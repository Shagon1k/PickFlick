import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type {
    IAdminUsers,
    IAdminUserStatusResult,
    TAdminUserStatusRequest,
} from '@pickflick/contracts';
import { testUtils } from 'better-auth/plugins';

import { AppModule } from '../../../app.module.js';
import { configureApplication } from '../../../config/configure-application.js';
import { PrismaService } from '../../../database/prisma.service.js';
import {
    addMember,
    createSession,
    createUser,
    loadIntegrationEnvironment,
} from '../../../testing/integration.js';
import { removeUsers } from '../../../testing/remove-users.js';
import { AuthService } from '../../auth/auth.service.js';
import { BillingWorkerService } from '../../billing/webhooks/billing-worker.service.js';
import { NotificationSignals } from '../../notifications/notification-signals.js';
import { StorageService } from '../../storage/storage.service.js';
import { AdminUsersService } from '../admin-users.service.js';

describe('AdminUsersService', () => {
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
        await prisma.adminAuditEvent.deleteMany({ where: { actorId: { in: ids } } });
        await removeUsers(prisma, ids);
    });
    afterAll(async () => {
        await app.close();
    });

    function command(status: 'ACTIVE' | 'SUSPENDED' = 'SUSPENDED'): TAdminUserStatusRequest {
        return { requestId: randomUUID(), status, confirmation: 'Test User' };
    }
    function setStatus(body = command(), token = cookie, targetId = userId) {
        return fetch(`${baseUrl}/admin/users/${targetId}/status`, {
            method: 'PUT',
            headers: { cookie: token, 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
    }
    // The response is typed at the HTTP boundary.
    async function readResult(response: Response) {
        return (await response.json()) as IAdminUserStatusResult;
    }

    it('should deny anonymous, forged normal-user and stale Admin access without writes or disclosure', async () => {
        expect((await request('/admin/users', '')).status).toBe(401);
        expect(
            (
                await request('/admin/users', userCookie, {
                    'x-app-role': 'APP_ADMIN',
                    'x-user-id': adminId,
                })
            ).status,
        ).toBe(403);
        expect((await setStatus(command(), userCookie)).status).toBe(403);
        expect((await setStatus(command(), '')).status).toBe(401);
        await expect(
            app.get(AdminUsersService).setStatus(userId, adminId, command()),
        ).rejects.toThrow('Forbidden');
        await prisma.user.update({ where: { id: adminId }, data: { appRole: 'USER' } });
        expect((await setStatus()).status).toBe(403);
        expect(await prisma.adminAuditEvent.count()).toBe(0);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).status).toBe(
            'ACTIVE',
        );
    });

    it('should search literally, filter, paginate stably and exclude anonymized accounts and private fields', async () => {
        for (let index = 0; index < 27; index++) {
            const id = await createUser(prisma);
            ids.push(id);
            await prisma.user.update({
                where: { id },
                data: { displayName: `Search fixture ${String(index).padStart(2, '0')}` },
            });
        }
        const response = await request('/admin/users?q=search%20fixture');
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        const first = (await response.json()) as IAdminUsers;
        expect(first).toMatchObject({ total: 27, page: 1, pages: 2 });
        expect(first.items).toHaveLength(25);
        const last = (await (
            await request('/admin/users?q=search%20fixture&page=99')
        ).json()) as IAdminUsers;
        expect(last).toMatchObject({ page: 2, pages: 2 });
        expect(last.items).toHaveLength(2);
        expect(last.items.some((row) => first.items.some((other) => row.id === other.id))).toBe(
            false,
        );
        const selectedId = ids[2]!;
        await prisma.user.update({
            where: { id: selectedId },
            data: { status: 'SUSPENDED', displayName: 'Percent%_ fixture' },
        });
        const literal = (await (
            await request('/admin/users?q=%25_&status=SUSPENDED')
        ).json()) as IAdminUsers;
        expect(literal.items.map((row) => row.id)).toEqual([selectedId]);
        await prisma.user.update({ where: { id: selectedId }, data: { status: 'ANONYMIZED' } });
        expect(((await (await request('/admin/users?q=%25_')).json()) as IAdminUsers).total).toBe(
            0,
        );
        expect(
            Object.keys(first.items[0]!).sort((left, right) => left.localeCompare(right)),
        ).toEqual([
            'appRole',
            'clubCount',
            'createdAt',
            'displayName',
            'email',
            'id',
            'plan',
            'status',
        ]);
        for (const query of ['userId=other', 'status=ANONYMIZED', 'q=a&q=b', 'page=0'])
            expect((await request(`/admin/users?${query}`)).status).toBe(400);
    });

    it('should require the current typed name and strict input before changing status', async () => {
        expect((await setStatus({ ...command(), confirmation: 'Wrong name' })).status).toBe(400);
        expect((await setStatus({ ...command(), requestId: 'invalid' })).status).toBe(400);
        const forged = await fetch(`${baseUrl}/admin/users/${userId}/status`, {
            method: 'PUT',
            headers: { cookie, 'content-type': 'application/json' },
            body: JSON.stringify({ ...command(), actorId: userId }),
        });
        expect(forged.status).toBe(400);
        await prisma.user.update({ where: { id: userId }, data: { status: 'ANONYMIZED' } });
        expect((await setStatus(command('ACTIVE'))).status).toBe(404);
        expect((await setStatus(command(), cookie, randomUUID())).status).toBe(404);
        expect(await prisma.adminAuditEvent.count()).toBe(0);
    });

    it('should revoke all sessions atomically, deny protected boundaries and restore only new sign-in access', async () => {
        const context = (await app.get(AuthService).auth.$context) as unknown as {
            test: { login(input: { userId: string }): Promise<{ headers: Headers }> };
        };
        const secondCookie = (await context.test.login({ userId })).headers.get('cookie')!;
        const club = await prisma.club.create({
            data: { id: randomUUID(), name: 'Preserved Club' },
        });
        const membershipId = await addMember(prisma, club.id, userId, 'ADMIN');
        const session = await createSession(prisma, club.id, {
            type: 'FULL_CYCLE',
            phase: 'NOMINATION',
        });
        const subscription = await prisma.subscription.create({ data: { userId } });
        const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
        const response = await setStatus();
        expect(response.status).toBe(200);
        expect(await readResult(response)).toMatchObject({
            status: 'SUSPENDED',
            revokedSessions: 2,
            changed: true,
        });
        expect(await prisma.authSession.count({ where: { userId } })).toBe(0);
        const paths = [
            '/account',
            '/clubs',
            '/library',
            '/notifications',
            '/notifications/stream',
            `/sessions/${session.id}/progress`,
            `/movies/${randomUUID()}/poster`,
            '/account/avatar',
            `/account/data-exports/${randomUUID()}/download`,
            '/admin/users',
        ];
        for (const token of [userCookie, secondCookie])
            for (const path of paths) expect((await request(path, token)).status).toBe(401);
        await expect(context.test.login({ userId })).rejects.toMatchObject({
            body: { code: 'ACCOUNT_INACTIVE' },
        });
        expect((await setStatus(command('ACTIVE'))).status).toBe(200);
        expect((await request('/account', userCookie)).status).toBe(401);
        const newCookie = (await context.test.login({ userId })).headers.get('cookie')!;
        expect((await request('/account', newCookie)).status).toBe(200);
        const after = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
        expect({ ...after, updatedAt: before.updatedAt }).toEqual(before);
        expect(await prisma.session.findUnique({ where: { id: session.id } })).toEqual(session);
        expect(await prisma.membership.findUnique({ where: { id: membershipId } })).toMatchObject({
            role: 'ADMIN',
            status: 'ACTIVE',
        });
        expect(await prisma.subscription.findUnique({ where: { userId } })).toEqual(subscription);
        expect((await request(`/clubs/${randomUUID()}`, newCookie)).status).toBe(404);
        const events = await prisma.adminAuditEvent.findMany({ orderBy: { createdAt: 'asc' } });
        expect(
            events.map(({ actorId, targetId, action }) => ({ actorId, targetId, action })),
        ).toEqual([
            { actorId: adminId, targetId: userId, action: 'USER_SUSPENDED' },
            { actorId: adminId, targetId: userId, action: 'USER_REINSTATED' },
        ]);
        expect(JSON.stringify(events)).not.toContain(before.email);
        await expect(
            prisma.adminAuditEvent.update({
                where: { id: events[0]!.id },
                data: { changed: false },
            }),
        ).rejects.toThrow();
    });

    it('should deduplicate concurrent retries and never replay suspension over later reinstatement', async () => {
        const body = command();
        const responses = await Promise.all([setStatus(body), setStatus(body)]);
        expect(responses.map((response) => response.status)).toEqual([200, 200]);
        expect(await readResult(responses[0])).toEqual(await readResult(responses[1]));
        expect(await prisma.adminAuditEvent.count()).toBe(1);
        expect((await setStatus({ ...command('ACTIVE'), requestId: body.requestId })).status).toBe(
            409,
        );
        const reinstate = command('ACTIVE');
        expect((await setStatus(reinstate)).status).toBe(200);
        expect((await setStatus(reinstate)).status).toBe(200);
        expect((await setStatus(body)).status).toBe(200);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).status).toBe(
            'ACTIVE',
        );
        expect(await prisma.adminAuditEvent.count()).toBe(2);
        expect(await readResult(await setStatus(command('ACTIVE')))).toMatchObject({
            changed: false,
            revokedSessions: 0,
        });
    });

    it('should roll back status and revocation if the audit write fails', async () => {
        const transaction = prisma.$transaction.bind(prisma);
        const spy = vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (callback) =>
            transaction(async (tx) => {
                vi.spyOn(tx.adminAuditEvent, 'create').mockRejectedValueOnce(
                    new Error('audit unavailable'),
                );
                if (typeof callback !== 'function') throw new Error('Expected callback');
                return callback(tx);
            }),
        );
        await expect(
            app.get(AdminUsersService).setStatus(adminId, userId, command()),
        ).rejects.toThrow('audit unavailable');
        spy.mockRestore();
        expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).status).toBe(
            'ACTIVE',
        );
        expect(await prisma.authSession.count({ where: { userId } })).toBe(1);
        expect(await prisma.adminAuditEvent.count()).toBe(0);
    });

    it('should reject a session write waiting behind suspension at the database boundary', async () => {
        let releaseLock: () => void = () => undefined;
        let hasLocked: () => void = () => undefined;
        const locked = new Promise<void>((resolve) => {
            hasLocked = resolve;
        });
        const release = new Promise<void>((resolve) => {
            releaseLock = resolve;
        });
        const suspension = prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
            await tx.user.update({ where: { id: userId }, data: { status: 'SUSPENDED' } });
            await tx.authSession.deleteMany({ where: { userId } });
            hasLocked();
            await release;
        });
        await locked;
        const insert = prisma.authSession.create({
            data: { userId, token: randomUUID(), expiresAt: new Date(Date.now() + 60_000) },
        });
        const outcome = insert.then(
            () => false,
            () => true,
        );
        try {
            await vi.waitFor(async () => {
                const rows = await prisma.$queryRaw<{ isBlocked: boolean }[]>`
                    SELECT EXISTS (
                        SELECT 1 FROM pg_stat_activity
                        WHERE datname = current_database() AND wait_event_type = 'Lock'
                        AND query LIKE '%INSERT INTO%"AuthSession"%'
                    ) AS "isBlocked"`;
                expect(rows[0]?.isBlocked).toBe(true);
            });
        } finally {
            releaseLock();
            await suspension;
        }
        expect(await outcome).toBe(true);
        expect(await prisma.authSession.count({ where: { userId } })).toBe(0);
    });
});
