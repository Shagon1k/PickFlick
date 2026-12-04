import { randomUUID } from 'node:crypto';

import { createDatabaseClient } from '@pickflick/database';

import { createUser, loadIntegrationEnvironment } from '../../../testing/integration.js';
import { removeUsers } from '../../../testing/remove-users.js';
import { createAuth } from '../auth.config.js';

describe('Authentication application settings', () => {
    const environment = loadIntegrationEnvironment();
    const prisma = createDatabaseClient(environment.databaseUrl);
    const auth = createAuth(environment, prisma);
    const userIds: string[] = [];
    let settings: Awaited<ReturnType<typeof prisma.applicationSettings.findUniqueOrThrow>>;
    let userId: string;
    let adminId: string;

    beforeAll(async () => {
        settings = await prisma.applicationSettings.findUniqueOrThrow({ where: { id: 1 } });
    });
    beforeEach(async () => {
        userId = await createUser(prisma);
        adminId = await createUser(prisma);
        userIds.push(userId, adminId);
        await prisma.user.update({ where: { id: adminId }, data: { appRole: 'APP_ADMIN' } });
    });
    afterEach(async () => {
        await prisma.applicationSettings.update({ where: { id: 1 }, data: settings });
    });
    afterAll(async () => {
        await removeUsers(prisma, userIds);
        await prisma.$disconnect();
    });

    it('should close registration without blocking existing User sign-in and always require verified email', async () => {
        const { internalAdapter } = await auth.$context;
        const newUser = {
            email: `settings-${randomUUID()}@example.invalid`,
            name: 'New User',
            emailVerified: true,
        };
        await prisma.applicationSettings.update({
            where: { id: 1 },
            data: { allowRegistrations: false },
        });
        await expect(
            internalAdapter.createUser(newUser, {
                method: 'oauth',
                oauth: { providerId: 'google' },
            }),
        ).rejects.toMatchObject({ body: { code: 'REGISTRATION_CLOSED' } });
        expect(await internalAdapter.createSession(userId)).toMatchObject({ userId });
        await expect(createUser(prisma)).rejects.toThrow();
        await prisma.applicationSettings.update({
            where: { id: 1 },
            data: { allowRegistrations: true },
        });
        await expect(
            internalAdapter.createUser(
                { ...newUser, emailVerified: false },
                { method: 'oauth', oauth: { providerId: 'google' } },
            ),
        ).rejects.toMatchObject({ body: { code: 'EMAIL_NOT_VERIFIED' } });
        const created = await internalAdapter.createUser(newUser, {
            method: 'oauth',
            oauth: { providerId: 'google' },
        });
        userIds.push(created.id);
        expect(created.emailVerified).toBe(true);
    });

    it('should block only new non-admin sessions during maintenance, including database writes, and allow existing refreshes', async () => {
        const { internalAdapter } = await auth.$context;
        const existing = await internalAdapter.createSession(userId);
        expect(existing).not.toBeNull();
        await prisma.applicationSettings.update({
            where: { id: 1 },
            data: { maintenanceMode: true },
        });
        await expect(internalAdapter.createSession(userId)).rejects.toMatchObject({
            body: { code: 'MAINTENANCE_MODE' },
        });
        expect(await internalAdapter.createSession(adminId)).toMatchObject({ userId: adminId });
        await expect(
            prisma.authSession.create({
                data: {
                    id: randomUUID(),
                    token: randomUUID(),
                    userId,
                    expiresAt: new Date(Date.now() + 86400000),
                },
            }),
        ).rejects.toThrow();
        const session = await prisma.authSession.findFirstOrThrow({ where: { userId } });
        expect(
            await prisma.authSession.update({
                where: { id: session.id },
                data: { expiresAt: new Date(Date.now() + 86400000) },
            }),
        ).toMatchObject({ userId });
        await expect(createUser(prisma)).rejects.toThrow();
        await prisma.applicationSettings.update({
            where: { id: 1 },
            data: { maintenanceMode: false },
        });
        expect(await internalAdapter.createSession(userId)).toMatchObject({ userId });
    });
});
