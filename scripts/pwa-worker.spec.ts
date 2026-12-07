import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const WORKER = readFileSync('apps/frontend/public/sw.js', 'utf8');
const ORIGIN = 'https://pickflick.test';
const OFFLINE_URL = '/pwa/offline-v1.html';
const CACHE_NAME = 'pickflick-pwa-v1';
const HTTP_OK = 200;
const HTTP_RESPONSES = [200, 401, 403, 404, 500, 302];
const INVALID_FALLBACKS = [
    { status: 401 },
    { status: 500 },
    { redirected: true },
    { url: `${ORIGIN}/login` },
    { contentType: 'text/plain' },
];

function createWorker() {
    const listeners = new Map<string, (event: object) => void>();
    const put = vi.fn<(url: string, response: Response) => Promise<void>>();
    const caches = {
        delete: vi.fn<(name: string) => Promise<boolean>>().mockResolvedValue(true),
        keys: vi.fn<() => Promise<string[]>>().mockResolvedValue([]),
        match: vi.fn<() => Promise<Response | undefined>>(),
        open: vi.fn().mockResolvedValue({ put }),
    };
    const fetch = vi.fn<typeof globalThis.fetch>();
    // Execute only the repository-owned worker in an isolated, mocked browser context.
    // eslint-disable-next-line sonarjs/code-eval -- No external code or Node capabilities enter the VM.
    runInNewContext(WORKER, {
        caches,
        fetch,
        Response,
        URL,
        self: {
            location: new URL(ORIGIN),
            addEventListener: (name: string, listener: (event: object) => void) =>
                listeners.set(name, listener),
        },
    });
    return {
        caches,
        fetch,
        put,
        lifecycle(name: string) {
            let result: Promise<void> | undefined;
            listeners.get(name)?.({ waitUntil: (promise: Promise<void>) => (result = promise) });
            return result;
        },
        request(request: { url: string; method: string; mode: string }) {
            let result: Promise<Response> | undefined;
            listeners.get('fetch')?.({
                request,
                respondWith: (promise: Promise<Response>) => (result = promise),
            });
            return result;
        },
    };
}

function createOfflineResponse(
    overrides: { status?: number; url?: string; redirected?: boolean; contentType?: string } = {},
) {
    const response = new Response('anonymous offline', {
        status: overrides.status ?? HTTP_OK,
        headers: { 'content-type': overrides.contentType ?? 'text/html; charset=utf-8' },
    });
    // Constructed Responses have no final URL; model fetch's readonly URL and redirect flag.
    Object.defineProperties(response, {
        url: { value: overrides.url ?? `${ORIGIN}${OFFLINE_URL}` },
        redirected: { value: overrides.redirected ?? false },
    });
    return response;
}

describe('PWA worker', () => {
    it('should precache only the explicit anonymous document without credentials or redirects', async () => {
        const worker = createWorker();
        const response = createOfflineResponse();
        worker.fetch.mockResolvedValue(response);
        await worker.lifecycle('install');
        expect(worker.fetch).toHaveBeenCalledExactlyOnceWith(OFFLINE_URL, {
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error',
        });
        expect(worker.caches.open).toHaveBeenCalledExactlyOnceWith(CACHE_NAME);
        expect(worker.put).toHaveBeenCalledExactlyOnceWith(OFFLINE_URL, response);
    });

    it.each(INVALID_FALLBACKS)(
        'should reject a non-static fallback on install: %j',
        async (overrides) => {
            const worker = createWorker();
            worker.fetch.mockResolvedValue(createOfflineResponse(overrides));
            await expect(worker.lifecycle('install')).rejects.toThrow('offline document');
            expect(worker.caches.open).not.toHaveBeenCalled();
            expect(worker.caches.delete).not.toHaveBeenCalled();
        },
    );

    it('should leave the previous cache alone when storage is denied', async () => {
        const worker = createWorker();
        worker.fetch.mockResolvedValue(createOfflineResponse());
        worker.caches.open.mockRejectedValue(new Error('Storage denied'));
        await expect(worker.lifecycle('install')).rejects.toThrow('Storage denied');
        expect(worker.caches.delete).not.toHaveBeenCalled();
    });

    it('should retire only older PickFlick caches after activation', async () => {
        const worker = createWorker();
        worker.caches.keys.mockResolvedValue([CACHE_NAME, 'pickflick-pwa-v0', 'other-app']);
        await worker.lifecycle('activate');
        expect(worker.caches.delete).toHaveBeenCalledExactlyOnceWith('pickflick-pwa-v0');
    });

    it.each([
        ...['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((method) => ({
            method,
            path: '/app',
            mode: 'navigate',
        })),
        ...[
            '/api',
            '/api/auth/callback/google',
            '/api/account/archive',
            '/api/movies/private/poster',
            '/api/notifications/stream',
            '/pwa/offline-v1.html',
            '/sw.js',
            '/manifest.webmanifest',
        ].map((path) => ({ method: 'GET', path, mode: 'navigate' })),
        { method: 'GET', path: '/clubs/private?_rsc=123', mode: 'cors' },
        { method: 'GET', path: '/app', mode: 'same-origin' },
        { method: 'GET', path: '/_next/static/app.js', mode: 'no-cors' },
        { method: 'GET', path: 'https://other.test/private', mode: 'navigate' },
    ])('should bypass excluded requests: $method $path $mode', ({ method, path, mode }) => {
        const worker = createWorker();
        expect(worker.request({ url: new URL(path, ORIGIN).href, method, mode })).toBeUndefined();
        expect(worker.fetch).not.toHaveBeenCalled();
        expect(worker.caches.match).not.toHaveBeenCalled();
    });

    it.each(HTTP_RESPONSES)(
        'should return HTTP %i unchanged and never persist it',
        async (status) => {
            const worker = createWorker();
            const response = new Response('private response', { status });
            worker.fetch.mockResolvedValue(response);
            const request = { url: `${ORIGIN}/clubs/private`, method: 'GET', mode: 'navigate' };
            expect(await worker.request(request)).toBe(response);
            expect(worker.fetch).toHaveBeenCalledExactlyOnceWith(request);
            expect(worker.caches.match).not.toHaveBeenCalled();
            expect(worker.put).not.toHaveBeenCalled();
        },
    );

    it('should return the anonymous document only after a network rejection', async () => {
        const worker = createWorker();
        const fallback = new Response('anonymous offline');
        worker.fetch.mockRejectedValue(new TypeError('Network unavailable'));
        worker.caches.match.mockResolvedValue(fallback);
        expect(
            await worker.request({
                url: `${ORIGIN}/clubs/private`,
                method: 'GET',
                mode: 'navigate',
            }),
        ).toBe(fallback);
        expect(worker.caches.match).toHaveBeenCalledExactlyOnceWith(OFFLINE_URL, {
            cacheName: CACHE_NAME,
        });
        expect(worker.put).not.toHaveBeenCalled();
    });

    it('should fail navigation when the fallback has been evicted', async () => {
        const worker = createWorker();
        worker.fetch.mockRejectedValue(new TypeError('Network unavailable'));
        const response = await worker.request({
            url: `${ORIGIN}/app`,
            method: 'GET',
            mode: 'navigate',
        });
        expect(response?.type).toBe('error');
        expect(worker.caches.open).not.toHaveBeenCalled();
    });
});
