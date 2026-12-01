import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { type IAdminClubReceipt, type TAdminClubOperation } from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

import { lockKey } from '../../../database/advisory-lock.js';
import { assertBelowAdminLimit, lockClub, recordAudit } from '../../clubs/access/club-access.js';
import { Transactions } from '../../notifications/transactions.js';
import { assertAppAdmin } from '../admin-access.js';

@Injectable()
export class AdminClubOperationsService {
    constructor(private readonly transactions: Transactions) {}

    execute(
        actorId: string,
        clubId: string,
        body: TAdminClubOperation,
    ): Promise<IAdminClubReceipt> {
        return this.transactions.write(async (tx) => {
            await lockKey(tx, `admin-request:${body.requestId}`);
            const newOwnerId = body.action === 'TRANSFER' ? body.newOwnerId : null;
            if (newOwnerId) await lockKey(tx, `club-admin:${newOwnerId}`);
            await lockClub(tx, clubId);
            // Match account deletion's Club -> User order and suspension's sorted User locks.
            const targetId = newOwnerId ?? actorId;
            await tx.$queryRaw`SELECT id FROM "User" WHERE id IN (${actorId}::uuid, ${targetId}::uuid) ORDER BY id FOR UPDATE`;
            await assertAppAdmin(tx, actorId);
            const action = body.action === 'TRANSFER' ? 'CLUB_TRANSFERRED' : 'CLUB_DELETED';
            const previous = await tx.adminAuditEvent.findUnique({ where: { id: body.requestId } });
            if (previous) {
                assertReceiptMatches(previous, {
                    actorId,
                    clubId,
                    action,
                    newOwnerId,
                });
                return { eventId: previous.id, action: body.action, changed: previous.changed };
            }
            const club = await tx.club.findFirst({
                where: { id: clubId, deletedAt: null },
                select: { name: true, lifecycle: true },
            });
            if (!club) throw new NotFoundException();
            if (body.confirmation !== club.name)
                throw new BadRequestException({ reason: 'CONFIRMATION_MISMATCH' });
            const previousOwner = await tx.membership.findFirst({
                where: { clubId, status: 'ACTIVE', role: 'ADMIN' },
            });
            let hasChanged = true;
            if (body.action === 'TRANSFER') {
                hasChanged = await transfer(tx, {
                    actorId,
                    clubId,
                    newOwnerId: body.newOwnerId,
                    lifecycle: club.lifecycle,
                    previousOwner,
                });
            } else {
                if (await tx.session.count({ where: { clubId } }))
                    throw new ConflictException({ reason: 'SESSION_HISTORY' });
                const now = new Date();
                // The tombstone retains metadata and audit evidence; every Club read excludes it.
                await tx.club.update({
                    where: { id: clubId },
                    data: { deletedAt: now, lifecycle: 'ARCHIVED' },
                });
                await tx.membership.updateMany({
                    where: { clubId, status: 'ACTIVE' },
                    data: { status: 'REMOVED', leftAt: now },
                });
                await tx.clubInvite.updateMany({
                    where: { clubId, revokedAt: null, respondedAt: null },
                    data: { revokedAt: now },
                });
            }
            await tx.adminAuditEvent.create({
                data: {
                    id: body.requestId,
                    actorId,
                    targetId: clubId,
                    action,
                    changed: hasChanged,
                    revokedSessions: 0,
                    previousOwnerId: previousOwner?.userId,
                    newOwnerId,
                },
            });
            return { eventId: body.requestId, action: body.action, changed: hasChanged };
        });
    }
}

async function transfer(
    tx: Prisma.TransactionClient,
    input: {
        actorId: string;
        clubId: string;
        newOwnerId: string;
        lifecycle: 'ACTIVE' | 'ARCHIVED';
        previousOwner: { id: string; userId: string } | null;
    },
) {
    const target = await tx.membership.findFirst({
        where: {
            clubId: input.clubId,
            userId: input.newOwnerId,
            status: 'ACTIVE',
            user: { status: 'ACTIVE' },
        },
        select: { id: true, role: true },
    });
    if (!target) throw new ConflictException({ reason: 'TRANSFER_TARGET_INELIGIBLE' });
    if (target.role === 'ADMIN') return false;
    if (input.lifecycle === 'ACTIVE') await assertBelowAdminLimit(tx, input.newOwnerId);
    if (input.previousOwner) {
        await tx.membership.update({
            where: { id: input.previousOwner.id },
            data: { role: 'MEMBER' },
        });
        await recordAudit(tx, {
            clubId: input.clubId,
            actorUserId: input.actorId,
            subjectUserId: input.previousOwner.userId,
            subjectMembershipId: input.previousOwner.id,
            action: 'MEMBERSHIP_ROLE_CHANGED',
            previousRole: 'ADMIN',
            nextRole: 'MEMBER',
        });
    }
    await tx.membership.update({ where: { id: target.id }, data: { role: 'ADMIN' } });
    await recordAudit(tx, {
        clubId: input.clubId,
        actorUserId: input.actorId,
        subjectUserId: input.newOwnerId,
        subjectMembershipId: target.id,
        action: 'ADMIN_TRANSFERRED',
        previousRole: target.role,
        nextRole: 'ADMIN',
    });
    return true;
}

function assertReceiptMatches(
    previous: { actorId: string; targetId: string; action: string; newOwnerId: string | null },
    expected: { actorId: string; clubId: string; action: string; newOwnerId: string | null },
) {
    if (
        previous.actorId !== expected.actorId ||
        previous.targetId !== expected.clubId ||
        previous.action !== expected.action ||
        previous.newOwnerId !== expected.newOwnerId
    )
        throw new ConflictException({ reason: 'REQUEST_REUSED' });
}
