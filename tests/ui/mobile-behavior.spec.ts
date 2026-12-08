import { expect, test } from '@playwright/test';

import { expectNoPageOverflow } from './layout';
import { signInMock } from './mock-session';
import { settle } from './settle';
import { canonicalViewports } from './viewports';

const CLUB = '/clubs/10000000-0000-4000-8000-000000000031';
const SURFACES = [
    ['/', 'valid-public'],
    ['/login', 'valid-public'],
    ['/contact', 'valid-public'],
    [CLUB, 'valid-hub-mobile'],
    [`${CLUB}/members`, 'valid-members-mobile'],
    [`${CLUB}/settings`, 'valid-settings-admin-mobile'],
    [`${CLUB}/ratings`, 'valid-library-mobile'],
    [`${CLUB}/sessions/new`, 'valid-session-workflow-mobile'],
    ['/sessions/30000000-0000-4000-8000-000000000042', 'valid-nomination-mobile'],
    ['/sessions/30000000-0000-4000-8000-000000000045', 'valid-selection-mobile'],
    ['/sessions/30000000-0000-4000-8000-000000000049', 'valid-watching-mobile'],
    ['/sessions/30000000-0000-4000-8000-000000000050', 'valid-rating-mobile'],
    ['/movies/10000000-0000-4000-8000-000000000037', 'valid-movie-mobile'],
    ['/library', 'valid-library-mobile'],
    ['/library?tab=watchlist', 'valid-library-mobile'],
    ['/settings', 'valid-account-mobile'],
    ['/settings?tab=subscription', 'valid-billing-pro-mobile'],
    ['/settings?tab=privacy', 'valid-archive-mobile'],
    ['/admin', 'valid-app-admin-mobile'],
] as const;

for (const viewport of canonicalViewports) {
    test(`critical surfaces keep bounded content and navigation at ${viewport.name}`, async ({
        page,
        context,
    }) => {
        test.setTimeout(180_000);
        await page.setViewportSize(viewport);
        for (const [route, token] of SURFACES) {
            await signInMock(context, token);
            await page.goto(route, { waitUntil: 'load' });
            await settle(page);
            await expect(page.getByRole('main')).toBeVisible();
            await expect(
                page.getByRole('heading', { name: /404|Something went wrong/u }),
            ).toHaveCount(0);
            await expectNoPageOverflow(page, route);
            await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
                'content',
                /viewport-fit=cover/u,
            );
            await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute(
                'content',
                /user-scalable=no|maximum-scale=1/u,
            );
        }
    });
}

test(
    'short landscape and keyboard-sized dialogs scroll, trap focus and restore navigation',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-settings-admin-mobile-keyboard');
        await page.setViewportSize({ width: 844, height: 390 });
        await page.goto(`${CLUB}/settings`, { waitUntil: 'load' });
        const trigger = page.getByRole('button', { name: 'Manage Moderators' });
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: 'Manage Moderators' });
        await settle(page);
        expect((await dialog.boundingBox())?.height).toBeLessThanOrEqual(390);
        await page.setViewportSize({ width: 390, height: 320 });
        await dialog.getByRole('button', { name: 'Promote Morgan Member' }).click();
        const save = dialog.getByRole('button', { name: 'Save changes' });
        await save.focus();
        await expect(save).toBeInViewport();
        await page.keyboard.press('Tab');
        await expect(dialog.locator(':focus')).toHaveCount(1);
        await expectNoPageOverflow(page);
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        await page.setViewportSize({ width: 768, height: 1024 });
        const nav = page.getByRole('navigation', { name: 'Mobile product navigation' });
        await expect(nav).toBeVisible();
        await nav.getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
    },
);

test(
    'display cutouts keep content, fixed controls and dialogs inside safe areas',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-settings-admin-cutouts');
        const session = await context.newCDPSession(page);
        for (const device of [
            { width: 390, height: 844, top: 47, left: 0, right: 0, bottom: 34 },
            { width: 844, height: 390, top: 0, left: 44, right: 44, bottom: 21 },
        ]) {
            await page.setViewportSize(device);
            await session.send('Emulation.setSafeAreaInsetsOverride', {
                insets: {
                    top: device.top,
                    left: device.left,
                    right: device.right,
                    bottom: device.bottom,
                },
            });
            await page.goto(`${CLUB}/settings`, { waitUntil: 'load' });
            await settle(page);
            await page.evaluate(() => {
                const event = new Event('beforeinstallprompt', { cancelable: true });
                Object.assign(event, { prompt: () => Promise.resolve() });
                globalThis.dispatchEvent(event);
            });
            const notice = await page
                .getByRole('complementary', { name: 'PickFlick app' })
                .boundingBox();
            expect(notice?.y).toBeGreaterThanOrEqual(device.top);
            await page.getByRole('button', { name: 'Install PickFlick' }).click();
            const main = await page.getByRole('main').boundingBox();
            expect(main?.x).toBeGreaterThanOrEqual(device.left);
            expect((main?.x ?? 0) + (main?.width ?? 0)).toBeLessThanOrEqual(
                device.width - device.right,
            );
            const nav = page.getByRole('navigation', { name: 'Mobile product navigation' });
            const settings = nav.getByRole('button', { name: 'Settings', exact: true });
            const control = await settings.boundingBox();
            expect((control?.y ?? 0) + (control?.height ?? 0)).toBeLessThanOrEqual(
                device.height - device.bottom,
            );
            await expectNoPageOverflow(page);
            await page.getByRole('button', { name: 'Manage Moderators' }).click();
            await settle(page);
            const dialog = await page
                .getByRole('dialog', { name: 'Manage Moderators' })
                .boundingBox();
            expect(dialog?.x).toBeGreaterThanOrEqual(device.left);
            expect(dialog?.y).toBeGreaterThanOrEqual(device.top);
            expect((dialog?.x ?? 0) + (dialog?.width ?? 0)).toBeLessThanOrEqual(
                device.width - device.right,
            );
            expect((dialog?.y ?? 0) + (dialog?.height ?? 0)).toBeLessThanOrEqual(
                device.height - device.bottom,
            );
            await page.keyboard.press('Escape');
        }
    },
);

for (const route of ['/login', '/contact']) {
    test(
        `headerless Back control stays usable inside display cutouts on ${route}`,
        { tag: '@smoke' },
        async ({ page, context }) => {
            const session = await context.newCDPSession(page);
            for (const device of [
                { width: 390, height: 844, top: 47, left: 0, right: 0 },
                { width: 844, height: 390, top: 0, left: 44, right: 44 },
                { width: 768, height: 1024, top: 24, left: 0, right: 0 },
            ]) {
                await page.setViewportSize(device);
                await session.send('Emulation.setSafeAreaInsetsOverride', {
                    insets: { top: device.top, left: device.left, right: device.right, bottom: 0 },
                });
                await page.goto(route, { waitUntil: 'load' });
                await settle(page);
                const back = page.getByRole('link', { name: 'Back', exact: true });
                await expect(back).toBeInViewport();
                const control = await back.boundingBox();
                expect(control?.y).toBeGreaterThanOrEqual(device.top);
                expect(control?.x).toBeGreaterThanOrEqual(device.left);
                expect((control?.x ?? 0) + (control?.width ?? 0)).toBeLessThanOrEqual(
                    device.width - device.right,
                );
                expect(control?.height).toBeGreaterThanOrEqual(44);
                await expectNoPageOverflow(page);
                await back.focus();
                await expect(back).toBeFocused();
                await page.keyboard.press('Enter');
                await expect(page).toHaveURL('/');
            }
        },
    );
}
