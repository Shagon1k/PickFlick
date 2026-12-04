import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { formatViolations } from './axe';
import { signInMock } from './mock-session';
import { settle } from './settle';
import { canonicalViewports, screenshotViewports } from './viewports';

for (const viewport of canonicalViewports) {
    test(
        `Admin settings are accessible and bounded at ${viewport.width}`,
        { tag: '@smoke' },
        async ({ context, page }) => {
            await signInMock(context, `valid-app-admin-settings-${viewport.name}`);
            await page.setViewportSize(viewport);
            await page.goto('/admin?tab=application');
            await expect(
                page.getByRole('heading', { name: 'Access & registration' }),
            ).toBeVisible();
            await expect(
                page.getByRole('button', { name: 'Save changes', exact: true }),
            ).toBeDisabled();
            await expect(page.getByLabel('Default Free Club member limit')).toHaveValue('8');
            await settle(page);
            const results = await new AxeBuilder({ page }).analyze();
            expect(results.violations, formatViolations(results.violations)).toEqual([]);
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(viewport.width);
        },
    );
}

for (const viewport of screenshotViewports) {
    test(
        `Admin settings populated at ${viewport.width}`,
        { tag: '@visual' },
        async ({ context, page }) => {
            await signInMock(context, `valid-app-admin-settings-visual-${viewport.name}`);
            await page.setViewportSize(viewport);
            await page.goto('/admin?tab=application');
            await expect(
                page.getByRole('heading', { name: 'Operational indicators' }),
            ).toBeVisible();
            await settle(page);
            await expect(page).toHaveScreenshot(`admin-settings-${viewport.name}.png`, {
                fullPage: true,
            });
            await page.getByLabel('Default Free Club member limit').fill('10');
            await page.getByRole('button', { name: 'Save changes', exact: true }).click();
            await expect(page.getByRole('dialog')).toBeVisible();
            await settle(page);
            await expect(page).toHaveScreenshot(`admin-settings-confirmation-${viewport.name}.png`);
        },
    );

    test(
        `Admin settings confirm, preserve retry and return focus at ${viewport.width}`,
        { tag: '@smoke' },
        async ({ context, page }) => {
            await signInMock(
                context,
                `valid-app-admin-settings-lost-${viewport.name}-${crypto.randomUUID()}`,
            );
            await page.setViewportSize(viewport);
            await page.goto('/admin?tab=application');
            const limit = page.getByLabel('Default Free Club member limit');
            await expect(limit).toBeEnabled();
            await limit.fill('10');
            const save = page.getByRole('button', { name: 'Save changes', exact: true });
            await save.click();
            const dialog = page.getByRole('dialog', { name: 'Save application settings?' });
            await expect(
                dialog.getByRole('button', { name: 'Confirm settings', exact: true }),
            ).toBeDisabled();
            await dialog.getByLabel('Type SAVE SETTINGS to confirm').fill('SAVE SETTINGS');
            await page.keyboard.press('Escape');
            await expect(save).toBeFocused();
            await save.click();
            await dialog.getByLabel('Type SAVE SETTINGS to confirm').fill('SAVE SETTINGS');
            await dialog.getByRole('button', { name: 'Confirm settings', exact: true }).click();
            await expect(dialog.getByRole('alert')).toContainText('outcome could not be confirmed');
            await expect(limit).toHaveValue('10');
            await dialog.getByRole('button', { name: 'Confirm settings', exact: true }).click();
            await expect(dialog).toBeHidden();
            await expect(
                page.getByRole('heading', { name: 'Access & registration' }),
            ).toBeFocused();
            await expect(save).toBeDisabled();
            await expect(
                page.getByRole('status').filter({ hasText: 'Application settings saved.' }),
            ).toBeVisible();
            await page.reload();
            await expect(limit).toHaveValue('10');
        },
    );
}

test(
    'Admin settings handle stale, offline and denied reads without losing values',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await signInMock(context, 'valid-app-admin-settings-stale');
        await page.goto('/admin?tab=application');
        const limit = page.getByLabel('Default Free Club member limit');
        await expect(limit).toBeEnabled();
        await limit.fill('12');
        await context.setOffline(true);
        await page.getByRole('button', { name: 'Save changes', exact: true }).click();
        await expect(page.getByRole('status').filter({ hasText: /offline/u })).toBeVisible();
        await context.setOffline(false);
        await page.getByRole('button', { name: 'Save changes', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Type SAVE SETTINGS to confirm').fill('SAVE SETTINGS');
        await dialog.getByRole('button', { name: 'Confirm settings', exact: true }).click();
        await expect(dialog.getByRole('alert')).toContainText('Another Admin saved');
        await expect(limit).toHaveValue('12');
        await signInMock(context, 'valid-normal-user');
        await page.goto('/admin?tab=application');
        await expect(
            page.getByRole('heading', { name: 'App Admin access required' }),
        ).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Operational indicators' })).toHaveCount(0);
        await context.clearCookies();
        await page.goto('/admin?tab=application');
        await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin%3Ftab%3Dapplication/u);
    },
);
