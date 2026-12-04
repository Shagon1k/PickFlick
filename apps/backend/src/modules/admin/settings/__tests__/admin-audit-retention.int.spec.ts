import { randomUUID } from 'node:crypto';

import { createDatabaseClient } from '@pickflick/database';

import { loadIntegrationEnvironment } from '../../../../testing/integration.js';
import { AdminAuditRetention } from '../admin-audit-retention.js';

describe('AdminAuditRetention', () => {
    const prisma = createDatabaseClient(loadIntegrationEnvironment().databaseUrl);
    const retention = new AdminAuditRetention(prisma);
    const now = new Date('2027-01-01T12:00:00Z');
    const actorId = randomUUID();
    const cutoff = new Date(now.getTime() - 30 * 86400000);
    let settings: Awaited<ReturnType<typeof prisma.applicationSettings.findUniqueOrThrow>>;
    let cleanup: Awaited<ReturnType<typeof prisma.adminAuditCleanup.findUniqueOrThrow>>;

    beforeAll(async () => {
        settings = await prisma.applicationSettings.findUniqueOrThrow({ where: { id: 1 } });
        cleanup = await prisma.adminAuditCleanup.findUniqueOrThrow({ where: { id: 1 } });
    });
    afterEach(async () => {
        await prisma.applicationSettings.update({ where: { id: 1 }, data: settings });
        await prisma.adminAuditCleanup.update({ where: { id: 1 }, data: cleanup });
        await prisma.adminAuditEvent.deleteMany({ where: { actorId } });
    });
    afterAll(async () => prisma.$disconnect());

    it('should purge only expired Admin receipts, preserve the cutoff and serialize concurrent sweeps', async () => {
        await prisma.applicationSettings.update({
            where: { id: 1 },
            data: { auditRetentionDays: 30 },
        });
        await prisma.adminAuditCleanup.update({
            where: { id: 1 },
            data: { lastCompletedAt: null },
        });
        const expired = randomUUID();
        const boundary = randomUUID();
        await prisma.adminAuditEvent.createMany({
            data: [
                {
                    id: expired,
                    actorId,
                    targetId: actorId,
                    action: 'USER_REINSTATED',
                    changed: true,
                    revokedSessions: 0,
                    createdAt: new Date(cutoff.getTime() - 1),
                },
                {
                    id: boundary,
                    actorId,
                    targetId: actorId,
                    action: 'USER_REINSTATED',
                    changed: true,
                    revokedSessions: 0,
                    createdAt: cutoff,
                },
            ],
        });
        const otherCounts = await Promise.all([
            prisma.clubAuditEvent.count(),
            prisma.billingAuditEvent.count(),
            prisma.sessionRating.count(),
        ]);
        await Promise.all([
            retention.runOnce(now, new AbortController().signal),
            retention.runOnce(now, new AbortController().signal),
        ]);
        expect(await prisma.adminAuditEvent.findUnique({ where: { id: expired } })).toBeNull();
        expect(await prisma.adminAuditEvent.findUnique({ where: { id: boundary } })).not.toBeNull();
        expect(await prisma.adminAuditCleanup.findUnique({ where: { id: 1 } })).toMatchObject({
            lastCompletedAt: now,
            deletedEvents: 1,
        });
        expect(
            await Promise.all([
                prisma.clubAuditEvent.count(),
                prisma.billingAuditEvent.count(),
                prisma.sessionRating.count(),
            ]),
        ).toEqual(otherCounts);
        await prisma.applicationSettings.update({
            where: { id: 1 },
            data: { auditRetentionDays: 90 },
        });
        await retention.runOnce(new Date(now.getTime() + 3600000), new AbortController().signal);
        expect(await prisma.adminAuditEvent.findUnique({ where: { id: expired } })).toBeNull();
    });
});
