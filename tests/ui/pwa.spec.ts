import { readFile } from 'node:fs/promises';

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import { signInMock } from './mock-session';
import { settle } from './settle';
import { screenshotViewports } from './viewports';

async function controlPage(page: Page) {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect
        .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
        .toBe(true);
}

async function inspectCaches(page: Page) {
    return page.evaluate(async () =>
        Promise.all(
            (await caches.keys()).map(async (name) => {
                const cache = await caches.open(name);
                const requests = await cache.keys();
                return {
                    name,
                    paths: requests.map((request) => new URL(request.url).pathname),
                    bodies: await Promise.all(
                        requests.map(async (request) => (await cache.match(request))?.text()),
                    ),
                };
            }),
        ),
    );
}

async function showInstall(page: Page) {
    return page.evaluate(() => {
        const event = new Event('beforeinstallprompt', { cancelable: true });
        Object.assign(event, {
            prompt: async () => {
                document.documentElement.dataset.installRequested = 'true';
            },
        });
        globalThis.dispatchEvent(event);
        return event.defaultPrevented;
    });
}

test(
    'manifest, brand icons, worker headers and launch pass Chromium audits',
    { tag: '@smoke' },
    async ({ page, context, request }) => {
        await controlPage(page);
        const manifestResponse = await request.get('/manifest.webmanifest');
        expect(manifestResponse.ok()).toBe(true);
        expect(manifestResponse.headers()['content-type']).toContain('application/manifest+json');
        expect(await manifestResponse.json()).toMatchObject({
            id: '/app',
            start_url: '/app',
            scope: '/',
            display: 'standalone',
            name: 'PickFlick',
            theme_color: '#0c0c0c',
            background_color: '#0c0c0c',
            icons: [
                { src: '/pwa/icon-192.png', sizes: '192x192', purpose: 'any' },
                { src: '/pwa/icon-512.png', sizes: '512x512', purpose: 'any' },
                { src: '/pwa/icon-maskable-512.png', sizes: '512x512', purpose: 'maskable' },
            ],
        });
        for (const icon of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
            const response = await request.get(`/pwa/${icon}`);
            expect(response.headers()['content-type']).toContain('image/png');
            expect(await response.body()).toEqual(await readFile(`assets/brand/icons/${icon}`));
        }
        const worker = await request.get('/sw.js');
        expect(worker.headers()['content-type']).toContain('application/javascript');
        expect(worker.headers()['cache-control']).toBe('no-store');
        expect(worker.headers()['content-security-policy']).not.toContain('nonce-');
        const offline = await request.get('/pwa/offline-v1.html');
        expect(offline.headers()['content-security-policy']).toContain("default-src 'none'");
        expect(offline.headers()['content-security-policy']).not.toContain('nonce-');
        expect(offline.headers()['referrer-policy']).toBe('no-referrer');
        await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
            'content',
            '#0c0c0c',
        );
        await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
            'sizes',
            '180x180',
        );
        const session = await context.newCDPSession(page);
        expect(await session.send('Page.getInstallabilityErrors')).toEqual({
            installabilityErrors: [],
        });
        await page.goto('/app');
        await expect(page).toHaveURL(/\/login\?returnTo=%2Fapp/u);
        await signInMock(context, 'valid-pwa-empty');
        await page.goto('/app');
        await expect(
            page.getByRole('heading', { name: "You haven't joined any Clubs yet" }),
        ).toBeVisible();
    },
);

test(
    'private navigations and account changes never enter the worker cache',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await controlPage(page);
        await signInMock(context, 'valid-hub-pwa-account-a');
        const response = await page.goto('/clubs/10000000-0000-4000-8000-000000000031');
        expect(response?.headers()['cache-control']).toContain('no-store');
        await expect(
            page.getByRole('heading', { name: 'Midnight Society', exact: true }),
        ).toBeVisible();
        await context.clearCookies();
        await signInMock(context, 'valid-pwa-account-b');
        await page.goto('/app');
        await expect(
            page.getByRole('heading', { name: "You haven't joined any Clubs yet" }),
        ).toBeVisible();
        await page.goBack();
        await expect(page.getByText('Midnight Society', { exact: true })).toHaveCount(0);
        await page.goForward();
        await expect(
            page.getByRole('heading', { name: "You haven't joined any Clubs yet" }),
        ).toBeVisible();
        const entries = await inspectCaches(page);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            name: 'pickflick-pwa-v1',
            paths: ['/pwa/offline-v1.html'],
        });
        expect(entries[0]?.bodies.join('')).not.toContain('Midnight Society');
        await context.setOffline(true);
        await page.goto('/clubs/10000000-0000-4000-8000-000000000031');
        await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/app');
        await expect(page.getByText('Midnight Society')).toHaveCount(0);
        await context.setOffline(false);
        await page.getByRole('link', { name: 'Try again' }).click();
        await expect(
            page.getByRole('heading', { name: "You haven't joined any Clubs yet" }),
        ).toBeVisible();
        await context.clearCookies();
        await page.reload();
        await expect(page).toHaveURL(/\/login/u);
        expect((await inspectCaches(page))[0]?.paths).toEqual(['/pwa/offline-v1.html']);
    },
);

