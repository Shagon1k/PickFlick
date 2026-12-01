import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { formatViolations } from './axe';
import { signInMock } from './mock-session';
import { holdRoute, settle } from './settle';
import { canonicalViewports, screenshotViewports } from './viewports';

for (const viewport of canonicalViewports) {
    test(
        `Admin Users search, status and confirmation work at ${viewport.width}`,
        { tag: '@smoke' },
        async ({ context, page }) => {
            await signInMock(context, `valid-app-admin-users-${viewport.name}-${randomUUID()}`);
            await page.setViewportSize(viewport);
            await page.goto('/admin?tab=users');
            await expect(page.getByRole('table', { name: 'Users', exact: true })).toBeVisible();
            await settle(page);
            const results = await new AxeBuilder({ page }).analyze();
            expect(results.violations, formatViolations(results.violations)).toEqual([]);
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(viewport.width);
            await page.getByRole('searchbox', { name: 'Search name or email' }).fill('Maya');
            await expect(page.getByText('1 user', { exact: true })).toBeVisible();
            const trigger = page.getByRole('button', { name: 'Suspend Maya Chen', exact: true });
            await trigger.focus();
            await page.keyboard.press('Enter');
            const dialog = page.getByRole('dialog', { name: 'Suspend Maya Chen?' });
            await expect(dialog).toBeVisible();
            await expect(dialog.getByLabel('Type Maya Chen to confirm')).toBeFocused();
            await expect(
                dialog.getByRole('button', { name: 'Suspend user', exact: true }),
            ).toBeDisabled();
            await dialog.getByLabel('Type Maya Chen to confirm').fill('Maya');
            await expect(
                dialog.getByRole('button', { name: 'Suspend user', exact: true }),
            ).toBeDisabled();
            await page.keyboard.press('Escape');
            await expect(trigger).toBeFocused();
            await trigger.click();
            await dialog.getByLabel('Type Maya Chen to confirm').fill('Maya Chen');
            await settle(page);
            const dialogAxe = await new AxeBuilder({ page }).analyze();
            expect(dialogAxe.violations, formatViolations(dialogAxe.violations)).toEqual([]);
            await dialog.getByLabel('Type Maya Chen to confirm').press('Enter');
            await expect(
                page.getByRole('status').filter({ hasText: '2 authentication sessions revoked' }),
            ).toBeVisible();
            await expect(page.getByRole('button', { name: 'Reinstate Maya Chen' })).toBeVisible();
            await page.getByRole('button', { name: 'Reinstate Maya Chen' }).click();
            const restore = page.getByRole('dialog', { name: 'Reinstate Maya Chen?' });
            await restore.getByLabel('Type Maya Chen to confirm').fill('Maya Chen');
            await restore.getByRole('button', { name: 'Reinstate user', exact: true }).click();
            await expect(
                page.getByRole('status').filter({ hasText: 'Reinstatement recorded.' }),
            ).toBeVisible();
            await expect(trigger).toBeEnabled();
            await expect(trigger).toBeFocused();
            await page.getByRole('searchbox').fill('');
            await expect(page.getByText('6 users', { exact: true })).toBeVisible();
            await page.getByRole('combobox', { name: 'Filter user status' }).click();
            await page.getByRole('option', { name: 'Suspended', exact: true }).click();
            await expect(page.getByText('1 user', { exact: true })).toBeVisible();
            await page.getByRole('button', { name: 'Reinstate Liam Patel' }).click();
            const filteredDialog = page.getByRole('dialog', { name: 'Reinstate Liam Patel?' });
            await filteredDialog.getByLabel('Type Liam Patel to confirm').fill('Liam Patel');
            await filteredDialog
                .getByRole('button', { name: 'Reinstate user', exact: true })
                .click();
            await expect(page.getByText('No users match these filters.')).toBeVisible();
            const receipt = page.getByRole('status').filter({ hasText: 'Reinstatement recorded.' });
            await expect(receipt).toBeVisible();
            await expect(receipt).toHaveCSS('clip', 'auto');
            await expect(receipt).toHaveAttribute('aria-live', 'polite');
            await expect(page.getByRole('searchbox')).toBeFocused();
            await page.getByRole('searchbox').fill('nothing-matches');
            await expect(page.getByText('No users match these filters.')).toBeVisible();
        },
    );
}

