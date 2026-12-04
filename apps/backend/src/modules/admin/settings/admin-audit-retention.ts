import type { PrismaClient } from '@pickflick/database';

const DAY_MS = 86_400_000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const BATCH_SIZE = 1000;

/** One bounded batch per worker sweep; no account, Club, billing or Session history is removed. */
export class AdminAuditRetention {
    constructor(private readonly prisma: PrismaClient) {}

    async runOnce(now: Date, signal: AbortSignal): Promise<void> {
        if (signal.aborted) return;
        await this.prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "ApplicationSettings" WHERE id = 1 FOR SHARE`;
            await tx.$queryRaw`SELECT id FROM "AdminAuditCleanup" WHERE id = 1 FOR UPDATE`;
            const cleanup = await tx.adminAuditCleanup.findUniqueOrThrow({ where: { id: 1 } });
            if (
                cleanup.lastCompletedAt &&
                now.getTime() - cleanup.lastCompletedAt.getTime() < SWEEP_INTERVAL_MS
            )
                return;
            const settings = await tx.applicationSettings.findUniqueOrThrow({ where: { id: 1 } });
            const cutoff = new Date(now.getTime() - settings.auditRetentionDays * DAY_MS);
            const expired = await tx.adminAuditEvent.findMany({
                where: { createdAt: { lt: cutoff } },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: { id: true },
                take: BATCH_SIZE,
            });
            const result = await tx.adminAuditEvent.deleteMany({
                where: { id: { in: expired.map((event) => event.id) } },
            });
            await tx.adminAuditCleanup.update({
                where: { id: 1 },
                data: { lastCompletedAt: now, deletedEvents: result.count },
            });
        });
    }
}
