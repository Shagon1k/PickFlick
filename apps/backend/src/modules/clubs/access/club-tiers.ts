import {
    CLUB_TIER_ENTITLEMENTS,
    type IClubEntitlements,
    type TClubTier,
} from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { getSubscriptionPlan } from '../../billing/subscription-plan.js';

export function getTierEntitlements(tier: TClubTier): IClubEntitlements {
    return CLUB_TIER_ENTITLEMENTS[tier];
}

export async function getUserEntitlements(
    database: Prisma.TransactionClient,
    userId: string,
    now = new Date(),
) {
    const account = await database.subscription.findUnique({ where: { userId } });
    return getTierEntitlements(getSubscriptionPlan(account, now));
}

export async function getClubEntitlements(
    database: Prisma.TransactionClient,
    clubId: string,
    now = new Date(),
) {
    const admin = await database.membership.findFirst({
        where: { clubId, role: 'ADMIN', status: 'ACTIVE', user: { status: 'ACTIVE' } },
        select: { userId: true },
    });
    const entitlements = admin
        ? await getUserEntitlements(database, admin.userId, now)
        : getTierEntitlements('FREE');
    if (entitlements.tier === 'PRO') return entitlements;
    const club = await database.club.findUniqueOrThrow({
        where: { id: clubId },
        select: { freeMemberLimit: true },
    });
    return { ...entitlements, memberLimit: club.freeMemberLimit };
}

export async function needsFreeClubSelection(
    database: Prisma.TransactionClient,
    clubId: string,
    tier: TClubTier,
) {
    if (tier === 'PRO') return false;
    const admin = await database.membership.findFirst({
        where: { clubId, role: 'ADMIN', status: 'ACTIVE' },
        select: { userId: true, user: { select: { freeClubId: true } } },
    });
    if (!admin) return false;
    const active = await database.membership.count({
        where: {
            userId: admin.userId,
            role: 'ADMIN',
            status: 'ACTIVE',
            club: { lifecycle: 'ACTIVE', deletedAt: null },
        },
    });
    return active > 1 && admin.user.freeClubId !== clubId;
}
