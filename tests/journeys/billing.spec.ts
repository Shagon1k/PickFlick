import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { connectJourneyBackend } from '../../apps/backend/src/testing/journeys.ts';
import { openVisitor } from './visitors';

test('A user without Clubs buys and manages their own subscription through the real API and billing stub', async ({
    browser,
}) => {
    const backend = await connectJourneyBackend();
    const userId = await backend.createUser('Billing viewer');
    const peerId = await backend.createUser('Billing peer');
    const context = await openVisitor(browser, backend, userId);
    const peer = await openVisitor(browser, backend, peerId);
    try {
        const page = await context.newPage();
        await page.goto('/settings?tab=subscription&checkout=returned&plan=PRO');
        await expect(page.getByRole('heading', { name: 'Free Active' })).toBeVisible();
        await expect(page.getByText(/Payment confirmation pending/)).toBeVisible();
        await page.goto('/pricing');
        await page.getByRole('button', { name: 'Upgrade to Pro', exact: true }).click();
        await expect(page).toHaveURL(/tab=subscription&checkout=returned/);
        await expect(page.getByRole('heading', { name: 'Pro Active' })).toBeVisible();
        await expect(page.getByText(/You do not administer any active Clubs/)).toBeVisible();
        const subscription = await backend.prisma.subscription.findUniqueOrThrow({
            where: { userId },
        });
        expect(subscription.plan).toBe('PRO');
        expect(subscription.paidThrough).not.toBeNull();
        await page.getByRole('button', { name: 'Cancel at period end', exact: true }).click();
        const cancel = page.getByRole('dialog', { name: 'Cancel at period end' });
        await cancel.getByRole('textbox', { name: 'Type CONFIRM to confirm' }).fill('CONFIRM');
        await cancel.getByRole('button', { name: 'Cancel at period end', exact: true }).click();
        await expect(cancel).toHaveCount(0);
        expect(
            (await backend.prisma.subscription.findUniqueOrThrow({ where: { userId } }))
                .cancelAtPeriodEnd,
        ).toBe(true);
        await page.getByRole('button', { name: 'Resume subscription', exact: true }).click();
        const resume = page.getByRole('dialog', { name: 'Resume subscription' });
        await resume.getByRole('textbox', { name: 'Type CONFIRM to confirm' }).fill('CONFIRM');
        await resume.getByRole('button', { name: 'Resume subscription', exact: true }).click();
        await expect(resume).toHaveCount(0);
        expect(
            (await backend.prisma.subscription.findUniqueOrThrow({ where: { userId } }))
                .cancelAtPeriodEnd,
        ).toBe(false);
        await page.getByRole('button', { name: 'Open billing portal' }).click();
        await expect(page).toHaveURL(/tab=subscription/);
        await expect(page.getByRole('heading', { name: 'Pro Active' })).toBeVisible();
        const peerPage = await peer.newPage();
        await peerPage.goto('/settings?tab=subscription&checkout=returned');
        await expect(peerPage.getByRole('heading', { name: 'Free Active' })).toBeVisible();
        await expect(peerPage.getByRole('button', { name: 'Open billing portal' })).toBeDisabled();
        const peerSubscription = await backend.prisma.subscription.findUnique({
            where: { userId: peerId },
        });
        expect(peerSubscription).toBeNull();
    } finally {
        await context.close();
        await peer.close();
        await backend.removeUsers([userId, peerId]);
        await backend.close();
    }
});

test('A Free Admin chooses and changes the active Club without losing existing history or participation', async ({
    browser,
}) => {
    const backend = await connectJourneyBackend();
    const owner = await backend.createUser('Recovery organizer');
    const context = await openVisitor(browser, backend, owner);
    const first = randomUUID();
    const second = randomUUID();
    try {
        for (const [id, name] of [
            [first, 'Friday recovery'],
            [second, 'Sunday recovery'],
        ] as const) {
            await backend.prisma.club.create({ data: { id, name } });
            await backend.addMember(id, owner, 'ADMIN');
        }
        const history = await backend.createSession(first, { type: 'PAST', phase: 'COMPLETED' });
        const session = await backend.createSession(first, {
            type: 'FULL_CYCLE',
            phase: 'NOMINATION',
        });
        const membership = await backend.prisma.membership.findFirstOrThrow({
            where: { clubId: first, userId: owner },
        });
        await backend.prisma.sessionParticipant.create({
            data: {
                sessionId: session.id,
                clubId: first,
                membershipId: membership.id,
                status: 'ACCEPTED',
            },
        });
        const page = await context.newPage();
        await page.goto(`/clubs/${first}`);
        await expect(page.getByRole('region', { name: 'Club status' })).toContainText(
            'restricted on Free',
        );
        await page
            .getByRole('region', { name: 'Club status' })
            .getByRole('link', { name: 'Settings → Subscription' })
            .click();
        const choice = page.getByRole('region', { name: 'Your Club on Free' });
        await choice.getByRole('combobox', { name: 'Club to use on Free' }).click();
        await page.getByRole('option', { name: 'Friday recovery' }).click();
        await choice.getByRole('button', { name: 'Save Club choice' }).click();
        await expect(choice.getByRole('status')).toHaveText('Saved Club: Friday recovery.');
        await page.goto(`/clubs/${first}`);
        await expect(page.getByRole('region', { name: 'Club status' })).toHaveCount(0);
        await page.goto('/settings?tab=subscription');
        await choice.getByRole('combobox', { name: 'Club to use on Free' }).click();
        await page.getByRole('option', { name: 'Sunday recovery' }).click();
        await choice.getByRole('button', { name: 'Save Club choice' }).click();
        await expect(choice.getByRole('status')).toHaveText('Saved Club: Sunday recovery.');
        await page.goto(`/clubs/${first}`);
        await expect(page.getByRole('region', { name: 'Club status' })).toContainText(
            'restricted on Free',
        );
        await page.goto(`/sessions/${session.id}`);
        await expect(
            page.getByRole('heading', { level: 1, name: 'Movie Nomination', exact: true }),
        ).toBeVisible();
        expect(
            await backend.prisma.session.findUnique({ where: { id: history.id } }),
        ).not.toBeNull();
        const participant = await backend.prisma.sessionParticipant.findUniqueOrThrow({
            where: {
                sessionId_membershipId: { sessionId: session.id, membershipId: membership.id },
            },
        });
        expect(participant.status).toBe('ACCEPTED');
        expect(
            (await backend.prisma.user.findUniqueOrThrow({ where: { id: owner } })).freeClubId,
        ).toBe(second);
    } finally {
        await context.close();
        await backend.removeUsers([owner]);
        await backend.close();
    }
});
