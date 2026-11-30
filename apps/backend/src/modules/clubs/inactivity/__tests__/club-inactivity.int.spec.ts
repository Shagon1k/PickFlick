import { randomUUID } from 'node:crypto';

import type { IClubSettings } from '@pickflick/contracts';

import {
    addMember,
    createSession,
    createUser,
    type ITestApi,
    startTestApi,
    withFailingInsert,
} from '../../../../testing/integration.js';
import { removeUsers } from '../../../../testing/remove-users.js';
import { lockClub } from '../../access/club-access.js';
import { recordClubActivity } from '../../access/club-activity.js';
import { ClubInactivity } from '../club-inactivity.js';

const DAY = 86400_000;
const NOW = new Date('2026-11-30T12:00:00Z');

describe('ClubInactivity', () => {
    let api: ITestApi;
    let worker: ClubInactivity;
    let users: string[];
    let admin: string;
    let member: string;
    let clubId: string;
    const log = vi.fn();

    beforeAll(async () => {
        api = await startTestApi();
        worker = new ClubInactivity(api.prisma, api.transactions, log);
    });
    beforeEach(async () => {
        admin = await createUser(api.prisma);
        member = await createUser(api.prisma);
        users = [admin, member];
        clubId = randomUUID();
        await api.prisma.club.create({
            data: { id: clubId, name: 'Inactivity Club', lastActivityAt: ago(180) },
        });
        await addMember(api.prisma, clubId, admin, 'ADMIN');
        await addMember(api.prisma, clubId, member);
        log.mockClear();
    });
    afterEach(async () => {
        await removeUsers(api.prisma, users);
    });
    afterAll(async () => {
        await api.close();
    });

    function ago(days: number, offset = 0) {
        return new Date(NOW.getTime() - days * DAY + offset);
    }
    async function activity(at: Date) {
        await api.prisma.club.update({ where: { id: clubId }, data: { lastActivityAt: at } });
    }
    async function pay(paidThrough = new Date(NOW.getTime() + DAY)) {
        await api.prisma.subscription.upsert({
            where: { userId: admin },
            create: { userId: admin, plan: 'PRO', status: 'ACTIVE', paidThrough },
            update: { status: 'ACTIVE', paidThrough },
        });
    }
    const readClub = () => api.prisma.club.findUniqueOrThrow({ where: { id: clubId } });
    const decisions = () => api.prisma.clubInactivityDecision.findMany({ where: { clubId } });
    const notices = () => api.prisma.notification.findMany({ where: { clubId } });

    it('should warn Free Admins at 173 days and archive at exactly 180 days', async () => {
        await activity(ago(173, 1));
        expect(await worker.execute(clubId, NOW)).toBe('STALE');
        await activity(ago(173));
        expect(await worker.execute(clubId, NOW)).toBe('WARNING');
        expect(await notices()).toMatchObject([
            { recipientId: admin, event: 'CLUB_INACTIVITY_WARNING', inApp: true, email: false },
        ]);
        expect(await worker.execute(clubId, new Date(NOW.getTime() + 7 * DAY - 1))).toBe(
            'ALREADY_DECIDED',
        );
        expect(await worker.execute(clubId, new Date(NOW.getTime() + 7 * DAY))).toBe('ARCHIVED');
        expect((await readClub()).lifecycle).toBe('ARCHIVED');
        expect((await notices()).filter((notice) => notice.event === 'CLUB_ARCHIVED')).toHaveLength(
            2,
        );
    });

    it('should use controlled Pro clocks and the paid-through boundary', async () => {
        await pay();
        expect(await worker.execute(clubId, NOW)).toBe('STALE');
        await activity(ago(353, 1));
        expect(await worker.execute(clubId, NOW)).toBe('STALE');
        await activity(ago(353));
        expect(await worker.execute(clubId, NOW)).toBe('WARNING');
        await activity(ago(360));
        expect(await worker.execute(clubId, NOW)).toBe('ARCHIVED');
        expect(await decisions()).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ graceDays: 360, stage: 'ARCHIVED' }),
            ]),
        );
    });

    it('should reconcile a downgrade at expiry and preserve the Subscription', async () => {
        await activity(ago(200));
        await pay(NOW);
        const subscription = await api.prisma.subscription.findUnique({ where: { userId: admin } });
        await worker.runOnce(NOW);
        expect((await readClub()).lifecycle).toBe('ARCHIVED');
        expect(await decisions()).toMatchObject([{ graceDays: 180, stage: 'ARCHIVED' }]);
        expect(await api.prisma.subscription.findUnique({ where: { userId: admin } })).toEqual(
            subscription,
        );
    });

    it('should recalculate a queued candidate after upgrade and activity', async () => {
        await pay();
        expect(await worker.execute(clubId, NOW)).toBe('STALE');
        await activity(NOW);
        expect(await worker.execute(clubId, NOW)).toBe('STALE');
        expect(await decisions()).toEqual([]);
    });

    it('should archive once across concurrent and restarted workers without deleting history or ownership', async () => {
        const session = await createSession(api.prisma, clubId, {
            type: 'FULL_CYCLE',
            phase: 'NOMINATION',
            deadlineAt: ago(1),
        });
        const memberships = await api.prisma.membership.findMany({ where: { clubId } });
        const restarted = new ClubInactivity(api.prisma, api.transactions, log);
        await Promise.all([worker.runOnce(NOW), restarted.runOnce(NOW)]);
        await restarted.runOnce(NOW);
        expect(await decisions()).toHaveLength(1);
        expect(await notices()).toHaveLength(2);
        const preserved = await api.prisma.session.findUniqueOrThrow({ where: { id: session.id } });
        expect(preserved).toEqual({
            ...session,
            progressVersion: session.progressVersion + 1,
            updatedAt: preserved.updatedAt,
        });
        expect(await api.prisma.membership.findMany({ where: { clubId } })).toEqual(memberships);
        expect((await readClub()).deletedAt).toBeNull();
    });

    it('should roll back the decision and archive when notification persistence fails, then retry', async () => {
        await withFailingInsert(
            api.prisma,
            'Notification',
            `NEW."clubId" = '${clubId}'::uuid`,
            async () => {
                await worker.runOnce(NOW);
            },
        );
        expect((await readClub()).lifecycle).toBe('ACTIVE');
        expect(await decisions()).toEqual([]);
        expect(await notices()).toEqual([]);
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({ event: 'inactivity.failure', clubId }),
        );
        await worker.runOnce(NOW);
        expect((await readClub()).lifecycle).toBe('ARCHIVED');
    });

    it('should persist opted-in Admin email intent once and resolve an authorized Club link', async () => {
        await activity(ago(173));
        await api.prisma.notificationPreference.create({
            data: { userId: admin, event: 'CLUB_INACTIVITY_WARNING', inApp: true, email: true },
        });
        await Promise.all([worker.execute(clubId, NOW), worker.execute(clubId, NOW)]);
        const rows = await notices();
        expect(rows).toMatchObject([{ recipientId: admin, email: true }]);
        expect(
            await api.prisma.notificationEmailDelivery.count({
                where: { notificationId: rows[0]!.id },
            }),
        ).toBe(1);
        const response = await api.expectStatus(200, '/notifications', { userId: admin });
        expect(JSON.stringify(await response.json())).toContain(`/clubs/${clubId}`);
    });

    it('should serialize activity with a stale worker candidate and keep the newer timestamp', async () => {
        let queued: Promise<string> | undefined;
        await api.transactions.write(async (tx) => {
            await lockClub(tx, clubId);
            queued = worker.execute(clubId, NOW);
            await recordClubActivity(tx, clubId, NOW);
            await recordClubActivity(tx, clubId, ago(1));
        });
        expect(await queued).toBe('STALE');
        expect((await readClub()).lastActivityAt).toEqual(NOW);
        expect(await decisions()).toEqual([]);
    });

    it('should exclude deleted, archived and missing Clubs and respect cancellation', async () => {
        await api.prisma.club.update({
            where: { id: clubId },
            data: { deletedAt: NOW, lifecycle: 'ARCHIVED' },
        });
        await worker.runOnce(NOW);
        expect(await worker.execute(clubId, NOW)).toBe('STALE');
        expect(await worker.execute(randomUUID(), NOW)).toBe('STALE');
        await api.prisma.club.update({
            where: { id: clubId },
            data: { deletedAt: null, lifecycle: 'ACTIVE' },
        });
        await worker.runOnce(NOW, AbortSignal.abort());
        expect(await decisions()).toEqual([]);
    });

    it('should keep archived history readable, reject member reactivation, and reset the Admin clock', async () => {
        await worker.execute(clubId, NOW);
        const response = await api.expectStatus(200, `/clubs/${clubId}/settings`, {
            userId: member,
        });
        const settings = (await response.json()) as IClubSettings;
        expect(settings.access.reasons).toContain('ARCHIVED');
        expect(settings.permissions).toMatchObject({ manageSettings: false, participate: false });
        await api.expectStatus(403, `/clubs/${clubId}/reactivate`, {
            userId: member,
            method: 'POST',
            json: {},
        });
        await api.expectStatus(204, `/clubs/${clubId}/reactivate`, {
            userId: admin,
            method: 'POST',
            json: {},
        });
        const club = await readClub();
        expect(club.lifecycle).toBe('ACTIVE');
        expect(club.lastActivityAt.getTime()).toBeGreaterThan(ago(1).getTime());
        expect(await worker.execute(clubId, club.lastActivityAt)).toBe('STALE');
        expect(
            await worker.execute(clubId, new Date(club.lastActivityAt.getTime() + 180 * DAY)),
        ).toBe('ARCHIVED');
        expect((await decisions()).filter((row) => row.stage === 'ARCHIVED')).toHaveLength(2);
    });

    it('should preserve the archived state when reactivation exceeds the Admin plan limit', async () => {
        await worker.execute(clubId, NOW);
        await api.expectStatus(201, '/clubs', {
            userId: admin,
            method: 'POST',
            json: { name: 'New active Club', selectionScaleMin: 0, selectionScaleMax: 5 },
        });
        const response = await api.expectStatus(409, `/clubs/${clubId}/reactivate`, {
            userId: admin,
            method: 'POST',
            json: {},
        });
        expect(await response.json()).toMatchObject({
            error: { reason: 'ADMIN_CLUB_LIMIT_REACHED' },
        });
        expect((await readClub()).lifecycle).toBe('ARCHIVED');
    });

    it('should reset activity only for successful commands and leave read requests passive', async () => {
        const before = (await readClub()).lastActivityAt;
        await api.expectStatus(200, `/clubs/${clubId}/settings`, { userId: admin });
        await api.expectStatus(403, `/clubs/${clubId}/settings`, {
            userId: member,
            method: 'PATCH',
            json: { name: 'Rejected change' },
        });
        expect((await readClub()).lastActivityAt).toEqual(before);
        await api.expectStatus(200, `/clubs/${clubId}/settings`, {
            userId: admin,
            method: 'PATCH',
            json: { name: 'Active again' },
        });
        expect((await readClub()).lastActivityAt.getTime()).toBeGreaterThan(before.getTime());
        expect(await worker.execute(clubId, (await readClub()).lastActivityAt)).toBe('STALE');
    });
});