for (const viewport of screenshotViewports) {
    for (const { status, role, name } of [
        { status: 'ALL', role: 'button', name: 'Suspend Liam Patel' },
        { status: 'SUSPENDED', role: 'searchbox', name: 'Search name or email' },
    ] as const) {
        test(
            `Admin Users returns focus after a delayed ${status} refresh at ${viewport.width}`,
            { tag: '@smoke' },
            async ({ context, page }) => {
                await signInMock(context, `valid-app-admin-users-focus-${randomUUID()}`);
                await page.setViewportSize(viewport);
                await page.goto(`/admin?tab=users&status=${status}`);
                const trigger = page.getByRole('button', { name: 'Reinstate Liam Patel' });
                await trigger.focus();
                await page.keyboard.press('Enter');
                const dialog = page.getByRole('dialog', { name: 'Reinstate Liam Patel?' });
                await dialog.getByLabel('Type Liam Patel to confirm').fill('Liam Patel');
                const release = await holdRoute(
                    page,
                    '**/admin?**',
                    (request) => request.method() === 'GET' && request.headers().rsc === '1',
                );
                try {
                    await dialog
                        .getByRole('button', { name: 'Reinstate user', exact: true })
                        .click();
                    await expect(dialog).toHaveCount(0);
                    await expect(page.getByText('Loading users…', { exact: true })).toBeVisible();
                } finally {
                    release();
                }
                await expect(page.getByText('Loading users…', { exact: true })).toHaveCount(0);
                await expect(trigger).toHaveCount(0);
                const destination = page.getByRole(role, { name });
                await expect(destination).toBeEnabled();
                await expect(destination).toBeFocused();
            },
        );
    }

    test(`Admin Users matches ${viewport.name}`, { tag: '@visual' }, async ({ context, page }) => {
        await signInMock(context, `valid-app-admin-users-visual-${viewport.name}`);
        await page.setViewportSize(viewport);
        await page.goto('/admin?tab=users');
        await expect(page.getByText('6 users', { exact: true })).toBeVisible();
        await settle(page);
        await expect(page).toHaveScreenshot(`admin-users-${viewport.name}.png`, { fullPage: true });
        await page.getByRole('button', { name: 'Suspend Maya Chen', exact: true }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expect(page).toHaveScreenshot(`admin-user-confirmation-${viewport.name}.png`);
    });
}

test(
    'Admin Users retries a committed action after a lost response with the same request ID',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await signInMock(context, `valid-app-admin-users-lost-response-${randomUUID()}`);
        await page.goto('/admin?tab=users');
        await page.getByRole('button', { name: 'Suspend Maya Chen', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Type Maya Chen to confirm').fill('Maya Chen');
        await dialog.getByRole('button', { name: 'Suspend user', exact: true }).click();
        await expect(dialog.getByRole('alert')).toContainText('Retry this confirmation safely');
        await dialog.getByRole('button', { name: 'Suspend user', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Reinstate Maya Chen' })).toBeVisible();
        await expect(
            page.getByRole('status').filter({ hasText: '2 authentication sessions revoked' }),
        ).toBeVisible();
    },
);

test('Admin Users handles offline confirmation, action denial and list errors', async ({
    context,
    page,
}) => {
    await signInMock(context, `valid-app-admin-users-action-denied-${randomUUID()}`);
    await page.goto('/admin?tab=users');
    await page.getByRole('button', { name: 'Suspend Maya Chen', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Type Maya Chen to confirm').fill('Maya Chen');
    await context.setOffline(true);
    await dialog.getByRole('button', { name: 'Suspend user', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('You appear to be offline');
    await context.setOffline(false);
    await dialog.getByRole('button', { name: 'Suspend user', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText(
        'App Admin access is no longer available',
    );
    await signInMock(context, 'valid-app-admin-users-unavailable');
    await page.goto('/admin?tab=users');
    await expect(page.getByRole('heading', { name: 'Admin Users unavailable' })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await signInMock(context, 'valid-normal-users-denied');
    await page.goto('/admin?tab=users');
    await expect(page.getByRole('heading', { name: 'App Admin access required' })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
});
