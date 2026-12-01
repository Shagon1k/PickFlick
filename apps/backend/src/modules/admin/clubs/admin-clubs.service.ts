import { Injectable, NotFoundException } from '@nestjs/common';
import {
    ADMIN_CLUBS_PAGE_SIZE,
    type IAdminClubs,
    type TAdminClubsQuery,
} from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { PrismaService } from '../../../database/prisma.service.js';
import { getSubscriptionPlan } from '../../billing/subscription-plan.js';
import { assertAppAdmin } from '../admin-access.js';

@Injectable()
export class AdminClubsService {
    constructor(private readonly prisma: PrismaService) {}

    list(actorId: string, query: TAdminClubsQuery): Promise<IAdminClubs> {
        return this.prisma.$transaction(
            async (tx) => {
                await assertAppAdmin(tx, actorId);
                const now = new Date();
                const pro: Prisma.MembershipWhereInput = {
                    role: 'ADMIN',
                    status: 'ACTIVE',
                    user: {
                        status: 'ACTIVE',
                        subscription: {
                            status: { notIn: ['PENDING', 'ENDED'] },
                            paidThrough: { gt: now },
                        },
                    },
                };
                const search = query.q.replace(/[\\%_]/gu, '\\$&');
                let memberships: Prisma.ClubWhereInput['memberships'];
                if (query.plan === 'PRO') memberships = { some: pro };
                if (query.plan === 'FREE') memberships = { none: pro };
                const where: Prisma.ClubWhereInput = {
                    deletedAt: null,
                    memberships,
                    OR: search
                        ? [
                              { name: { contains: search, mode: 'insensitive' } },
                              {
                                  memberships: {
                                      some: {
                                          role: 'ADMIN',
                                          status: 'ACTIVE',
                                          user: {
                                              status: { not: 'ANONYMIZED' },
                                              displayName: {
                                                  contains: search,
                                                  mode: 'insensitive',
                                              },
                                          },
                                      },
                                  },
                              },
                          ]
                        : undefined,
                };
                const total = await tx.club.count({ where });
                const pages = Math.max(1, Math.ceil(total / ADMIN_CLUBS_PAGE_SIZE));
                const page = Math.min(query.page, pages);
                const clubs = await tx.club.findMany({
                    where,
                    orderBy: [{ name: 'asc' }, { id: 'asc' }],
                    take: ADMIN_CLUBS_PAGE_SIZE,
                    skip: (page - 1) * ADMIN_CLUBS_PAGE_SIZE,
                    select: {
                        id: true,
                        name: true,
                        lifecycle: true,
                        createdAt: true,
                        memberships: {
                            where: { role: 'ADMIN', status: 'ACTIVE' },
                            select: {
                                user: {
                                    select: {
                                        id: true,
                                        displayName: true,
                                        status: true,
                                        subscription: {
                                            select: { status: true, paidThrough: true },
                                        },
                                    },
                                },
                            },
                        },
                        _count: {
                            select: {
                                memberships: { where: { status: 'ACTIVE' } },
                                sessions: true,
                            },
                        },
                    },
                });
                return {
                    total,
                    page,
                    pages,
                    items: clubs.map((club) => {
                        const owner = club.memberships[0]?.user;
                        return {
                            id: club.id,
                            name: club.name,
                            lifecycle: club.lifecycle,
                            owner:
                                owner && owner.status !== 'ANONYMIZED'
                                    ? { id: owner.id, displayName: owner.displayName }
                                    : null,
                            plan:
                                owner?.status === 'ACTIVE'
                                    ? getSubscriptionPlan(owner.subscription, now)
                                    : 'FREE',
                            memberCount: club._count.memberships,
                            sessionCount: club._count.sessions,
                            createdAt: club.createdAt.toISOString(),
                        };
                    }),
                };
            },
            { isolationLevel: 'RepeatableRead' },
        );
    }

    targets(actorId: string, clubId: string) {
        return this.prisma.$transaction(
            async (tx) => {
                await assertAppAdmin(tx, actorId);
                if (
                    !(await tx.club.findFirst({
                        where: { id: clubId, deletedAt: null },
                        select: { id: true },
                    }))
                )
                    throw new NotFoundException();
                const memberships = await tx.membership.findMany({
                    where: {
                        clubId,
                        status: 'ACTIVE',
                        role: { not: 'ADMIN' },
                        user: { status: 'ACTIVE' },
                    },
                    select: { user: { select: { id: true, displayName: true } } },
                    orderBy: [{ user: { displayName: 'asc' } }, { userId: 'asc' }],
                });
                return memberships.map(({ user }) => user);
            },
            { isolationLevel: 'RepeatableRead' },
        );
    }
}
