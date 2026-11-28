import { randomUUID } from 'node:crypto';

import type { IClubSettings } from '@pickflick/contracts';

import {
    addMember,
    createUser,
    type ITestApi,
    startTestApi,
} from '../../../../testing/integration.js';
import { removeUsers } from '../../../../testing/remove-users.js';
import { getClubEntitlements } from '../club-tiers.js';

describe('Subscription-derived Club access', () => {
    let api: ITestApi;
    let owner: string;
    let peer: string;
    let users: string[];
    let movieId: string;
    beforeAll(async () => {
        api = await startTestApi();
    });
    beforeEach(async () => {
        owner = await createUser(api.prisma);
        peer = await createUser(api.prisma);
        users = [owner, peer];
        movieId = (await api.prisma.movie.create({ data: { title: 'Preserved film' } })).id;
    });
    afterEach(async () => {
        await removeUsers(api.prisma, users);
        await api.prisma.movie.delete({ where: { id: movieId } });
    });
    afterAll(async () => {
        await api.close();
    });
    async function club(name = 'Recovery Club') {
        const row = await api.prisma.club.create({ data: { id: randomUUID(), name } });
        await addMember(api.prisma, row.id, owner, 'ADMIN');
        return row.id;
    }
    async function read(clubId: string) {
        const response = await api.expectStatus(200, `/clubs/${clubId}/settings`, {
            userId: owner,
        });
        return (await response.json()) as IClubSettings;
    }
    const select = (clubId: string, userId = owner) =>
        api.request('/billing/free-club', { userId, method: 'PUT', json: { clubId } });
    const create = (clubId: string) =>
        api.request(`/clubs/${clubId}/sessions`, {
            userId: owner,
            method: 'POST',
            json: {
                type: 'FULL_CYCLE',
                movieId: null,
                scheduledAt: '2090-12-01T00:00:00Z',
                location: 'Cinema',
                deadlineAt: null,
            },
        });
    const invite = (clubId: string) =>
        api.request(`/clubs/${clubId}/invitations`, { userId: owner, method: 'POST', json: {} });
    const past = (clubId: string) =>
        api.request(`/clubs/${clubId}/sessions/past`, {
            userId: owner,
            method: 'POST',
            json: {
                submissionId: randomUUID(),
                movieId,
                scheduledAt: '2020-01-01T00:00:00Z',
                location: 'Cinema',
                attendees: [],
            },
        });
    async function pay() {
        await api.prisma.subscription.upsert({
            where: { userId: owner },
            create: {
                userId: owner,
                status: 'ACTIVE',
                plan: 'PRO',
                paidThrough: new Date(Date.now() + 86400_000),
            },
            update: {
                status: 'ACTIVE',
                plan: 'PRO',
                paidThrough: new Date(Date.now() + 86400_000),
            },
        });
    }
    it('should apply zero/one-Club Free limits and five-Club Pro limits from the Admin, not the viewer', async () => {
        const createClub = () =>
            api.request('/clubs', {
                userId: owner,
                method: 'POST',
                json: { name: 'New Club', selectionScaleMin: 0, selectionScaleMax: 5 },
            });
        expect((await createClub()).status).toBe(201);
        expect((await createClub()).status).toBe(409);
        await pay();
        for (let index = 0; index < 4; index++) expect((await createClub()).status).toBe(201);
        expect((await createClub()).status).toBe(409);
        const membership = await api.prisma.membership.findFirstOrThrow({
            where: { userId: owner },
        });
        await addMember(api.prisma, membership.clubId, peer);
        expect(await getClubEntitlements(api.prisma, membership.clubId)).toMatchObject({
            tier: 'PRO',
            memberLimit: 16,
            inactivityGraceDays: 360,
        });
        await api.prisma.subscription.update({
            where: { userId: owner },
            data: { paidThrough: new Date(Date.now() - 1) },
        });
        expect(await getClubEntitlements(api.prisma, membership.clubId)).toMatchObject({
            tier: 'FREE',
            memberLimit: 8,
            inactivityGraceDays: 180,
        });
    });
    it('should require an explicit valid choice for multiple Clubs, including old invitation acceptance', async () => {
        const first = await club();
        expect((await read(first)).access.newWorkAllowed).toBe(true);
        const invitation = await invite(first);
        expect(invitation.status).toBe(201);
        const link = (await invitation.json()) as { token: string };
        const second = await club();
        for (const id of [first, second]) {
            expect((await read(id)).access.reasons).toContain('FREE_CLUB_SELECTION');
            expect((await create(id)).status).toBe(409);
            expect((await past(id)).status).toBe(409);
            expect((await invite(id)).status).toBe(409);
        }
        const response = await api.request('/club-invitations/respond', {
            userId: peer,
            method: 'POST',
            json: { token: link.token, decision: 'accept' },
        });
        expect(await response.json()).toMatchObject({ state: 'unavailable' });
        await api.prisma.user.update({ where: { id: owner }, data: { freeClubId: randomUUID() } });
        expect((await read(first)).access.newWorkAllowed).toBe(false);
        expect((await select(first)).status).toBe(204);
        expect((await read(first)).access.newWorkAllowed).toBe(true);
        expect((await read(second)).access.newWorkAllowed).toBe(false);
        expect((await select(second)).status).toBe(204);
        expect((await read(first)).access.newWorkAllowed).toBe(false);
        expect((await read(second)).access.newWorkAllowed).toBe(true);
        await api.prisma.club.update({ where: { id: second }, data: { lifecycle: 'ARCHIVED' } });
        expect((await select(second)).status).toBe(409);
        expect((await read(first)).access.newWorkAllowed).toBe(true);
    });
    it('should reject Members, Moderators, App Admins, foreign Clubs and invalid input', async () => {
        const id = await club();
        const membership = await addMember(api.prisma, id, peer, 'MODERATOR');
        expect((await select(id, peer)).status).toBe(403);
        await api.prisma.membership.update({ where: { id: membership }, data: { role: 'MEMBER' } });
        await api.prisma.user.update({ where: { id: peer }, data: { appRole: 'APP_ADMIN' } });
        expect((await select(id, peer)).status).toBe(403);
        expect((await select(randomUUID())).status).toBe(404);
        expect((await select('invalid')).status).toBe(400);
        expect(
            (await api.request('/billing/free-club', { method: 'PUT', json: { clubId: id } }))
                .status,
        ).toBe(401);
    });
    it('should allow Sessions at eight members, block invitations, and preserve participation and cleanup at nine', async () => {
        const first = await club();
        await club();
        await select(first);
        for (let index = 0; index < 7; index++) {
            const user = await createUser(api.prisma);
            users.push(user);
            await addMember(api.prisma, first, user);
        }
        expect((await past(first)).status).toBe(201);
        expect((await invite(first)).status).toBe(409);
        const created = await create(first);
        expect(created.status).toBe(201);
        const session = (await created.json()) as { id: string };
        const member = await api.prisma.membership.findFirstOrThrow({
            where: { clubId: first, userId: users[2] },
        });
        await api.prisma.sessionParticipant.create({
            data: {
                sessionId: session.id,
                clubId: first,
                membershipId: member.id,
                status: 'ACCEPTED',
            },
        });
        const extra = await addMember(api.prisma, first, peer);
        expect((await read(first)).access.reasons).toContain('MEMBER_LIMIT');
        expect((await past(first)).status).toBe(409);
        await api.expectStatus(200, `/sessions/${session.id}`, { userId: users[2] });
        await api.expectStatus(201, `/sessions/${session.id}/nominations`, {
            userId: users[2],
            method: 'POST',
            json: { movieId },
        });
        await api.expectStatus(204, `/clubs/${first}/members/${extra}/remove`, {
            userId: owner,
            method: 'POST',
            json: { confirmation: 'REMOVE' },
        });
        expect((await read(first)).access.newWorkAllowed).toBe(true);
        expect(await api.prisma.session.count({ where: { clubId: first } })).toBe(2);
        expect(
            await api.prisma.sessionParticipant.count({
                where: { sessionId: session.id, status: 'ACCEPTED' },
            }),
        ).toBe(1);
    });
    it('should allow choice before expiry, restore paid access, and never reactivate archived Clubs', async () => {
        const first = await club();
        const second = await club();
        const archived = await club();
        await api.prisma.club.update({ where: { id: archived }, data: { lifecycle: 'ARCHIVED' } });
        await pay();
        await select(first);
        expect((await read(second)).access.newWorkAllowed).toBe(true);
        await api.prisma.subscription.update({
            where: { userId: owner },
            data: { paidThrough: new Date(0) },
        });
        expect((await read(first)).access.newWorkAllowed).toBe(true);
        expect((await read(second)).access.newWorkAllowed).toBe(false);
        await pay();
        expect((await read(second)).access.newWorkAllowed).toBe(true);
        expect((await read(archived)).club.lifecycle).toBe('ARCHIVED');
    });
    it('should serialize concurrent selections with new Sessions and imports', async () => {
        const first = await club();
        const second = await club();
        await select(first);
        const responses = await Promise.all([
            select(second),
            create(first),
            past(second),
            select(first),
        ]);
        expect(responses[0].status).toBe(204);
        expect(responses[3].status).toBe(204);
        expect([201, 409]).toContain(responses[1].status);
        expect([201, 409]).toContain(responses[2].status);
        const settings = await Promise.all([read(first), read(second)]);
        expect(settings.filter((row) => row.access.newWorkAllowed)).toHaveLength(1);
    });

    it('should enforce sixteen Pro members while keeping over-limit history visible', async () => {
        const id = await club();
        await pay();
        for (let index = 0; index < 15; index++) {
            const user = await createUser(api.prisma);
            users.push(user);
            await addMember(api.prisma, id, user);
        }
        expect((await past(id)).status).toBe(201);
        expect((await invite(id)).status).toBe(409);
        await addMember(api.prisma, id, peer);
        expect((await read(id)).access.reasons).toContain('MEMBER_LIMIT');
        expect((await past(id)).status).toBe(409);
        expect(await api.prisma.session.count({ where: { clubId: id } })).toBe(1);
    });
});
