import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import {
    connectJourneyBackend,
    type IJourneyBackend,
} from '../../apps/backend/src/testing/journeys.ts';
import { openVisitor } from './visitors';

let backend: IJourneyBackend;
const userIds: string[] = [];

test.beforeAll(async () => {
    backend = await connectJourneyBackend();
});

test.afterAll(async () => {
    await backend.prisma.adminAuditEvent.deleteMany({ where: { actorId: { in: userIds } } });
    await backend.removeUsers(userIds);
    await backend.close();
});

test('an App Admin transfers a Club and deletes only a Club without history through the real API', async ({
    browser,
}) => {
    const actorId = await backend.createUser('Operator Avery');
    const ownerId = await backend.createUser('Previous Owner');
    const memberId = await backend.createUser('New Owner');
    userIds.push(actorId, ownerId, memberId);
    await backend.prisma.user.update({ where: { id: actorId }, data: { appRole: 'APP_ADMIN' } });
    const clubId = randomUUID();
    const emptyId = randomUUID();
    const clubName = `History ${clubId.slice(0, 8)}`;
    const emptyName = `Empty ${emptyId.slice(0, 8)}`;
    await backend.prisma.club.create({ data: { id: clubId, name: clubName } });
    await backend.prisma.club.create({ data: { id: emptyId, name: emptyName } });
    await backend.addMember(clubId, ownerId, 'ADMIN');
    await backend.addMember(clubId, memberId, 'MEMBER');
    await backend.addMember(emptyId, ownerId, 'ADMIN');
    const session = await backend.createSession(clubId, {
        type: 'FULL_CYCLE',
        phase: 'NOMINATION',
    });
    const actor = await openVisitor(browser, backend, actorId);
    const owner = await openVisitor(browser, backend, ownerId);
    try {
        const denied = await owner.newPage();
        await denied.goto('/admin?tab=clubs');
        await expect(
            denied.getByRole('heading', { name: 'App Admin access required' }),
        ).toBeVisible();
        const page = await actor.newPage();
        await page.goto(`/admin?tab=clubs&q=${encodeURIComponent(clubName)}`);
        await page.getByRole('button', { name: `Transfer ${clubName}`, exact: true }).click();
        const transfer = page.getByRole('dialog');
        await transfer.getByLabel(`Type ${clubName} to confirm`).fill('Wrong name');
        await expect(transfer.getByRole('button', { name: 'Transfer ownership' })).toBeDisabled();
        await transfer.getByLabel(`Type ${clubName} to confirm`).fill(clubName);
        await transfer.getByRole('combobox', { name: 'New owner' }).click();
        await page.getByRole('option', { name: 'New Owner' }).click();
        await transfer.getByRole('button', { name: 'Transfer ownership' }).click();
        await expect(
            page.getByRole('status').filter({ hasText: 'Ownership transfer recorded.' }),
        ).toBeVisible();
        await expect(page.getByRole('cell', { name: 'New Owner', exact: true })).toBeVisible();
        const activeAdmins = await backend.prisma.membership.findMany({
            where: { clubId, role: 'ADMIN', status: 'ACTIVE' },
            select: { userId: true },
        });
        expect(activeAdmins).toEqual([{ userId: memberId }]);
        expect(
            await backend.prisma.membership.findFirst({ where: { clubId, userId: ownerId } }),
        ).toMatchObject({ role: 'MEMBER' });
        expect(await backend.prisma.session.findUnique({ where: { id: session.id } })).toEqual(
            session,
        );
        await page.getByRole('button', { name: `Delete ${clubName}`, exact: true }).click();
        const deletion = page.getByRole('dialog');
        await deletion.getByLabel(`Type ${clubName} to confirm`).fill(clubName);
        await deletion.getByRole('button', { name: 'Delete Club', exact: true }).click();
        await expect(deletion.getByRole('alert')).toContainText('Session history');
        await page.keyboard.press('Escape');
        await page.getByRole('searchbox', { name: 'Search Club or owner' }).fill(emptyName);
        await page.getByRole('button', { name: `Delete ${emptyName}`, exact: true }).click();
        await page.getByRole('dialog').getByLabel(`Type ${emptyName} to confirm`).fill(emptyName);
        await page
            .getByRole('dialog')
            .getByRole('button', { name: 'Delete Club', exact: true })
            .click();
        await expect(
            page.getByRole('status').filter({ hasText: 'Club deletion recorded.' }),
        ).toBeVisible();
        expect(
            (await backend.prisma.club.findUniqueOrThrow({ where: { id: emptyId } })).deletedAt,
        ).toBeInstanceOf(Date);
        const remainingMembers = await backend.prisma.membership.findMany({
            where: { clubId: emptyId, status: 'ACTIVE' },
            select: { id: true },
        });
        expect(remainingMembers).toEqual([]);
        expect((await actor.request.get(`/api/clubs/${clubId}`)).status()).toBe(404);
        expect((await owner.request.get(`/api/clubs/${emptyId}`)).status()).toBe(404);
        const events = await backend.prisma.adminAuditEvent.findMany({
            where: { actorId },
            orderBy: { createdAt: 'asc' },
        });
        expect(events.map((event) => ({ targetId: event.targetId, action: event.action }))).toEqual(
            [
                { targetId: clubId, action: 'CLUB_TRANSFERRED' },
                { targetId: emptyId, action: 'CLUB_DELETED' },
            ],
        );
    } finally {
        await actor.close();
        await owner.close();
    }
});
