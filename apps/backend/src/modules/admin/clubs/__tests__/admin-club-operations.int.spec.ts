import { randomBytes, randomUUID } from 'node:crypto';

import type { IAdminClubReceipt, TAdminClubOperation } from '@pickflick/contracts';

import {
    addMember,
    createSession,
    createUser,
    type ITestApi,
    startTestApi,
    withFailingInsert,
} from '../../../../testing/integration.js';
import { removeUsers } from '../../../../testing/remove-users.js';

describe('AdminClubOperationsService', () => {
    let api: ITestApi;
    let actorId: string;
    let ownerId: string;
    let targetId: string;
    let clubId: string;
    let ids: string[];
    beforeAll(async () => {
        api = await startTestApi();
    });
    afterAll(async () => {
        await api.close();
    });
    beforeEach(async () => {
        actorId = await createUser(api.prisma);
        ownerId = await createUser(api.prisma);
        targetId = await createUser(api.prisma);
        ids = [actorId, ownerId, targetId];
        await api.prisma.user.update({ where: { id: actorId }, data: { appRole: 'APP_ADMIN' } });
        clubId = randomUUID();
        await api.prisma.club.create({ data: { id: clubId, name: 'Test Club' } });
        await addMember(api.prisma, clubId, ownerId, 'ADMIN');
        await addMember(api.prisma, clubId, targetId, 'MODERATOR');
    });
    afterEach(async () => {
        await api.prisma.adminAuditEvent.deleteMany({ where: { actorId: { in: ids } } });
        await removeUsers(api.prisma, ids);
    });
    function transfer(newOwnerId = targetId): TAdminClubOperation {
        return {
            requestId: randomUUID(),
            confirmation: 'Test Club',
            action: 'TRANSFER',
            newOwnerId,
        };
    }
    function deletion(): TAdminClubOperation {
        return { requestId: randomUUID(), confirmation: 'Test Club', action: 'DELETE' };
    }
    function execute(body: unknown = transfer(), userId = actorId, id = clubId) {
        return api.request(`/admin/clubs/${id}/operation`, { method: 'PUT', userId, json: body });
    }
    function members() {
        return api.prisma.membership.findMany({ where: { clubId }, orderBy: { id: 'asc' } });
    }
    async function receipt(response: Response) {
        return (await response.json()) as IAdminClubReceipt;
    }

    it('should authorize every command in the database and reject forged input and stale authority', async () => {
        const path = `/admin/clubs/${clubId}/operation`;
        expect((await api.request(path, { method: 'PUT', json: transfer() })).status).toBe(401);
        expect((await execute(transfer(), ownerId)).status).toBe(403);
        expect((await execute(deletion(), targetId)).status).toBe(403);
        expect((await execute({ ...transfer(), actorId: ownerId })).status).toBe(400);
        expect((await execute({ ...transfer(), requestId: 'bad' })).status).toBe(400);
        expect((await execute({ ...deletion(), confirmation: 'test club' })).status).toBe(400);
        expect((await execute({ ...transfer(), confirmation: 'Old name' })).status).toBe(400);
        await api.prisma.user.update({ where: { id: actorId }, data: { status: 'SUSPENDED' } });
        expect((await execute()).status).toBe(403);
        await api.prisma.user.update({
            where: { id: actorId },
            data: { status: 'ACTIVE', appRole: 'USER' },
        });
        expect((await execute()).status).toBe(403);
        expect(await api.prisma.adminAuditEvent.count()).toBe(0);
        expect((await members()).find((member) => member.userId === ownerId)?.role).toBe('ADMIN');
    });

    it('should reject outsiders, departed members, inactive accounts and target entitlement limits', async () => {
        expect((await execute(transfer(actorId))).status).toBe(409);
        await api.prisma.membership.updateMany({
            where: { userId: targetId },
            data: { status: 'LEFT', leftAt: new Date() },
        });
        expect((await execute()).status).toBe(409);
        await api.prisma.membership.updateMany({
            where: { userId: targetId },
            data: { status: 'ACTIVE', leftAt: null },
        });
        for (const status of ['SUSPENDED', 'ANONYMIZED'] as const) {
            await api.prisma.user.update({ where: { id: targetId }, data: { status } });
            expect((await execute()).status).toBe(409);
        }
        await api.prisma.user.update({ where: { id: targetId }, data: { status: 'ACTIVE' } });
        const other = await api.prisma.club.create({
            data: { id: randomUUID(), name: 'Other Club' },
        });
        await addMember(api.prisma, other.id, targetId, 'ADMIN');
        expect((await execute()).status).toBe(409);
        expect(await api.prisma.adminAuditEvent.count()).toBe(0);
        await api.prisma.club.update({ where: { id: clubId }, data: { lifecycle: 'ARCHIVED' } });
        expect((await execute()).status).toBe(200);
    });

    it('should transfer atomically, preserve shared history and subscriptions and notify affected members', async () => {
        const session = await createSession(api.prisma, clubId, {
            type: 'FULL_CYCLE',
            phase: 'NOMINATION',
        });
        const subscription = await api.prisma.subscription.create({
            data: { userId: ownerId, status: 'ACTIVE', paidThrough: new Date(Date.now() + 60_000) },
        });
        const before = await members();
        const body = transfer();
        expect((await execute(body)).status).toBe(200);
        const after = await members();
        expect(after).toEqual(
            before.map((member) => ({
                ...member,
                role: member.userId === targetId ? 'ADMIN' : 'MEMBER',
                updatedAt: after.find((row) => row.id === member.id)!.updatedAt,
            })),
        );
        expect(await api.prisma.session.findUnique({ where: { id: session.id } })).toEqual(session);
        expect(await api.prisma.subscription.findUnique({ where: { userId: ownerId } })).toEqual(
            subscription,
        );
        expect(
            await api.prisma.subscription.findUnique({ where: { userId: targetId } }),
        ).toBeNull();
        expect(
            await api.prisma.adminAuditEvent.findUnique({ where: { id: body.requestId } }),
        ).toMatchObject({
            actorId,
            targetId: clubId,
            action: 'CLUB_TRANSFERRED',
            previousOwnerId: ownerId,
            newOwnerId: targetId,
            changed: true,
        });
        expect((await api.request(`/clubs/${clubId}`, { userId: actorId })).status).toBe(404);
        expect(
            await api.prisma.notification.count({
                where: { recipientId: targetId, event: 'MEMBERSHIP_ROLE_CHANGED' },
            }),
        ).toBe(1);
        expect(
            await api.prisma.notification.count({
                where: { recipientId: ownerId, event: 'MEMBERSHIP_ROLE_CHANGED' },
            }),
        ).toBe(1);
        expect(await api.prisma.notification.count({ where: { recipientId: actorId } })).toBe(0);
    });

    it('should serialize deletion with a Session creation already holding the Club lock', async () => {
        let hasLocked: () => void = () => undefined;
        let releaseLock: () => void = () => undefined;
        const locked = new Promise<void>((resolve) => {
            hasLocked = resolve;
        });
        const release = new Promise<void>((resolve) => {
            releaseLock = resolve;
        });
        const creation = api.prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Club" WHERE id = ${clubId}::uuid FOR UPDATE`;
            hasLocked();
            await release;
            return tx.session.create({
                data: {
                    id: randomUUID(),
                    clubId,
                    type: 'FULL_CYCLE',
                    phase: 'NOMINATION',
                    selectionScaleMin: 0,
                    selectionScaleMax: 5,
                },
            });
        });
        await locked;
        const deletionResponse = execute(deletion());
        try {
            await vi.waitFor(async () => {
                const waiting = await api.prisma.$queryRaw<{ isBlocked: boolean }[]>`SELECT EXISTS (
                    SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
                    AND wait_event_type = 'Lock' AND query LIKE '%SELECT id FROM "Club" WHERE id =%'
                ) AS "isBlocked"`;
                expect(waiting[0]?.isBlocked).toBe(true);
            });
        } finally {
            releaseLock();
        }
        await creation;
        expect((await deletionResponse).status).toBe(409);
        expect(await api.prisma.session.count({ where: { clubId } })).toBe(1);
        expect(
            (await api.prisma.club.findUniqueOrThrow({ where: { id: clubId } })).deletedAt,
        ).toBeNull();
        expect(await api.prisma.adminAuditEvent.count()).toBe(0);
    });

    it('should serialize simultaneous transfers and replay receipts without undoing a later transfer', async () => {
        const otherId = await createUser(api.prisma);
        ids.push(otherId);
        await addMember(api.prisma, clubId, otherId);
        const first = transfer();
        const results = await Promise.all([
            execute(first),
            execute(
                {
                    ...first,
                    requestId: first.requestId.toUpperCase(),
                    newOwnerId: targetId.toUpperCase(),
                },
                actorId,
                clubId.toUpperCase(),
            ),
        ]);
        expect(results.map((result) => result.status)).toEqual([200, 200]);
        expect(await receipt(results[0])).toEqual(await receipt(results[1]));
        expect(await api.prisma.adminAuditEvent.count()).toBe(1);
        expect((await execute(transfer(otherId))).status).toBe(200);
        expect((await execute(first)).status).toBe(200);
        expect((await execute({ ...first, newOwnerId: otherId })).status).toBe(409);
        expect(
            (await members())
                .filter((member) => member.role === 'ADMIN')
                .map((member) => member.userId),
        ).toEqual([otherId]);
        const commands = await Promise.all([execute(transfer()), execute(transfer(ownerId))]);
        expect(commands.map((result) => result.status)).toEqual([200, 200]);
        expect((await members()).filter((member) => member.role === 'ADMIN')).toHaveLength(1);
    });

    it('should recover an adminless Club only to an existing active member', async () => {
        await api.prisma.membership.updateMany({
            where: { clubId, role: 'ADMIN' },
            data: { role: 'MEMBER' },
        });
        expect((await execute()).status).toBe(200);
        expect((await members()).find((member) => member.userId === targetId)?.role).toBe('ADMIN');
        const noOp = await receipt(await execute());
        expect(noOp.changed).toBe(false);
    });

    it('should reject every kind of Session history and retain the whole Club', async () => {
        const before = await members();
        for (const phase of ['NOMINATION', 'RATING', 'COMPLETED', 'CANCELLED'] as const) {
            const session = await createSession(api.prisma, clubId, { type: 'FULL_CYCLE', phase });
            expect((await execute(deletion())).status).toBe(409);
            expect(
                (await api.prisma.club.findUniqueOrThrow({ where: { id: clubId } })).deletedAt,
            ).toBeNull();
            expect(await members()).toEqual(before);
            await api.prisma.session.delete({ where: { id: session.id } });
        }
        expect(await api.prisma.adminAuditEvent.count()).toBe(0);
    });

    it('should delete with one tombstone and receipt, revoke access/invitations and leave billing intact', async () => {
        const subscription = await api.prisma.subscription.create({ data: { userId: ownerId } });
        const invitation = await api.prisma.clubInvite.create({
            data: {
                id: randomUUID(),
                clubId,
                inviterId: ownerId,
                tokenDigest: randomBytes(32).toString('hex'),
                expiresAt: new Date(Date.now() + 60_000),
            },
        });
        const body = deletion();
        const responses = await Promise.all([execute(body), execute(body)]);
        expect(responses.map((response) => response.status)).toEqual([200, 200]);
        expect(await receipt(responses[0])).toEqual(await receipt(responses[1]));
        expect(await api.prisma.adminAuditEvent.count()).toBe(1);
        expect(
            (await api.prisma.club.findUniqueOrThrow({ where: { id: clubId } })).deletedAt,
        ).toBeInstanceOf(Date);
        expect(
            (await members()).every((member) => member.status === 'REMOVED' && member.leftAt),
        ).toBe(true);
        expect(
            (await api.prisma.clubInvite.findUniqueOrThrow({ where: { id: invitation.id } }))
                .revokedAt,
        ).toBeInstanceOf(Date);
        expect(await api.prisma.subscription.findUnique({ where: { userId: ownerId } })).toEqual(
            subscription,
        );
        expect((await api.request(`/clubs/${clubId}`, { userId: ownerId })).status).toBe(404);
        expect((await execute(deletion())).status).toBe(404);
        expect((await execute({ ...transfer(), requestId: body.requestId })).status).toBe(409);
        await expect(
            api.prisma.adminAuditEvent.update({
                where: { id: body.requestId },
                data: { changed: false },
            }),
        ).rejects.toThrow();
    });

    it('should roll back all destructive and ownership state if the audit receipt cannot commit', async () => {
        const before = await members();
        for (const body of [transfer(), deletion()]) {
            await withFailingInsert(
                api.prisma,
                'AdminAuditEvent',
                `NEW.id = '${body.requestId}'::uuid`,
                async () => {
                    expect((await execute(body)).status).toBe(500);
                },
            );
            expect(await members()).toEqual(before);
            expect(
                (await api.prisma.club.findUniqueOrThrow({ where: { id: clubId } })).deletedAt,
            ).toBeNull();
            expect(await api.prisma.clubAuditEvent.count({ where: { clubId } })).toBe(0);
            expect(await api.prisma.notification.count({ where: { clubId } })).toBe(0);
        }
        expect((await execute()).status).toBe(200);
    });
});
