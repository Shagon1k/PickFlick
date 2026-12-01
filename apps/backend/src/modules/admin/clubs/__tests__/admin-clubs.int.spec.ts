import { randomUUID } from 'node:crypto';

import type { IAdminClubs, IAdminTransferTarget } from '@pickflick/contracts';

import {
    addMember,
    createUser,
    type ITestApi,
    startTestApi,
} from '../../../../testing/integration.js';
import { removeUsers } from '../../../../testing/remove-users.js';

describe('AdminClubsService', () => {
    let api: ITestApi;
    let actorId: string;
    let ownerId: string;
    let memberId: string;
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
        memberId = await createUser(api.prisma);
        ids = [actorId, ownerId, memberId];
        await api.prisma.user.update({ where: { id: actorId }, data: { appRole: 'APP_ADMIN' } });
        clubId = randomUUID();
        await api.prisma.club.create({
            data: {
                id: clubId,
                name: 'Search%_ Club',
                description: 'Private description',
                avatarObjectKey: 'private-key',
            },
        });
        await addMember(api.prisma, clubId, ownerId, 'ADMIN');
        await addMember(api.prisma, clubId, memberId);
    });
    afterEach(async () => {
        await removeUsers(api.prisma, ids);
    });
    function request(path: string, userId = actorId) {
        return api.request(path, { userId });
    }
    async function list(query = '') {
        return (await (await request(`/admin/clubs${query}`)).json()) as IAdminClubs;
    }

    it('should deny anonymous, normal-user and stale Admin reads and disclose no private Club content', async () => {
        for (const path of ['/admin/clubs', `/admin/clubs/${clubId}/targets`]) {
            expect((await api.request(path)).status).toBe(401);
            expect((await request(path, ownerId)).status).toBe(403);
        }
        const response = await request('/admin/clubs');
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        const data = await response.text();
        expect(data).not.toContain('Private description');
        expect(data).not.toContain('private-key');
        expect(data).not.toContain('@example.invalid');
        await api.prisma.user.update({ where: { id: actorId }, data: { appRole: 'USER' } });
        expect((await request('/admin/clubs')).status).toBe(403);
        await api.prisma.user.update({
            where: { id: actorId },
            data: { appRole: 'APP_ADMIN', status: 'SUSPENDED' },
        });
        expect((await request(`/admin/clubs/${clubId}/targets`)).status).toBe(403);
    });

    it('should search literally by Club or owner, filter live paid access and exclude deleted Clubs', async () => {
        expect((await list('?q=%25_')).items.map((club) => club.id)).toEqual([clubId]);
        expect((await list('?q=test%20user')).items.map((club) => club.id)).toEqual([clubId]);
        expect((await list('?q=%25_&plan=PRO')).total).toBe(0);
        await api.prisma.subscription.create({
            data: {
                userId: ownerId,
                status: 'ACTIVE',
                cancelAtPeriodEnd: true,
                paidThrough: new Date(Date.now() + 60_000),
            },
        });
        expect((await list('?q=%25_&plan=PRO')).items[0]).toMatchObject({
            id: clubId,
            plan: 'PRO',
            memberCount: 2,
            sessionCount: 0,
        });
        expect((await list('?q=%25_&plan=FREE')).total).toBe(0);
        await api.prisma.subscription.update({
            where: { userId: ownerId },
            data: { paidThrough: new Date(Date.now() - 1000) },
        });
        expect((await list('?q=%25_&plan=FREE')).items.map((club) => club.id)).toEqual([clubId]);
        await api.prisma.club.update({
            where: { id: clubId },
            data: { deletedAt: new Date(), lifecycle: 'ARCHIVED' },
        });
        expect((await list('?q=%25_')).total).toBe(0);
        expect((await request(`/admin/clubs/${clubId}/targets`)).status).toBe(404);
    });

    it('should use stable bounded pages and reject unsupported or repeated filters', async () => {
        for (let index = 0; index < 26; index++) {
            const club = await api.prisma.club.create({
                data: { id: randomUUID(), name: `Paged ${String(index).padStart(2, '0')}` },
            });
            await addMember(api.prisma, club.id, ownerId, 'ADMIN');
        }
        const first = await list('?q=Paged');
        const last = await list('?q=Paged&page=99');
        expect(first).toMatchObject({ total: 26, pages: 2, page: 1 });
        expect(first.items).toHaveLength(25);
        expect(last).toMatchObject({ page: 2, pages: 2 });
        expect(last.items).toHaveLength(1);
        expect(first.items.some((club) => last.items.some((other) => other.id === club.id))).toBe(
            false,
        );
        for (const query of ['plan=OTHER', 'page=0', 'q=a&q=b', 'actorId=other'])
            expect((await request(`/admin/clubs?${query}`)).status).toBe(400);
    });

    it('should list only current active non-Admin members as candidates and represent adminless Clubs', async () => {
        const targets = (await (
            await request(`/admin/clubs/${clubId}/targets`)
        ).json()) as IAdminTransferTarget[];
        expect(targets).toEqual([{ id: memberId, displayName: 'Test User' }]);
        await api.prisma.user.update({ where: { id: memberId }, data: { status: 'SUSPENDED' } });
        expect(await (await request(`/admin/clubs/${clubId}/targets`)).json()).toEqual([]);
        await api.prisma.membership.updateMany({
            where: { clubId, role: 'ADMIN' },
            data: { status: 'LEFT', leftAt: new Date() },
        });
        expect((await list('?q=%25_')).items[0]).toMatchObject({ owner: null, plan: 'FREE' });
        expect((await request(`/admin/clubs/${randomUUID()}/targets`)).status).toBe(404);
        expect((await request(`/admin/clubs/${clubId}/targets?role=ADMIN`)).status).toBe(400);
    });
});
