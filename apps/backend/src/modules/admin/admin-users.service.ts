import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import {
    ADMIN_USERS_PAGE_SIZE,
    type IAdminUsers,
    type IAdminUserStatusResult,
    type TAdminUsersQuery,
    type TAdminUserStatusRequest,
} from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { PrismaService } from '../../database/prisma.service.js';
import { getSubscriptionPlan } from '../billing/subscription-plan.js';

async function assertAdmin(tx: Prisma.TransactionClient, actorId: string) {
    const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { status: true, appRole: true },
    });
    if (actor?.status !== 'ACTIVE' || actor.appRole !== 'APP_ADMIN') throw new ForbiddenException();
}

@Injectable()
export class AdminUsersService {
    constructor(private readonly prisma: PrismaService) {}

    list(actorId: string, query: TAdminUsersQuery): Promise<IAdminUsers> {
        return this.prisma.$transaction(
            async (tx) => {
                await assertAdmin(tx, actorId);
                const where: Prisma.UserWhereInput = {
                    status: query.status === 'ALL' ? { in: ['ACTIVE', 'SUSPENDED'] } : query.status,
                    OR: query.q
                        ? [
                              {
                                  displayName: {
                                      contains: escapeSearch(query.q),
                                      mode: 'insensitive',
                                  },
                              },
                              { email: { contains: escapeSearch(query.q), mode: 'insensitive' } },
                          ]
                        : undefined,
                };
                const total = await tx.user.count({ where });
                const pages = Math.max(1, Math.ceil(total / ADMIN_USERS_PAGE_SIZE));
                const page = Math.min(query.page, pages);
                const users = await tx.user.findMany({
                    where,
                    orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
                    skip: (page - 1) * ADMIN_USERS_PAGE_SIZE,
                    take: ADMIN_USERS_PAGE_SIZE,
                    select: {
                        id: true,
                        displayName: true,
                        email: true,
                        appRole: true,
                        status: true,
                        createdAt: true,
                        subscription: { select: { status: true, paidThrough: true } },
                        _count: {
                            select: {
                                memberships: {
                                    where: { status: 'ACTIVE', club: { deletedAt: null } },
                                },
                            },
                        },
                    },
                });
                const now = new Date();
                return {
                    total,
                    page,
                    pages,
                    items: users.map((user) => ({
                        id: user.id,
                        displayName: user.displayName,
                        email: user.email,
                        appRole: user.appRole,
                        status: user.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
                        plan: getSubscriptionPlan(user.subscription, now),
                        clubCount: user._count.memberships,
                        createdAt: user.createdAt.toISOString(),
                    })),
                };
            },
            { isolationLevel: 'RepeatableRead' },
        );
    }

    setStatus(
        actorId: string,
        targetId: string,
        body: TAdminUserStatusRequest,
    ): Promise<IAdminUserStatusResult> {
        return this.prisma.$transaction(async (tx) => {
            // A fixed order also serializes two Admins acting on one another.
            await tx.$queryRaw`SELECT id FROM "User" WHERE id IN (${actorId}::uuid, ${targetId}::uuid) ORDER BY id FOR UPDATE`;
            await assertAdmin(tx, actorId);
            const action = body.status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_REINSTATED';
            const previous = await tx.adminAuditEvent.findUnique({ where: { id: body.requestId } });
            if (previous) {
                if (
                    previous.actorId !== actorId ||
                    previous.targetId !== targetId ||
                    previous.action !== action
                )
                    throw new ConflictException({ reason: 'REQUEST_REUSED' });
                return {
                    eventId: previous.id,
                    status: body.status,
                    changed: previous.changed,
                    revokedSessions: previous.revokedSessions,
                };
            }
            const target = await tx.user.findUnique({
                where: { id: targetId },
                select: { displayName: true, status: true },
            });
            if (!target || target.status === 'ANONYMIZED') throw new NotFoundException();
            if (body.confirmation !== target.displayName)
                throw new BadRequestException({ reason: 'CONFIRMATION_MISMATCH' });
            const hasChanged = target.status !== body.status;
            if (hasChanged)
                await tx.user.update({ where: { id: targetId }, data: { status: body.status } });
            const revoked =
                body.status === 'SUSPENDED'
                    ? await tx.authSession.deleteMany({ where: { userId: targetId } })
                    : { count: 0 };
            await tx.adminAuditEvent.create({
                data: {
                    id: body.requestId,
                    actorId,
                    targetId,
                    action,
                    changed: hasChanged,
                    revokedSessions: revoked.count,
                },
            });
            return {
                eventId: body.requestId,
                status: body.status,
                changed: hasChanged,
                revokedSessions: revoked.count,
            };
        });
    }
}

function escapeSearch(value: string) {
    return value.replace(/[\\%_]/gu, '\\$&');
}
