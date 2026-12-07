import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

import { expect, type Page, test } from '@playwright/test';

const WORKER = readFileSync('apps/frontend/public/sw.js', 'utf8');
const OFFLINE = readFileSync('apps/frontend/public/pwa/offline-v1.html', 'utf8');
const PAGE =
    '<!doctype html><html lang="en"><title>PWA lifecycle fixture</title><body><label>Draft<input></label></body></html>';
// Rehearse the same-URL removal recipe without bypassing the normal waiting lifecycle.
const REMOVAL_WORKER = `self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith('pickflick-pwa-')) await caches.delete(name);
        }
        await self.registration.unregister();
    })());
});`;
let workerSource = WORKER;
let canInstall = true;
let origin: string;
const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (path === '/sw.js') {
        response
            .writeHead(200, {
                'content-type': 'application/javascript',
                'cache-control': 'no-store',
            })
            .end(workerSource);
    } else if (path.startsWith('/pwa/offline-')) {
        response
            .writeHead(canInstall ? 200 : 503, {
                'content-type': 'text/html',
                'cache-control': 'no-store',
            })
            .end(OFFLINE);
    } else {
        response
            .writeHead(200, { 'content-type': 'text/html', 'cache-control': 'private, no-store' })
            .end(PAGE);
    }
});

test.beforeAll(async () => {
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('PWA fixture could not bind.');
    origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
    );
});

async function updateWorker(page: Page) {
    await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.update();
    });
}

async function workerState(page: Page) {
    return page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return {
            hasActive: Boolean(registration?.active),
            hasWaiting: Boolean(registration?.waiting),
            hasInstalling: Boolean(registration?.installing),
        };
    });
}

async function cacheNames(page: Page) {
    return page.evaluate(() => caches.keys());
}

test(
    'native lifecycle preserves two open tabs, rejects broken installs, activates, rolls back and removes at the same URL',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await page.goto(origin);
        await page.evaluate(async () => {
            await caches.open('unrelated-app');
            await navigator.serviceWorker.register('/sw.js', {
                scope: '/',
                updateViaCache: 'none',
            });
            await navigator.serviceWorker.ready;
        });
        await page.reload();
        await expect
            .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
            .toBe(true);
        const second = await context.newPage();
        await second.goto(origin);
        await page.getByLabel('Draft').fill('Keep this first draft');
        await second.getByLabel('Draft').fill('Keep this second draft');

        workerSource = WORKER.replaceAll('v1', 'v2');
        canInstall = false;
        await updateWorker(page);
        await expect
            .poll(() => workerState(page))
            .toEqual({ hasActive: true, hasWaiting: false, hasInstalling: false });
        expect(await cacheNames(page)).toEqual(['unrelated-app', 'pickflick-pwa-v1']);
        await expect(page.getByLabel('Draft')).toHaveValue('Keep this first draft');

        canInstall = true;
        await updateWorker(page);
        await expect
            .poll(() => workerState(page))
            .toMatchObject({ hasActive: true, hasWaiting: true });
        await expect(page.getByLabel('Draft')).toHaveValue('Keep this first draft');
        await expect(second.getByLabel('Draft')).toHaveValue('Keep this second draft');
        await page.reload();
        await expect.poll(() => workerState(page)).toMatchObject({ hasWaiting: true });
        await expect(second.getByLabel('Draft')).toHaveValue('Keep this second draft');
        await page.close();
        await second.close();

        const reopened = await context.newPage();
        await reopened.goto(origin);
        await expect
            .poll(() => workerState(reopened))
            .toEqual({ hasActive: true, hasWaiting: false, hasInstalling: false });
        await expect
            .poll(() => cacheNames(reopened))
            .toEqual(['unrelated-app', 'pickflick-pwa-v2']);

        workerSource = WORKER;
        await updateWorker(reopened);
        await expect.poll(() => workerState(reopened)).toMatchObject({ hasWaiting: true });
        await reopened.close();
        const rolledBack = await context.newPage();
        await rolledBack.goto(origin);
        await expect
            .poll(() => cacheNames(rolledBack))
            .toEqual(['unrelated-app', 'pickflick-pwa-v1']);

        workerSource = REMOVAL_WORKER;
        await updateWorker(rolledBack);
        await expect.poll(() => workerState(rolledBack)).toMatchObject({ hasWaiting: true });
        await rolledBack.close();
        const repaired = await context.newPage();
        await repaired.goto(origin);
        await expect.poll(() => cacheNames(repaired)).toEqual(['unrelated-app']);
        await expect
            .poll(() => workerState(repaired))
            .toEqual({ hasActive: false, hasWaiting: false, hasInstalling: false });
        await repaired.reload();
        expect(await repaired.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
    },
);
