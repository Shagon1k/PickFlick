# Operate the PWA worker

PickFlick uses `/sw.js` with scope `/`. It caches only `/pwa/offline-v1.html` in
`pickflick-pwa-v1`. Application documents, bundles, RSC, API responses, private media and writes
stay on the network. The worker never queues or replays mutations.

## Release a worker update

1. If the offline document changes, change its filename and the cache name together in `sw.js`.
   Update the matching static CSP/header rule in `apps/frontend/next.config.ts`.
2. Keep the worker URL `/sw.js`. Serve it as JavaScript with `Cache-Control: no-store`; registration
   uses `updateViaCache: 'none'`. Copy `apps/frontend/public` into the standalone frontend image.
3. Run `pnpm verify` and the PWA tests with `pnpm test:ui:contract pwa`. Review the 390/1440
   baselines using the pinned Playwright image described in [UI quality checks](ui-quality.md).
4. On an authorized preview, open two tabs, edit a form and publish the replacement worker there.
   Confirm it waits, both drafts remain open, and refreshing one tab does not activate it.
5. Finish or discard the work deliberately, close **all** PickFlick tabs and installed app windows,
   then reopen. Confirm the new worker is active and only older `pickflick-pwa-` caches were removed.

The app checks for updates on online foreground entry. It never calls `skipWaiting`, claims
clients, or reloads them on a controller change. A worker need not change when only online code
changes. `SOURCE_REVISION` still identifies Next.js deployments. An old Server Action can fail
after a server release; load the current page and deliberately try the action again. The worker
does not preserve drafts across server deployments or automatically repeat a failed action.

## Repair or remove the worker

Deleting `sw.js` does not remove a worker already installed on a device. Ship a replacement at
the **same URL** through an authorized release. For normal removal, remove the frontend registration
call in that release and replace `sw.js` with this network-only worker:

```js
self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            for (const name of await caches.keys()) {
                if (name.startsWith('pickflick-pwa-')) await caches.delete(name);
            }
            await self.registration.unregister();
        })(),
    );
});
```

Keep the replacement URL available for returning devices. It has no fetch handler. Normal waiting
activation still requires closing all clients. Immediate emergency activation needs separate
operational approval; this runbook does not authorize an incident deployment. Do not clear cookies,
all origin storage, or unrelated caches. A permanently offline device cannot receive the repair.

For rollback, restore the previous worker at `/sw.js` **and** its referenced offline document.
Use the same waiting and verification steps. The native lifecycle rehearsal in
`tests/ui/pwa-lifecycle.spec.ts` covers failed replacement installation, two open tabs, normal
activation, rollback, scoped cleanup and same-URL removal on an isolated local HTTP fixture.
That rehearsal is not a deployed rollback or physical-device result.

## Inspect privacy and installation

In browser developer tools, inspect the root worker's scope, active/waiting state and Cache Storage.
Its only cache entry must be the anonymous offline document. Switch accounts, sign out, remove
access, delete a synthetic account, use Back/restore, and request private downloads, invitations and
posters. No private response may appear in Cache Storage. Keep existing private/no-store HTTP
headers; worker rules do not replace them.

Launch installation from the browser's native UI. The app offers **Install PickFlick** only when
the browser supplies `beforeinstallprompt`, and hides it in standalone display mode. On Apple
devices, use Safari's Add to Home Screen or Add to Dock flow. `/app` is the stable manifest identity
and start URL; it rechecks the session and routes to sign-in or an authorized Club. Browser and
installed-app sessions may differ.

The [accepted device matrix](phase-22-pwa.md#browser-and-device-matrix) defines the required real
devices and versions. Record exact SHA, tester, date, model, OS/browser versions, installed versus
browser mode and sanitized evidence. Chromium automation does not establish OS installation,
Safari compatibility or owner visual acceptance. First offline visits, denied storage and evicted
caches cannot promise a fallback. These remain explicit verification cases.
