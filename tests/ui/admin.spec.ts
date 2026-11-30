import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { formatViolations } from './axe';
import { signInMock } from './mock-session';
import { settle } from './settle';
import { canonicalViewports, screenshotViewports } from './viewports';

for (const viewport of canonicalViewports) {
    test(
        `Admin overview is accessible and bounded at ${viewport.width}`,
        { tag: '@smoke' },
        async ({ context, page }) => {
            await signInMock(context, `valid-app-admin-${viewport.name}`);
            await page.setViewportSize(viewport);
            await page.goto('/admin');
            await expect(
                page.getByRole('heading', { name: 'Admin Panel', exact: true }),
            ).toBeVisible();
            await expect(page.getByText('2,846', { exact: true })).toBeVisible();
            await settle(page);
            const results = await new AxeBuilder({ page }).analyze();
            expect(results.violations, formatViolations(results.violations)).toEqual([]);
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(viewport.width);
            const scroll = page.getByRole('region', { name: 'Operational health scroll region' });
            await expect(scroll).toBeVisible();
            await page.getByRole('button', { name: 'Refresh overview' }).focus();
            await expect(page.getByRole('button', { name: 'Refresh overview' })).toBeFocused();
            await page.keyboard.press('Enter');
            await expect(page.getByRole('button', { name: 'Refresh overview' })).toBeEnabled();
        },
    );
}

for (const viewport of screenshotViewports) {
    test(
        `Admin overview matches ${viewport.name}`,
        { tag: '@visual' },
        async ({ context, page }) => {
            await signInMock(context, `valid-app-admin-visual-${viewport.name}`);
            await page.setViewportSize(viewport);
            await page.goto('/admin');
            await expect(page.getByText('2,846', { exact: true })).toBeVisible();
            await settle(page);
            await expect(page).toHaveScreenshot(`admin-overview-${viewport.name}.png`, {
                fullPage: true,
            });
        },
    );
}

test(
    'Admin mobile menu focuses its first entry and returns focus',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await signInMock(context, 'valid-app-admin-mobile-menu');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/admin');
        await page.getByRole('button', { name: 'Admin', exact: true }).click();
        const navigation = page.getByRole('navigation', { name: 'Admin sections' });
        await expect(navigation.getByRole('link', { name: 'Overview' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('button', { name: 'Admin', exact: true })).toBeFocused();
    },
);

test(
    'Admin rejects normal users and anonymous entry without exposing the shell',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await page.goto('/admin');
        await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin/u);
        await signInMock(context, 'valid-normal-user');
        await page.goto('/admin');
        await expect(
            page.getByRole('heading', { name: 'App Admin access required' }),
        ).toBeVisible();
        await expect(page.getByText('Application control', { exact: true })).toHaveCount(0);
        await page.getByRole('button', { name: 'Account menu' }).click();
        await expect(page.getByRole('link', { name: 'Admin Panel', exact: true })).toHaveCount(0);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0);
    },
);

test('Admin shows empty, delayed, offline and service error states', async ({ context, page }) => {
    await signInMock(context, 'valid-app-admin-empty');
    await page.goto('/admin');
    await expect(page.getByText('0 · 0.0%')).toHaveCount(2);
    await expect(page.getByText('None recorded', { exact: false })).toBeVisible();
    await signInMock(context, 'valid-app-admin-delayed');
    await page.goto('/admin');
    await expect(
        page.getByText('Billing updates are pending or delayed.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Unavailable', exact: true })).toBeVisible();
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Refresh overview' }).click();
    await expect(
        page.getByRole('status').filter({ hasText: 'You appear to be offline' }),
    ).toBeVisible();
    await context.setOffline(false);
    await signInMock(context, 'valid-app-admin-unavailable');
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Admin overview unavailable' })).toBeVisible();
    await expect(page.getByText('Application control', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Try again', exact: true })).toHaveAttribute(
        'href',
        '/admin',
    );
});

test('App Admin navigation is available from the product account menu', async ({
    context,
    page,
}) => {
    await signInMock(context, 'valid-app-admin-menu');
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('link', { name: 'Admin Panel', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Admin Panel', exact: true })).toBeVisible();
});

test('Admin waits for authorization before showing its shell while loading', async ({
    context,
    page,
}) => {
    await signInMock(context, 'valid-app-admin-loading');
    await page.goto('/admin', { waitUntil: 'commit' });
    await expect(
        page.getByRole('status', { name: '', exact: true }).filter({ hasText: 'Loading…' }),
    ).toBeVisible();
    await expect(page.getByText('Application control', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Admin Panel', exact: true })).toBeVisible();
});

test('Admin keeps long account names within the desktop identity column', async ({
    context,
    page,
}) => {
    await signInMock(context, 'valid-app-admin-long-name');
    await page.setViewportSize({ width: 1440, height: 900 });
    const name = '映'.repeat(80);
    const response = await context.request.put('/api/account/profile', {
        data: { displayName: name, locale: 'en' },
    });
    expect(response.status()).toBe(200);
    await page.goto('/admin');
    await settle(page);
    const heading = page.getByRole('heading', { name: 'Admin Panel', exact: true });
    const identity = page.locator('main > header').getByText(name, { exact: true });
    for (const element of [heading, identity]) {
        const dimensions = await element.evaluate((node) => ({
            content: node.scrollWidth,
            available: node.clientWidth,
        }));
        expect(dimensions.content).toBeLessThanOrEqual(dimensions.available);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        1440,
    );
});
