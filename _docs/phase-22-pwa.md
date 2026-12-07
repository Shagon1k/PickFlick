# Phase 22: PWA strategy and verification

This reference records the accepted decision for [#79](https://github.com/Shagon1k/PickFlick/issues/79).
The [Roadmap](../ROADMAP.md#phase-22--pwa--mobile-installability--in-progress)
owns scope and phase acceptance; Project 3 owns live issue status. Research date: 2026-12-06.

On 2026-12-06 Alex explicitly accepted the proposal in the #79 discovery run: “Утверждаю предложение”.
Acceptance covers the strategy, support matrix, update limitation and staging of actual device
verification to #80/#81. Device evidence remains outstanding;
[#80](https://github.com/Shagon1k/PickFlick/issues/80) and
[#81](https://github.com/Shagon1k/PickFlick/issues/81) require their own run authorization. The
authorized #80 implementation is recorded below; #81 remains separate work.

## Recommendation and current constraints

Use a small native service worker with one anonymous offline document. Keep application requests
on the network and store no authenticated response in Cache Storage. This is the smallest option
for the Roadmap's online-first requirement; offline product browsing is optional, not required.
See [accepted ADR-023](decisions/README.md#adr-023--use-a-native-service-worker-with-an-anonymous-offline-fallback).

Source inspection at `bc10796` establishes:

- `apps/frontend/package.json` pins Next.js 16.4.5 and uses `next build`, without a PWA dependency.
- `apps/frontend/next.config.ts` already sets `deploymentId` and `generateBuildId` from
  `SOURCE_REVISION`. Its `output: 'standalone'` means Node deployment output, not PWA display mode.
- `src/proxy.ts` and `src/app/layout.tsx` provide request-specific CSP nonces and dynamic pages.
  `src/lib/api.server.ts` fetches backend data with `cache: 'no-store'`.
- Feature reads include React Server Component requests and server-action POSTs to page URLs.
  Restricting exclusions to `/api/*` would miss these boundaries.
- `src/lib/offline.ts` already supplies reconnect feedback. `navigator.onLine` is advisory;
  request failures still need normal error handling.
- No manifest, service-worker registration or `public/` directory exists. The frontend Docker
  stage copies standalone output and `.next/static`, but does not copy a future `public/` directory.
- `playwright.ui.config.ts` currently selects Chromium only. Its device emulation cannot establish
  Safari, real-device installation or OS integration behavior.

No PWA dependency, prototype implementation, production build or device test is part of this
discovery. Current online Next.js documentation describes 16.5.0; it is guidance, not
proof of runtime behavior on the repository's pinned 16.4.5.

## Options and official-source evidence

The compatibility assessment below is based on integration shape and official documentation.
No alternative has passed a PickFlick build or device check in this run. The maintenance judgments
are recommendations for this bounded use case, not measured reliability rankings.

| Option                                 | Framework fit and ownership                                                                                                                                                                                                                                                                                                 | Updates, privacy and maintenance                                                                                                                                                                                                              | Assessment                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Native worker, static offline document | A same-origin worker is independent of the Next.js bundler. The app owns the small fetch handler and registration. The [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps) documents this integration shape.                                                                                       | Explicit resource list and native lifecycle; no generated runtime caching rules. We own installation failure, cache versioning and removal.                                                                                                   | Recommend: no dependency or build plugin for one fallback.                                                      |
| Serwist                                | Separate [webpack](https://serwist.pages.dev/docs/next/getting-started) and [Turbopack](https://serwist.pages.dev/docs/next/turbo) integrations exist. The latter introduces build configuration, a route handler, a provider and worker tooling. Exact package/peer compatibility would need verification before adoption. | Generated precache entries and library strategies reduce work for broad offline caching. The documented Turbopack example enables `defaultCache`, `skipWaiting` and `clientsClaim`; these need deliberate replacement for PickFlick's policy. | Viable if offline scope grows; unnecessary integration and policy review now. Do not copy the example defaults. |
| Workbox `injectManifest`               | [workbox-build](https://developer.chrome.com/docs/workbox/modules/workbox-build) can inject a precache list into a custom worker from a Node build step, without switching the application to webpack.                                                                                                                      | We still own routing, privacy and activation. Adds dependencies and asset-generation/packaging checks; useful for a large hashed asset set. `generateSW` offers less direct control.                                                          | Viable, but no current requirement justifies generated application precaching.                                  |

The current Next.js guide also links experimental
[`useOffline`](https://nextjs.org/docs/app/api-reference/config/next-config-js/useOffline), which
automatically retries failed navigation, prefetch and Server Action requests. Do not enable it:
automatic Server Action replay conflicts with this task's mutation policy.

## Request and cache contract

Cache Storage and the browser HTTP cache are different mechanisms. The
[Cache API ignores HTTP cache directives](https://developer.mozilla.org/en-US/docs/Web/API/Cache),
so `private, no-store` alone cannot protect responses from an overbroad worker. Keep the existing
HTTP privacy policy and enforce the following worker allowlist independently.

| Request/resource                                                                    | Service-worker behavior                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every non-GET request, including server-action POSTs                                | Do not intercept, persist, retry or replay it. No Background Sync or mutation queue.                                                                                                          |
| `/api/*`, auth/callback/download endpoints, event streams, cross-origin requests    | Do not intercept or cache.                                                                                                                                                                    |
| RSC, prefetch, application JS/CSS, fonts, avatars, posters and other subresources   | Leave to the browser/network and existing HTTP headers; no worker runtime cache.                                                                                                              |
| Same-origin GET document navigation outside `/api/*` and the worker's own resources | Fetch the original request first. On a network rejection only, return the generic offline document. Pass HTTP responses, including 401/403/404/500 and redirects, through unchanged.          |
| Dedicated public offline document                                                   | Precache only its explicit, versioned URL. Keep it self-contained, free of application scripts, account state, reflected URLs and personal content. Include a plain reconnect link to `/app`. |
| Manifest and install icons                                                          | Serve normally; no worker cache required for MVP. Browser/OS install metadata caching remains platform-owned and needs device checks.                                                         |

Reserve `/sw.js` for the worker and `/pwa/offline-v1.html` for the first fallback. A cache named
`pickflick-pwa-v1` contains only that offline document. If an external resource becomes necessary,
list it explicitly and review its privacy; do not broaden to pathname or extension wildcards.
Change the document URL and cache version together whenever the fallback changes. Retire only
older caches owned by the `pickflick-pwa-` prefix after the replacement is installed and active.

The fallback must have its own restrictive static-document CSP, with no executable scripts;
do not cache a nonce-bearing Next.js page as an offline shell. Serve the worker with JavaScript
MIME and revalidation/no-store headers. Exclude these reserved static resources from the
page-nonce proxy matcher without weakening the nonce policy on application pages. Verify the
fallback's public response is static, successful and not an auth/error redirect before caching it.
Add explicit [`worker-src 'self'`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/worker-src)
to application CSP rather than relying on its fallback to the nonce-based script directive.
Keep the existing script nonce and third-party-origin restrictions.

Register at `/sw.js` with scope `/` and `updateViaCache: 'none'` after page load. In #80, add the
public-resource copy to the production image and equivalent local UI launcher; standalone output
does not make the current packaging sufficient. Registration failure must be observable and leave
ordinary online use available. Do not add a retry loop or a persistent-storage requirement.
Enable registration in production builds, including isolated preview/UI tests, not `next dev`.

Offline product data, persistent drafts and a per-User cache are out of scope. An already open
page may retain its in-memory view with offline feedback, but reopening offline shows the generic
fallback. First-ever offline visits and browser-evicted storage cannot guarantee that fallback.
Cache contents contain no User identifier; logging out needs no per-User worker-cache purge.
This does not replace checking sign-out, account switching, browser Back and restored windows for
old in-memory or HTTP-cached content. Private responses must retain appropriate no-store headers.

## Update and operations contract

Use the [native waiting lifecycle](https://web.dev/articles/service-worker-lifecycle): no automatic
`skipWaiting()`, `clients.claim()` or reload on `controllerchange`. A waiting worker must not
replace the worker controlling an open form. Expose a non-blocking notice asking the User to finish
their work, close all PickFlick tabs/windows, and reopen. A normal refresh may not release the old
worker while another client remains open. This avoids a cross-tab activation coordinator.

Check for worker updates on online foreground entry, using the existing registration; no polling
service is needed. Reconnection refreshes read state through existing flows, never submits a
previously failed mutation. A User must deliberately try that action again. A mutation whose
response was lost has an uncertain outcome; retain existing server idempotency and error handling,
not an automatic browser retry.

Application and worker releases are separate. A worker need not change when only online pages
change: it never serves their old bundles or HTML. Preserve the existing deployment identifier.
Next.js [self-hosted version-skew handling](https://nextjs.org/docs/app/guides/self-hosting#version-skew)
can cause a full navigation; a missing old Server Action can fail independently of the worker.
Do not promise that worker waiting preserves drafts across a backend deployment. Verify explicit
failure/reload recovery in #80; no automatic replay or storage of sensitive form data. If Alex
requires guaranteed draft preservation across deployments, revisit this boundary before #80.

Before enabling the worker, #80 must document and rehearse a same-URL replacement/removal procedure.
An [emergency no-op worker](https://developer.chrome.com/docs/workbox/remove-buggy-service-workers)
can replace a faulty fetch handler at `/sw.js`; deleting the file or changing its URL is not a
removal plan. An incident-specific immediate activation needs explicit operational approval;
normal releases keep the waiting policy. Clear only PickFlick's worker caches, never all origin
storage or cookies. A permanently offline device cannot receive a repair until it reconnects.
No deployment or incident action is authorized by this decision.

## Browser and device matrix

This is the accepted product support boundary, not a claim that these combinations passed. For evergreen
desktop browsers, support the latest and immediately previous stable major. For Apple OSes,
support the latest and immediately previous stable OS major with their latest available Safari
updates. For Android, support the latest two stable OS majors with current stable Chrome.
Exclude beta channels and OS/browser combinations no longer supported by their vendors.

| Platform                           | Required browser use     | Required installed use                   | Evidence before Phase 22 acceptance                                                                              |
| ---------------------------------- | ------------------------ | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Windows 11                         | Chrome, Edge and Firefox | Chrome and Edge app windows              | Desktop browser checks; native install/launch/update checks in Chrome and Edge.                                  |
| macOS, two OS majors above         | Safari and Chrome        | Safari Add to Dock and Chrome app window | Real Mac, both Safari/OS combinations and Chrome version window.                                                 |
| Ubuntu, current LTS                | Chrome and Firefox       | No install guarantee in this MVP matrix  | Desktop browser checks on that OS, including both browser version windows.                                       |
| Android phone, two OS majors above | Chrome                   | Home-screen installation on a GMS device | Physical phone coverage for both OS majors; touch, keyboard, rotate, suspend/resume and reconnect.               |
| iPhone, two OS majors above        | Safari                   | Home-screen web app                      | Physical iPhone coverage for both OS majors; sign-in, safe areas, keyboard, links, suspend/resume and reconnect. |
| iPad, two OS majors above          | Safari                   | Home-screen web app                      | Physical iPad coverage for both OS majors; portrait/landscape, split view, touch and hardware keyboard.          |

Browser use includes all critical surfaces, not just the landing page. Installed use adds launch,
authentication callbacks, scope/external links, OS chrome and lifecycle checks. Use `/app` as a
stable, non-personal manifest start URL and stable app identity; launch must recheck the session.
Do not promise session sharing between a browser tab and installed app. Apple's
[Mac web-app guide](https://support.apple.com/en-ca/104996) describes separate website data.

Installability is progressive enhancement: the app remains usable in a normal supported browser.
Use native install UI, with an in-app install action only when the browser supplies the relevant
event. Apple documents [Add to Home Screen](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27)
and [Add to Dock](https://support.apple.com/en-ca/104996); do not promise a Chromium-style prompt on
iOS. Verify the actual OS flow instead of treating an installed shortcut as proof of standalone
mode. [MDN's installability guide](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
describes the differing manifest and display behavior.

Do not infer that Firefox has no app-window capability: Mozilla documents
[Firefox web apps on Windows](https://support.mozilla.org/en-US/kb/web-apps-firefox-windows).
Firefox installed mode remains outside this product guarantee; its normal Windows/Linux
browser use is included. Other Android browsers, third-party iOS browsers, embedded webviews,
private browsing installation, non-GMS installation and native app-store packaging are outside
the guaranteed matrix. Normal online navigation may work there without an installation promise.

The developer maintains this matrix at release review. Freeze exact browser/OS versions and device
models in the evidence record before testing; a rolling version policy is not test evidence.
Every promised version/platform combination needs a result or an explicit owner-approved change
to the matrix. Missing devices or older OSes stay visible as gaps, not silent passes. No physical
devices or browser inventory have been supplied in this run.

## Verification handoff

| Owner                             | Required checks and evidence                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #79 discovery                     | Cited option comparison and source-backed cache/privacy analysis. Alex accepted ADR-023, the matrix, the update limitation and staged device plan on 2026-12-06.                                                                                                                                                                              |
| #80 worker/install implementation | Focused worker tests prove the allowlist, all non-GET bypass, API/RSC exclusion, generic fallback only on network rejection, unchanged HTTP errors, failed install retaining the previous worker, and scoped cache cleanup.                                                                                                                   |
| #80 built artifact                | Build on pinned Next.js 16.4.5; inspect the real image for worker/fallback assets, correct MIME/cache/CSP headers, root scope and manifest/icons. Test two releases, rollback/removal, two open tabs, a waiting worker and failed old Server Actions without replay.                                                                          |
| #80 privacy                       | Two accounts in one browser profile, logout/login, access removal, account deletion, downloads/invites/posters and browser Back/restore. Inspect Cache Storage contents and request traces; no private data or mutation replay. Test denied/evicted storage and first offline visit without promising installation success.                   |
| #81 offline behavior              | For Nomination, Selection, SessionRating, PersonalMovieRating, Club, Settings, billing and privacy actions: offline feedback, retained safe input, no request queued, no reconnect submission; intentional retry uses current server phase/permissions. Cover falsely-online network failures too.                                            |
| #80/#81 device and design         | Run browser and installed flows in every promised matrix combination on an exact hosted SHA. Record install/launch, sign-in, offline/reconnect, two-release update and relevant device behaviors. Compare rendered reference and implementation at 390/1440, plus tablet behavior at 768/1024; screenshots alone do not prove OS integration. |

The applicable UI sources are [DESIGN.md](../DESIGN.md), the
[exact design contract](design/prototypes/DESIGN.md),
[responsive baselines](design/prototypes/responsive-baselines.html) and the canonical screen
identified through the [prototype index](design/prototypes/index.html) for each affected surface.
There is no dedicated canonical offline/install/update screen in the inspected package. Before
building that UI, agree its placement and reuse approved shared components/tokens; do not invent
a replacement product layout or claim a reference comparison that has not happened.

For each device result, record tester/date, exact SHA, model, OS/browser versions, browser versus
installed mode, scenario/result and sanitized screenshots or traces. Do not record credentials,
invitation URLs or private account data. Chromium/WebKit emulation can supplement physical checks,
not replace them. Keep code verification appropriate to #80/#81, including required `pnpm verify`
and selected browser/visual gates; no runtime suite is required for this documentation-only diff.

## Owner acceptance and discovery evidence

- Alex accepted ADR-023, the support window, installed-mode limits and update limitation on 2026-12-06.
- Alex accepted staging actual install/update/device evidence to #80/#81. This accepts the discovery
  decision, not runtime delivery or Phase 22 completion.
- No real-device, built-runtime, deployment or visual comparison result is claimed here.
- Source inspection and official-source research are complete. Documentation verification passed
  in the continuation: Prettier 3.8.3 on all six changed documents with pinned Node 24.15.0 and
  pnpm 11.25.0, `git diff --check`, and resolution of 15 added local Markdown links and heading
  targets. No runtime compatibility result follows from these documentation checks.

The support matrix is accepted maintained direction; move it to canonical Design/operations
documentation when the phase closes. Delete this temporary phase document only after its durable
content and evidence have been consolidated under the repository phase workflow.

## #80 implementation and acceptance handoff

The 2026-12-07 run implements the accepted native-worker boundary without a dependency. Existing
brand icons are served byte-for-byte from `public/pwa`, Next.js generates the manifest, and `/app`
retains its session and authorized-Club launch routing. Production builds register after load;
development does not register. The frontend image and both browser-test launchers (mock UI and
real-API journeys) copy `public/` alongside standalone output. The cache allowlist contains exactly
the versioned anonymous offline document.

Install and update feedback use a non-modal, in-flow strip above existing pages, with shared Alert
and Button components. No canonical PWA layout exists. Design comparison uses the feedback/button
examples in `design-system.html`, the recovery hierarchy in `error.html`, and the 390/1440
responsive references. The anonymous offline page reduces the recovery composition to one static
document. This implementation choice does not establish exact-SHA owner acceptance.

[PWA operations](pwa-operations.md) documents normal waiting updates, rollback and same-URL removal.
The native lifecycle browser test uses two open tabs and a local fixture server serving the real
worker source. It rehearses failed install, waiting without draft loss, activation after all tabs
close, rollback, scoped cache cleanup and a no-op removal worker at `/sw.js`.

Automated coverage lives in `scripts/pwa-worker.spec.ts`, `tests/ui/pwa.spec.ts` and
`tests/ui/pwa-lifecycle.spec.ts`. The production-build UI tests cover manifest installability,
icon bytes, static security headers, launch authentication, account switching and browser Back,
cache contents, offline/reconnect, denied/evicted setup, deliberate installation, incompatible
Server Action failure without replay, keyboard access, axe and 390/1440 visual baselines.

Local verification on 2026-12-07 uses Node 24.15.0, pnpm 11.25.0 and the pinned Playwright
1.63.0 Noble image. All 34 focused worker tests and 11 focused browser checks pass. Four new
baselines were inspected against rendered references at 390/1440 before being saved; owner
acceptance remains separate. The working-tree frontend image builds and serves the manifest,
worker, fallback and three icon URLs with 200 responses and expected MIME/cache/CSP headers.
Worker/fallback/icon SHA-256 hashes match the source files. This local image is not the exact-head
hosted acceptance preview.

`pnpm verify` passes, including all 828 unit tests, lint, Knip, formatting, type checks and builds.
A four-worker full smoke run passed 188 checks and timed out once while opening the Nomination
menu after a live refresh; that test passes serially in 10 seconds. The PR's normal CI smoke run
must pass before acceptance. This timeout is not recorded as a successful full smoke command.

Outstanding acceptance evidence:

- Every physical device and browser/OS combination in the accepted matrix, with exact versions
  frozen before testing. No physical device or native OS installation result is claimed.
- Real provider sign-in in installed modes, restored windows, revoked/deleted accounts and private
  download/invitation/media traces on the hosted preview. Synthetic UI fixtures establish the
  worker boundary, not the full provider or real-account matrix.
- Exact pushed head hosted on preview, icons/install/update visual review, and explicit owner
  acknowledgment before issue completion. A draft PR and passing CI do not satisfy that gate.
- #81's full per-feature offline, touch/tablet/safe-area and standalone checks remain separate.
