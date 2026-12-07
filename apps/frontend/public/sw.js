/* global self, caches */

const CACHE_NAME = 'pickflick-pwa-v1';
const OFFLINE_URL = '/pwa/offline-v1.html';

self.addEventListener('install', (event) => {
    event.waitUntil(
        (async () => {
            const response = await fetch(OFFLINE_URL, {
                cache: 'no-store',
                credentials: 'omit',
                redirect: 'error',
            });
            if (
                response.status !== 200 ||
                response.redirected ||
                new URL(response.url).pathname !== OFFLINE_URL ||
                !response.headers.get('content-type')?.startsWith('text/html')
            ) {
                throw new Error('The public offline document is unavailable.');
            }
            const cache = await caches.open(CACHE_NAME);
            await cache.put(OFFLINE_URL, response);
        })(),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const names = await caches.keys();
            await Promise.all(
                names
                    .filter((name) => name.startsWith('pickflick-pwa-') && name !== CACHE_NAME)
                    .map((name) => caches.delete(name)),
            );
        })(),
    );
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);
    if (
        request.method !== 'GET' ||
        request.mode !== 'navigate' ||
        url.origin !== self.location.origin ||
        url.pathname === '/api' ||
        url.pathname.startsWith('/api/') ||
        url.pathname === '/sw.js' ||
        url.pathname.startsWith('/pwa/') ||
        url.pathname === '/manifest.webmanifest'
    ) {
        return;
    }
    event.respondWith(
        fetch(request).catch(async () => {
            const fallback = await caches.match(OFFLINE_URL, { cacheName: CACHE_NAME });
            return fallback ?? Response.error();
        }),
    );
});
