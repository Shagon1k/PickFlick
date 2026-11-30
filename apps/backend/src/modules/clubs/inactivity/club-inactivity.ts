import { CLUB_TIER_ENTITLEMENTS, OPEN_SESSION_PHASES } from '@pickflick/contracts';
import type { PrismaClient } from '@pickflick/database';

import { describeError } from '../../../common/describe-error.js';
import { recordNotification } from '../../notifications/notification-store.js';
import type { Transactions } from '../../notifications/transactions.js';
import { lockClub } from '../access/club-access.js';
import { getClubEntitlements } from '../access/club-tiers.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WARNING_DAYS = 7;

interface IInactivityEvent {
    event: string;
    clubId: string;
    outcome?: string;
    errorName?: string;
    errorCode?: string;
}

/** Club activity is the durable schedule; each poll reconciles missed or changed deadlines. */
export class ClubInactivity {
    constructor(
        private readonly prisma: PrismaClient,
        private readonly transactions: Transactions,
        private readonly log: (event: IInactivityEvent) => void,
    ) {}

    async runOnce(now = new Date(), signal?: AbortSignal): Promise<void> {
        const candidates = await this.prisma.club.findMany({
            where: {
                lifecycle: 'ACTIVE',
                deletedAt: null,
                lastActivityAt: {
                    lte: new Date(
                        now.getTime() -
                            (CLUB_TIER_ENTITLEMENTS.FREE.inactivityGraceDays - WARNING_DAYS) *
                                DAY_MS,
                    ),
                },
            },
            select: { id: true },
            orderBy: [{ lastActivityAt: 'asc' }, { id: 'asc' }],
        });
        for (const club of candidates) {
            if (signal?.aborted) return;
            try {
                const outcome = await this.execute(club.id, now);
                if (outcome !== 'STALE' && outcome !== 'ALREADY_DECIDED')
                    this.log({ event: 'inactivity.outcome', clubId: club.id, outcome });
            } catch (error) {
                this.log({
                    event: 'inactivity.failure',
                    clubId: club.id,
                    ...describeError(error),
                });
            }
        }
    }

    async execute(clubId: string, now = new Date()) {
        return this.transactions.write(async (tx) => {
            await lockClub(tx, clubId);
            const club = await tx.club.findUnique({ where: { id: clubId } });
            if (!club || club.deletedAt || club.lifecycle !== 'ACTIVE') return 'STALE';
            const { inactivityGraceDays: graceDays } = await getClubEntitlements(tx, clubId, now);
            const archiveAt = club.lastActivityAt.getTime() + graceDays * DAY_MS;
            if (now.getTime() < archiveAt - WARNING_DAYS * DAY_MS) return 'STALE';
            const stage = now.getTime() >= archiveAt ? 'ARCHIVED' : 'WARNING';
            const [decision] = await tx.clubInactivityDecision.createManyAndReturn({
                data: { clubId, activityAt: club.lastActivityAt, graceDays, stage, createdAt: now },
                skipDuplicates: true,
            });
            if (!decision) return 'ALREADY_DECIDED';
            if (stage === 'ARCHIVED') {
                await tx.club.update({ where: { id: clubId }, data: { lifecycle: 'ARCHIVED' } });
                // Mounted Session pages poll this version to refresh their read-only controls.
                await tx.session.updateMany({
                    where: { clubId, phase: { in: [...OPEN_SESSION_PHASES] } },
                    data: { progressVersion: { increment: 1 } },
                });
            }
            const recipients = await tx.membership.findMany({
                where: {
                    clubId,
                    status: 'ACTIVE',
                    ...(stage === 'WARNING' ? { role: 'ADMIN' as const } : {}),
                },
                select: { userId: true },
            });
            for (const recipient of recipients) {
                await recordNotification(tx, {
                    recipientId: recipient.userId,
                    event: stage === 'WARNING' ? 'CLUB_INACTIVITY_WARNING' : 'CLUB_ARCHIVED',
                    sourceId: decision.id,
                    clubId,
                });
            }
            return stage;
        });
    }
}
