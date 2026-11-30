import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { IClubAccess, TClubLifecycle } from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { recordAuditNotifications } from '../../notifications/notification-producers.js';
import { recordClubActivity } from './club-activity.js';
import { getClubEntitlements, getUserEntitlements, needsFreeClubSelection } from './club-tiers.js';

const clubColumns = {
    id: true,
    name: true,
    createdAt: true,
    description: true,
    avatarObjectKey: true,
    lifecycle: true,
    selectionScaleMin: true,
    selectionScaleMax: true,
    showNominationsBeforeSubmit: true,
    showNominationAuthorsDuring: true,
    showNominationAuthorsAfter: true,
    showSelectionScoresDuring: true,
    showSelectionScoresAfter: true,
    showRatingsDuring: true,
    showRatingsAfter: true,
} as const;

/**
 * The caller's active Membership in a live Club. A Club the caller cannot see is a 404, so the
 * response never reveals that it exists.
 */
export async function findMembership(
    database: Prisma.TransactionClient,
    userId: string,
    clubId: string,
) {
    const membership = await database.membership.findFirst({
        where: { userId, clubId, status: 'ACTIVE', club: { deletedAt: null } },
        select: {
            id: true,
            userId: true,
            role: true,
            joinedAt: true,
            club: { select: clubColumns },
        },
    });
    if (!membership) {
        throw new NotFoundException();
    }
    return membership;
}

export type TMembership = Awaited<ReturnType<typeof findMembership>>;

export function assertAdmin(membership: TMembership): void {
    if (membership.role !== 'ADMIN') {
        throw new ForbiddenException();
    }
}

export function assertActive(membership: TMembership): void {
    if (membership.club.lifecycle !== 'ACTIVE') {
        throw new ConflictException({ reason: 'CLUB_ARCHIVED' });
    }
}

export type TAuditEvent = Omit<
    Prisma.ClubAuditEventUncheckedCreateInput,
    'id' | 'changed' | 'createdAt'
>;

/** Appends one audit row for a change that actually happened. */
export async function recordAudit(
    transaction: Prisma.TransactionClient,
    event: TAuditEvent,
): Promise<void> {
    const audit = await transaction.clubAuditEvent.create({ data: { ...event, changed: true } });
    await recordClubActivity(transaction, event.clubId);
    await recordAuditNotifications(transaction, audit);
}

/** Shares the invitation lock with membership and lifecycle writes before authorization is read. */
export async function lockClub(
    transaction: Prisma.TransactionClient,
    clubId: string,
): Promise<void> {
    await transaction.$queryRaw`SELECT id FROM "Club" WHERE id = ${clubId}::uuid FOR UPDATE`;
}

export function getClubAccess(
    lifecycle: TClubLifecycle,
    hasAdmin: boolean,
    memberCount: number,
    memberLimit: number,
): IClubAccess {
    const reasons: IClubAccess['reasons'] = [];
    if (lifecycle === 'ARCHIVED') reasons.push('ARCHIVED');
    if (!hasAdmin) reasons.push('ADMINLESS');
    if (memberCount > memberLimit) reasons.push('MEMBER_LIMIT');
    return {
        adminless: !hasAdmin,
        newWorkAllowed: reasons.length === 0,
        isAtCapacity: memberCount >= memberLimit,
        reasons,
    };
}

/** Members who count toward the Club's limit and its Nomination denominator. */
export function countActiveMembers(database: Prisma.TransactionClient, clubId: string) {
    return database.membership.count({ where: { clubId, status: 'ACTIVE' } });
}

/** Counts active members and checks for an active Admin, then derives the Club's access state. */
export async function loadClubAccess(
    database: Prisma.TransactionClient,
    club: { id: string; lifecycle: TClubLifecycle },
) {
    const [admin, memberCount] = await Promise.all([
        database.membership.findFirst({
            where: { clubId: club.id, role: 'ADMIN', status: 'ACTIVE' },
            select: { id: true },
        }),
        countActiveMembers(database, club.id),
    ]);
    const entitlements = await getClubEntitlements(database, club.id);
    const shouldSelect = await needsFreeClubSelection(database, club.id, entitlements.tier);
    const access = getClubAccess(
        club.lifecycle,
        Boolean(admin),
        memberCount,
        entitlements.memberLimit,
    );
    if (shouldSelect) {
        access.reasons.push('FREE_CLUB_SELECTION');
        access.newWorkAllowed = false;
    }
    return {
        access,
        memberCount,
        entitlements,
    };
}

/**
 * The administered-Club limit belongs to the Admin, so creation and reactivation count the same way.
 * Callers take the `club-admin:<userId>` lock first so concurrent requests count each other.
 */
export async function assertBelowAdminLimit(
    transaction: Prisma.TransactionClient,
    userId: string,
): Promise<void> {
    const administered = await transaction.membership.count({
        where: {
            userId,
            role: 'ADMIN',
            status: 'ACTIVE',
            club: { lifecycle: 'ACTIVE', deletedAt: null },
        },
    });
    if (administered >= (await getUserEntitlements(transaction, userId)).adminClubLimit) {
        throw new ConflictException({ reason: 'ADMIN_CLUB_LIMIT_REACHED' });
    }
}
