import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { formatViolations } from './axe';
import { signInMock } from './mock-session';
import { settle } from './settle';
import { canonicalViewports, screenshotViewports } from './viewports';

for (const viewport of canonicalViewports) {
    test(
        `Admin Clubs search, transfer and delete work at ${viewport.width}`,
        { tag: '@smoke' },
        async ({ context, page }) => {
            await signInMock(context, `valid-app-admin-clubs-${randomUUID()}`);
            await page.setViewportSize(viewport);
            await page.goto('/admin?tab=clubs');
            await expect(page.getByRole('table', { name: 'Clubs', exact: true })).toBeVisible();
            await settle(page);
            const axe = await new AxeBuilder({ page }).analyze();
            expect(axe.violations, formatViolations(axe.violations)).toEqual([]);
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(viewport.width);
            const search = page.getByRole('searchbox', { name: 'Search Club or owner' });
            await search.fill('Friday Night');
            await expect(page.getByText('1 Club', { exact: true })).toBeVisible();
            const trigger = page.getByRole('button', {
                name: 'Transfer Friday Night Film Club',
                exact: true,
            });
            await trigger.focus();
            await page.keyboard.press('Enter');
            const dialog = page.getByRole('dialog', { name: 'Transfer Friday Night Film Club?' });
            const confirmation = dialog.getByLabel('Type Friday Night Film Club to confirm');
            await expect(confirmation).toBeFocused();
            await expect(dialog.getByRole('button', { name: 'Transfer ownership' })).toBeDisabled();
            await confirmation.fill('Friday Night Film Club');
            await expect(dialog.getByRole('button', { name: 'Transfer ownership' })).toBeDisabled();
            await dialog.getByRole('combobox', { name: 'New owner' }).click();
            await page.getByRole('option', { name: 'Maya Chen' }).click();
            await expect(page.getByRole('listbox')).toHaveCount(0);
            await settle(page);
            const dialogAxe = await new AxeBuilder({ page }).analyze();
            expect(dialogAxe.violations, formatViolations(dialogAxe.violations)).toEqual([]);
            await page.keyboard.press('Escape');
            await expect(trigger).toBeFocused();
            await trigger.click();
            await dialog
                .getByLabel('Type Friday Night Film Club to confirm')
                .fill('Friday Night Film Club');
            await dialog.getByRole('combobox', { name: 'New owner' }).click();
            await page.getByRole('option', { name: 'Daniel Kim' }).click();
            await dialog.getByRole('button', { name: 'Transfer ownership' }).click();
            await expect(
                page.getByRole('status').filter({ hasText: 'Ownership transfer recorded.' }),
            ).toBeVisible();
            await expect(page.getByRole('cell', { name: 'Daniel Kim', exact: true })).toBeVisible();
            await expect(trigger).toBeFocused();
            await page
                .getByRole('button', { name: 'Delete Friday Night Film Club', exact: true })
                .click();
            const deletion = page.getByRole('dialog');
            await deletion
                .getByLabel('Type Friday Night Film Club to confirm')
                .fill('Friday Night Film Club');
            await deletion.getByRole('button', { name: 'Delete Club', exact: true }).click();
            await expect(deletion.getByRole('alert')).toContainText('Session history');
            await page.keyboard.press('Escape');
            await search.fill('Documentary');
            await page
                .getByRole('button', { name: 'Delete Documentary Circle', exact: true })
                .click();
            await page
                .getByRole('dialog')
                .getByLabel('Type Documentary Circle to confirm')
                .fill('Documentary Circle');
            await page
                .getByRole('dialog')
                .getByRole('button', { name: 'Delete Club', exact: true })
                .click();
            await expect(page.getByText('No Clubs match these filters.')).toBeVisible();
            await expect(
                page.getByRole('status').filter({ hasText: 'Club deletion recorded.' }),
            ).toBeVisible();
            await expect(search).toBeFocused();
            await search.fill('');
            await expect(page.getByText('4 Clubs', { exact: true })).toBeVisible();
            await page.getByRole('combobox', { name: 'Filter plan' }).click();
            await page.getByRole('option', { name: 'Free', exact: true }).click();
            await expect(page.getByText('2 Clubs', { exact: true })).toBeVisible();
        },
    );
}

for (const viewport of screenshotViewports) {
    test(`Admin Clubs matches ${viewport.name}`, { tag: '@visual' }, async ({ context, page }) => {
        await signInMock(context, `valid-app-admin-clubs-visual-${viewport.name}`);
        await page.setViewportSize(viewport);
        await page.goto('/admin?tab=clubs');
        await expect(page.getByText('5 Clubs', { exact: true })).toBeVisible();
        await settle(page);
        await expect(page).toHaveScreenshot(`admin-clubs-${viewport.name}.png`, { fullPage: true });
        await page
            .getByRole('button', { name: 'Transfer Friday Night Film Club', exact: true })
            .click();
        await expect(page.getByRole('combobox', { name: 'New owner' })).toBeEnabled();
        await settle(page);
        await expect(page).toHaveScreenshot(`admin-club-transfer-${viewport.name}.png`);
        await page.keyboard.press('Escape');
        await page
            .getByRole('button', { name: 'Delete Friday Night Film Club', exact: true })
            .click();
        await settle(page);
        await expect(page).toHaveScreenshot(`admin-club-delete-${viewport.name}.png`);
    });
}

test(
    'Admin Clubs safely retries a lost response and preserves offline confirmation',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await signInMock(context, `valid-app-admin-clubs-lost-response-${randomUUID()}`);
        await page.goto('/admin?tab=clubs');
        await page.getByRole('button', { name: 'Delete Documentary Circle', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Type Documentary Circle to confirm').fill('Documentary Circle');
        await context.setOffline(true);
        await dialog.getByRole('button', { name: 'Delete Club', exact: true }).click();
        await expect(dialog.getByRole('alert')).toContainText('You appear to be offline');
        await context.setOffline(false);
        await dialog.getByRole('button', { name: 'Delete Club', exact: true }).click();
        await expect(dialog.getByRole('alert')).toContainText('Retry this confirmation safely');
        await dialog.getByRole('button', { name: 'Delete Club', exact: true }).click();
        await expect(page.getByText('4 Clubs', { exact: true })).toBeVisible();
        await expect(
            page.getByRole('status').filter({ hasText: 'Club deletion recorded.' }),
        ).toBeVisible();
    },
);

test('Admin Clubs handles empty, unavailable, denied and ineligible-target states', async ({
    context,
    page,
}) => {
    await signInMock(context, 'valid-app-admin-clubs-no-targets');
    await page.goto('/admin?tab=clubs');
    await page.getByRole('button', { name: 'Transfer Documentary Circle', exact: true }).click();
    await expect(
        page.getByRole('dialog').getByText('No eligible active members.', { exact: false }),
    ).toBeVisible();
    await expect(
        page.getByRole('button', { name: 'Transfer ownership', exact: true }),
    ).toBeDisabled();
    await signInMock(context, 'valid-app-admin-clubs-empty');
    await page.goto('/admin?tab=clubs');
    await expect(page.getByText('No Clubs match these filters.')).toBeVisible();
    await signInMock(context, 'valid-app-admin-clubs-unavailable');
    await page.goto('/admin?tab=clubs');
    await expect(page.getByRole('heading', { name: 'Admin Clubs unavailable' })).toBeVisible();
    await signInMock(context, 'valid-normal-clubs');
    await page.goto('/admin?tab=clubs');
    await expect(page.getByRole('heading', { name: 'App Admin access required' })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
});