test(
    'install is available only after a browser event and requires an explicit action',
    { tag: '@smoke' },
    async ({ page }) => {
        await page.goto('/contact');
        await settle(page);
        expect(await showInstall(page)).toBe(true);
        const install = page.getByRole('button', { name: 'Install PickFlick' });
        await expect(install).toBeVisible();
        await expect(page.locator('html')).not.toHaveAttribute('data-install-requested');
        await install.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('html')).toHaveAttribute('data-install-requested', 'true');
        await expect(install).toHaveCount(0);
        await showInstall(page);
        await page.evaluate(() => globalThis.dispatchEvent(new Event('appinstalled')));
        await expect(install).toHaveCount(0);
    },
);

test('registration failure is visible and leaves the online page usable', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator.serviceWorker, 'register', {
            value: () => Promise.reject(new Error('Storage denied')),
        });
    });
    await page.goto('/contact');
    await expect(
        page.getByRole('complementary', { name: 'PickFlick app' }).getByRole('status'),
    ).toContainText('Offline setup is unavailable');
    await expect(page.getByRole('heading', { name: 'Contact Us' })).toBeVisible();
});

test(
    'an incompatible Server Action fails without replay and recovers by loading the current page',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await controlPage(page);
        await page.goto('/contact');
        let attempts = 0;
        page.on('request', (request) => {
            if (request.headers()['next-action'] === '000000000000000000000000000000000000000000')
                attempts += 1;
        });
        const status = await page.evaluate(
            async () =>
                (
                    await fetch('/contact', {
                        method: 'POST',
                        headers: { 'Next-Action': '000000000000000000000000000000000000000000' },
                        body: '[]',
                    })
                ).status,
        );
        expect(status).toBe(409);
        await context.setOffline(true);
        await context.setOffline(false);
        await page.reload();
        await expect(page.getByRole('heading', { name: 'Contact Us' })).toBeVisible();
        expect(attempts).toBe(1);
        expect((await inspectCaches(page))[0]?.paths).toEqual(['/pwa/offline-v1.html']);
    },
);

test('an evicted fallback does not become a private offline page', async ({ context, page }) => {
    await controlPage(page);
    await page.evaluate(() => caches.delete('pickflick-pwa-v1'));
    await context.setOffline(true);
    await expect(page.goto('/app')).rejects.toThrow();
});

for (const viewport of screenshotViewports) {
    test(`offline document at ${viewport.width}`, { tag: '@visual' }, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto('/pwa/offline-v1.html');
        await settle(page);
        await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await page.getByRole('link', { name: 'Try again' }).focus();
        await expect(page).toHaveScreenshot(`pwa-offline-${viewport.width}.png`, {
            fullPage: true,
        });
    });

    test(
        `install and waiting update notices at ${viewport.width}`,
        { tag: '@visual' },
        async ({ page }) => {
            await page.setViewportSize(viewport);
            await page.addInitScript(() => {
                Object.defineProperty(navigator.serviceWorker, 'register', {
                    value: async () =>
                        Object.assign(new EventTarget(), {
                            waiting: {},
                            installing: null,
                            update: async () => undefined,
                        }),
                });
            });
            await page.goto('/contact');
            await settle(page);
            await showInstall(page);
            const panel = page.getByRole('complementary', { name: 'PickFlick app' });
            await expect(panel).toContainText('An update is ready');
            await expect(panel).toContainText('close all PickFlick tabs and app windows');
            expect(
                (
                    await new AxeBuilder({ page })
                        .include('aside[aria-label="PickFlick app"]')
                        .analyze()
                ).violations,
            ).toEqual([]);
            await expect(panel).toHaveScreenshot(`pwa-notices-${viewport.width}.png`);
        },
    );
}
