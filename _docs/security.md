# Security

How PickFlick defends its pages, API, and data, and where each defense lives. Authentication has its
own page, [Authentication and sessions](authentication.md). The decisions behind this page are
[ADR-002](decisions/README.md#adr-002--keep-authentication-and-sessions-at-the-api-boundary),
[ADR-010](decisions/README.md#adr-010--use-better-auth-at-the-api-boundary), and
[ADR-015](decisions/README.md#adr-015--send-a-nonce-based-csp-and-security-headers-from-each-runtime).

## The short version

- The browser talks to one origin. Cloudflare and Traefik forward to the frontend, which proxies
  `/api/*` to a backend that has no public port.
- The backend decides everything: who you are, what you may do, and whether input is valid. The
  frontend never authorizes.
- Every response carries security headers, and every page runs scripts only with a per-request
  nonce.
- CI blocks leaked secrets, known high-severity vulnerabilities, and CSP violations.

## Response headers

Pages get their headers from the frontend: `proxy.ts` sets the CSP, and `next.config.ts` adds the
rest. Next.js does not add its headers to responses it proxies, so the backend sets its own in
`configureApplication`.

| Header                       | Pages                               | API                                          | What it prevents                                                                         |
| ---------------------------- | ----------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `Content-Security-Policy`    | Nonce policy (below)                | `default-src 'none'; frame-ancestors 'none'` | Injected scripts running, and other sites framing the page (clickjacking).               |
| `Strict-Transport-Security`  | `max-age=31536000`                  | Same                                         | A downgrade to plain HTTP: after one visit, the browser uses HTTPS for a year.           |
| `X-Content-Type-Options`     | `nosniff`                           | Same                                         | The browser guessing a type, such as running an uploaded image as a script.              |
| `Referrer-Policy`            | `strict-origin-when-cross-origin`   | `no-referrer`                                | Leaking full URLs (Club IDs, invitation paths) to other sites; they see only the origin. |
| `Permissions-Policy`         | Camera, microphone, geolocation off | —                                            | Any script, including a compromised one, asking for those devices.                       |
| `Cross-Origin-Opener-Policy` | `same-origin`                       | —                                            | A page PickFlick opens, or that opens PickFlick, reaching into its window.               |
| `X-Powered-By`               | Not sent                            | Not sent                                     | Advertising the framework to scanners.                                                   |

The page CSP allows:

| Directive                                                             | Meaning                                                                                                          |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `script-src 'self' 'nonce-…' 'strict-dynamic'`                        | A script runs only if it carries this request's nonce or a nonced script loaded it.                              |
| `style-src 'self' 'unsafe-inline'`                                    | Stylesheets from PickFlick plus inline `style` attributes, which React and Mantine set and a nonce cannot cover. |
| `img-src 'self' data: blob:`; `font-src 'self'`, `connect-src 'self'` | Images, fonts and API requests stay same-origin; catalog posters arrive through the API.                         |
| `frame-src https://www.youtube-nocookie.com`                          | Trailers only, in YouTube's privacy-enhanced player, which the page loads after the viewer presses Play.         |
| `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`          | No plugins, no foreign `<base>`, and forms submit only to PickFlick.                                             |
| `frame-ancestors 'none'`                                              | No site may embed PickFlick in a frame.                                                                          |

A new third-party script, image host, font, or API origin needs a change to
`buildContentSecurityPolicy()` in `apps/frontend/src/lib/security-headers.ts`, a matching test, and a
review of what the new origin can do. The Playwright suite fails on any CSP violation, and
`instrumentation-client.ts` switches off zod's `eval` probe so the policy stays clean.

HSTS has no `includeSubDomains` or `preload` yet: both are hard to undo, so they wait until every
subdomain is known to serve HTTPS.

## Cross-site requests

A forged request from another site needs the session cookie, and several layers keep it out:

- The session cookie is `SameSite=Lax` and host-only (`__Host-` in UAT and production), so the
  browser does not attach it to cross-site `POST` requests.
- Better Auth accepts sign-in requests only from `AUTH_BASE_URL` (`trustedOrigins`).
- Next.js server actions accept only `POST` and reject a request whose `Origin` differs from its
  host.
- The backend enables no cross-origin resource sharing, so other sites cannot read its responses.

## Access control

- Every backend route requires a session unless it is marked `@Public()`; the guard is global.
- Club rules are re-read from the database on every request. A Club you are not an active member of
  answers `404`, so its existence does not leak.
- App Admin grants no ordinary private Club rights. Its separate Club operations namespace checks
  ACTIVE/App Admin before returning bounded identification/usage or active-member target data.
  Transfer/delete commands recheck authority and exact typed Club name under Club/User locks,
  validate current target membership/account/entitlements, and commit changes with an immutable
  Admin receipt. Requests cannot assign app roles, create Memberships, move subscriptions or
  erase shared Session history. An App Admin outside the Club receives no Club notification.
  Deleted tombstones revoke member/invitation access while retaining audit/metadata; no physical
  media-erasure guarantee is introduced.
- The read-only Admin overview checks ACTIVE/App Admin in the database before reading any aggregate
  or probing health. Browser role/identity selectors are ignored. Its private/no-store projection
  contains counts and bounded health/freshness values only; no entity identities, provider IDs,
  private content or failure bodies. There is no Admin SSE endpoint.
- Admin User reads and status commands recheck ACTIVE/App Admin in their database transaction.
  Typed-name confirmation, ordered User locks and UUID audit receipts protect status changes and
  lost-response retries. Suspension atomically revokes all AuthSessions; a database owner-status
  trigger serializes concurrent session writes. Reinstatement restores only sign-in eligibility.
  Audit rows contain UUID references and bounded outcomes, never copied profile data or tokens;
  PostgreSQL rejects updates. Own archives omit peer UUIDs. Only AdminAuditEvent receipts follow the persisted 30/60/90-day policy and hourly cleanup.
- Shared Session URLs require current Club Membership to disclose details. Joining additionally
  requires an active Club and an open Session; operator removal blocks self-join. Responses lock
  Club → Session, affect only the caller's participant row, and never create Membership. Pending
  rows derive only from the caller's active Club Memberships and open, unanswered Sessions.
- Existing personalized Session invites require their exact target's active Membership before any preview fields or
  response IDs are returned. Invalid, expired, revoked and ineligible access all return the same
  detail-free denial. Accepting updates a SessionParticipant and never creates Membership.
  Session token material is omitted from pending rows and audit events; raw links appear only at
  creation and in the recipient link flow.

- Session progress is a polled, authenticated request that checks Club Membership each time and
  returns only a version with private/no-store caching. Revocation, expiry, suspension or departure
  denies the next poll; Movie and author visibility remain enforced by the authoritative Session
  detail projection.

- Notification list, cursors and read mutations are scoped to the authenticated recipient and
  in-app channel. Inbox projection rechecks current entity access; inaccessible or deleted targets
  reveal no entity link or copied content. The notification SSE connection rechecks its original
  session before each refresh signal and thirty-second heartbeat, terminates on revocation or identity change, and sends no
  entity payload. Redis carries only recipient UUID invalidation after database commits;
  it holds no notification content. Heartbeats never trigger inbox REST refreshes. REST responses are private/no-store; streams also disable transformation and
  proxy buffering. File and entity endpoints independently authorize every follow-up request.

Session history pagination rechecks current Club Membership for every page and rejects foreign
or nonterminal cursor IDs without revealing their records. Participant avatar reads likewise
require current Club Membership and an accepted participant matching Club and Session. Only
same-origin avatar paths reach the browser; the server downloads from exact HTTPS
`lh3.googleusercontent.com` URLs without credentials, fragments, nondefault ports or redirects.
A five-second deadline, 512 KiB streaming cap and PNG/JPEG/WebP signatures bound this adapter.
Club member avatar reads validate both path UUIDs and require the viewer's current Membership plus
the target's active Membership in the same Club. Foreign/departed targets return 404; the endpoint
reuses the same downloader and private/no-store response without exposing source URLs.
The authenticated `/account/avatar` endpoint accepts no identifiers or source URLs and reads only
the current user's private upload or stored provider image. Provider photos reuse the same bounded downloader as participant photos; uploaded objects stay private. The endpoint
returns private/no-store bytes. No third-party browser image origin is enabled. Unsupported photos fall back to initials; raw
provider URLs, addresses and image bodies are omitted from logs.

Session Rating result entries expose nullable same-origin photo paths only through the existing
rating-result visibility policy. Accepted participants with a stored image reuse the protected
participant-avatar endpoint; other historical entries receive null. The own-rating projection
includes its actual display name and nullable self-only account-avatar path. These fields do not
expose source URLs, hidden peer responses or new image permissions.

Current Club During/After flags govern author, named Selection and individual-rating visibility
for all existing/new Sessions and every role. During individual score disclosure also requires
the viewer's own submitted response, and After starts only at Completed. Cancelled Sessions reveal
no new-policy peer scores. Retained Session visibility snapshots do not override current settings.
Authorized closed Selection matrices read frozen inputs, while imported missing cells remain
unknown. Club rating averages and received counts remain available to authorized Club members
independently of individual-rating flags or their own submission. Session `results.entries` is
null when peer responses are hidden; their scores, comments, identities and photo paths are omitted.
Hub/analytics and average-derived awards may use aggregate scores. Hidden named Selection results
still mask dependent private achievements and their notification producers/resolvers.

See [Authentication and sessions](authentication.md#authorizing-a-request) for the flow.

## Input and output

- Every request body, query, and form value is parsed with a zod schema from
  `@pickflick/contracts` at the boundary (`ZodValidationPipe`); strict objects reject unknown
  fields.
- JSON and form bodies are capped at 100 KB. Club avatars accept only PNG, JPEG, or WebP up to
  512 KiB, and the service checks that the file's first bytes match the declared type before
  storing it.
- React escapes rendered text; nothing renders user input as HTML.

Notification delivery callbacks at `POST /api/webhooks/resend` are public to Resend, with raw-body
signature verification through its SDK before parsing provider data. Missing, invalid, stale or
modified signatures fail. Persisted receipt IDs make replayed callbacks idempotent. Only provider
IDs or signed notification tags matching a stored recipient-address hash can change delivery state.
Logs redact the signature header and omit provider messages, addresses and email bodies. Email jobs
persist typed source references and request/address hashes, never rendered content or invitation tokens.

Local live email requires an explicit recipient allowlist and Notification creation cutoff. The
worker leaves older or out-of-scope deliveries untouched and skips operator alerts; the shared
Resend adapter also rejects out-of-scope direct sends. Only local may omit the webhook secret,
and an unconfigured callback endpoint still refuses requests. See [local verification](email-delivery.md#verify-real-email-locally).

## Personal ratings CSV

Personal ratings CSV uploads use a separate raw `text/csv` parser capped at 512 KiB; JSON limits
stay unchanged. The format permits at most 1,000 records and 2,048 characters per decoded cell.
Strict version, canonical Movie UUID and score validation prevents executable machine fields.
Unescaped formula-like names are rejected; exports quote cells and prefix dangerous names with
an apostrophe, including after whitespace/control characters. Preview renders escaped text and
uses catalog names. Any invalid record blocks all writes, and persistence commits atomically.
The session supplies ownership, query selectors are rejected, and exports expose only the caller's
current ratings with private/no-store caching and no retained files or public URLs. See
[Personal ratings CSV](ratings-csv.md).

## Personal data archives

Archive requests, statuses, link issuance and downloads require the requesting user's active
session and account. Each private artifact uses an opaque tracked attempt key; the API never
exposes object keys or public storage URLs. HMAC-signed application links are bound to the job and
user for at most five minutes within the fixed seven-day archive window. Downloads recheck active
ownership and both deadlines after storage reads. Expiry denies downloads even during cleanup
outages. Explicit field selections exclude credentials, peer identities/responses and shared JSON
snapshots. Logs record fixed reasons and opaque job IDs without exception text or archive contents.
See the [exact inventory and operations](gdpr-archives.md); legal/privacy sign-off remains separate.

## Account deletion

Deletion uses a prepared intent and a new same-account OAuth session, followed by strict typed
confirmation. Server time, original session ID, new-session creation/expiry and user identity are
checked inside the acceptance transaction. The transaction revokes all sessions and provider
links and makes the account ANONYMIZED, so subsequent API, file, archive and SSE checks deny access.
Private-write triggers serialize against the User and prevent an in-flight request from restoring
Library, auth, membership, notification or personal award data after deletion. Profile/avatar
writes require ACTIVE; accepted deletion seals the profile against late provider writes. A fresh registration gets a new identity without access to old history.

Durable deletion intent tracks private files until storage deletion succeeds; errors retain fixed
failure reasons and retry without logging content or provider exceptions. Shared history and
comment text remain with profile attribution removed. Retained technical references, identifying
free text, already dispatched mail and backups require separate privacy handling; this workflow
does not establish irreversible legal anonymization. See [deletion evidence](phase-19-account-deletion.md).

## Personal profile and avatars

Account profile and Appearance endpoints take identity only from the authenticated session. Strict
schemas reject peer selectors, email/provider changes and essential film-column hiding. Appearance
is personal presentation; it does not change Club visibility policy or historical snapshots.

Personal avatar writes accept PNG, JPEG or WebP up to 512 KiB, with MIME/signature checks before
storage. Sharp then limits decoded input to 16,777,216 pixels, applies orientation, resizes within
512 × 512 without enlarging, and creates a static WebP without source metadata. Corrupt content
and decompression-heavy images are rejected before storage. Opaque objects are registered before upload and served through the self-only
account endpoint, never a public object URL. Replacement/removal serialize User pointer changes.
Cleanup rechecks references under an object-row lock; failed deletion keeps a durable tracking row
for a bounded retry sweep. The browser receives an opaque revision hash, never an object key.

## Abuse limits

`@nestjs/throttler` allows 120 requests a minute per client, 5 Contact messages per 10 minutes, and
600 Session progress or notification inbox checks a minute, because every open product page checks
for updates and a watch party often
shares one address.
Better Auth allows 60 requests a minute on its routes and 10 for social sign-in. The backend finds
the client address by trusting exactly two proxy hops (the frontend rewrite and the Cloudflare
entry), so a client cannot spoof it with its own `X-Forwarded-For`.

## Secrets

- Runtime secrets live in GitHub environment secrets and Dokploy, never in the repository.
  `.env.example` holds synthetic values only.
- Startup validation rejects a missing or malformed variable and names only the variable, never
  its value.
- Logs redact cookies, `Authorization`, and `Set-Cookie`, and never record message bodies.
- gitleaks scans staged changes in the pre-commit hook and the full history in CI.

## Dependencies and supply chain

- CI runs `pnpm security:audit` in the independent **Dependency security** job, required by the
  Delivery gate on every event; local `pnpm verify` runs it too. The wrapper runs
  `pnpm audit --prod --audit-level high --json`, preserves its raw output and errors, and rejects
  high/critical production advisories except an exact, owner-approved, unexpired exception in
  [`scripts/security-audit-exceptions.json`](../scripts/security-audit-exceptions.json).
  Malformed audit evidence, inconsistent vulnerability counts, subprocess failures and expired
  exceptions block delivery. Development-only advisories stay visible through Dependabot and
  `pnpm audit` without blocking delivery.
- Dependabot opens weekly grouped updates for npm packages and GitHub Actions, skipping releases
  younger than a week.
- Prefer narrow lockfile updates within the parent's declared range for transitive fixes. When that
  range cannot accept a fix, `overrides` in `pnpm-workspace.yaml` pins a reviewed compatible version
  until the parent catches up.
- The Dockerfile pins its base images by digest, and every install uses the locked
  `pnpm-lock.yaml`.

On 2026-12-01, [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
identified Windows batch-file command injection in `cross-spawn@7.0.6`. The lockfile resolves
the published fix, `7.1.0`, within the existing `foreground-child` and ESLint dependency ranges.
Its Node requirement and dependencies are unchanged. No override or audit exception is added.

On 2026-12-05, [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)
reports a Windows command-detection bypass affecting `cross-spawn@7.1.0`. The lockfile resolves
the published `7.1.1` patch within both consumers' existing `^7.0.6` ranges. Its Node requirement
and dependencies are unchanged; no override or audit-policy change is needed.

On 2026-10-06, the official GitHub advisories and npm registry confirmed patched releases for
`source-map-js` (`GHSA-68fv-2mgg-jv7q`, 1.2.2), `proxy-addr` (`GHSA-jqcg-44mw-7w3h`, 2.0.8),
and `sharp` (`GHSA-wq5f-xc86-pv6w`, 0.35.5). The lockfile resolves those versions within existing
parent ranges, including sharp's matching optional native packages; no new override or exception
is used.

On 2026-10-09, the [GitHub advisory](https://github.com/advisories/GHSA-cjq9-62q9-8jv4)
and npm registry confirmed `next@16.3.8` fixes Image Optimization SSRF. The frontend pins that
patch release, including its matching environment and SWC packages in the lockfile. Its Node and
peer requirements remain compatible with the installed stack. The app configures no
`images.remotePatterns`, so the advisory's exposure condition is absent; the production audit
still requires the fixed version.

On 2026-10-23, the [GitHub advisory](https://github.com/advisories/GHSA-2464-fhr4-w9xw) and two
related Next.js advisories (critical remote code execution and a high App Router denial of service)
covered `next` 16.0.0 to 16.4.0. The frontend pins `next@16.4.2`, which the production audit
accepts; `better-auth` resolves the same release.

On 2026-10-24, the [GitHub advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) and
npm registry confirmed `zod@4.6.6` fixes the constrained-collection memory exhaustion reported
by PR #186's dependency audit. The shared catalog and all lockfile references use that patch,
within existing consumer ranges. No override or audit exception is needed.

On 2026-10-24, PR #186's next dependency audit reported denial-of-service advisories in
[body-parser](https://github.com/advisories/GHSA-27r3-jxmh-p828) and
[Multer](https://github.com/advisories/GHSA-q7qp-rjg7-q26m). The npm registry and upstream releases
confirm fixes in `body-parser@2.4.0` and `multer@2.5.0`. The lockfile updates body-parser within
Express 5.2.1's declared range, including its required `qs@6.16.1`. Nest's Express adapter pins
Multer 2.4.0, so an override scoped to `@nestjs/platform-express@12.1.0>multer` selects 2.5.0,
which retains the same dependencies and Node requirement. Remove that override when the adapter
includes a fixed version. Application parser settings and the audit policy are unchanged.

On 2026-10-27, the official GitHub advisories
[GHSA-965c-763c-88jm](https://github.com/advisories/GHSA-965c-763c-88jm) (critical OAuth state
sign-in bypass) and [GHSA-r4xp-prcw-77qf](https://github.com/advisories/GHSA-r4xp-prcw-77qf)
(high OAuth Proxy sign-in bypass), together with the npm registry, confirmed `better-auth@1.7.7`
as the first patched release. The shared client/server catalog, direct Prisma adapter, and
versioned Better Auth core, adapters and telemetry resolve to 1.7.7. Authentication configuration,
endpoint restrictions and the production high/critical audit gate are unchanged; no exception
or override is added. Database-backed OAuth state now uses the `auth-state:` namespace. A sign-in
started before the upgrade may need to be restarted after rollout; persisted sessions are unchanged.

On 2026-11-18, the official GitHub advisories `GHSA-mfr8-8qww-v76h` and
`GHSA-vc7v-qv4w-wrv8` confirmed Next.js 16.4.5 as the first patched release for two moderate
cache-disclosure vulnerabilities. The frontend and Better Auth peer resolution use 16.4.5 with
matching Next environment/SWC packages. Full local `pnpm verify` passes; no Next exception or
security-upgrade nudge suppression is used.

For [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw),
`@prisma/config@7.10.0` pins vulnerable `effect@3.20.0`. A parent-specific override resolves
`effect@3.22.1`, the first patched release, without changing Prisma or adding an audit exception.
Remove the override when Prisma's config package accepts a patched Effect version.

### Temporary accepted risk: picomatch ReDoS

Alex approved an **unpatched**, 30-day exception on 2026-11-18 for
[`GHSA-fc5q-39xc-vjpf`](https://github.com/advisories/GHSA-fc5q-39xc-vjpf), severity **high**,
package `picomatch`, exact version **4.0.7**. The approval window is
**2026-11-18T13:50:54Z <= current UTC time < 2026-12-18T13:50:54Z**. The machine-readable
exception is in `scripts/security-audit-exceptions.json`; each accepted audit emits a warning with
its identity and expiry. The exception does not authorize other versions, advisories or a critical
severity reclassification.

The official advisory and npm registry had no patched release at review time. Production audit paths
include Better Auth's optional Vitest peer and Next's Sass peer through `@parcel/watcher`.
A crafted repeated-extglob pattern can cause excessive regular-expression backtracking and block
Node.js's event loop. No library patch is applied, and absence of an exploitable production input
path or exclusion from production images has **not** been established. A successful check means
this specific risk was accepted, not that the dependency was fixed or all vulnerabilities removed.
Vitest and Sass remain installed for development; no dependency graph override is used.

At expiry, the check fails until the exception is removed after remediation or the owner explicitly
approves a new review window. It does not automatically extend or change the package manager's
advisory data. Recheck the advisory and registry before expiry; prefer a compatible published fix,
then remove the exception and verify the raw audit, affected tests and production packaging.
If the finding disappears earlier, remove this exception rather than keeping an obsolete acceptance.
The complete raw audit JSON and stderr remain in the check log; other high/critical findings and audit
transport/schema errors still block delivery. No reminder or upstream monitor is scheduled by this file.

### Retired braces mitigation

`braces@3.0.3` (`GHSA-vfj7-8cjw-p6xm`, no upstream fix) is reachable only through development
tools (Stylelint, ESLint presets and nodemon) that expand repository-owned glob patterns. The local
patch, its hash-verifying audit wrapper and the time-boxed exception were removed in #172 when the
gate moved to production dependencies, by owner decision. Never expose glob expansion to untrusted
runtime input without separate input and resource bounds.

`@pickflick/config` now contains environment validation and TypeScript presets, with only zod as a
runtime dependency. `@pickflick/eslint-config` is a root dev-only workspace dependency; all ESLint
plugins live in its devDependencies and resolve from that package during development. Production
backend deploy/prune does not include that package or its plugins. This separation reduces accidental
runtime tool inclusion; it does not replace full-workspace audit or claim every production dependency
is vulnerability-free.

## Billing

Billing actions require the authenticated account and reject Customer, Subscription, price and
redirect selectors from the browser. The server serializes checkout, period-end cancellation/resumption and account deletion on the
User row. Paid status comes from the configured offer and provider invoice period; success/cancel
query parameters never grant access. Provider URLs are restricted to HTTPS Stripe/Link domains.
Invoice pagination checks cursor ownership before requesting the next page. Responses use private,
no-store caching. SDK failures become bounded reason codes without provider bodies or credentials.

The sandbox key stays in the backend environment. No browser SDK, external script, card form or
CSP exception is added. Deletion first closes checkout and cancels billing; provider failure retains
a durable retry without restoring account access. Stripe webhook verification uses raw request bytes,
the environment-specific signing secret, a five-minute timestamp tolerance and the pinned API version.
Invalid signatures cannot insert ledger records. The signature header is redacted from HTTP logs;
payloads and provider error bodies are not persisted. The public route acknowledges only after the
unique event receipt is stored. Workers fetch current provider truth and commit projection, audit and
notification effects together; retries and reordered events cannot incrementally grant paid access.
Sandbox registration and real signed-delivery evidence remain open under #72. Club access uses
the Admin's stored subscription and paid-through expiry, independent of browser state. Choosing
a Free Club requires active administration and serializes with new-work checks; it never grants
membership, extra seats or automatic reactivation. See the [billing boundary](../ARCHITECTURE.md#billing-boundary-partial).

## Infrastructure

- Only the frontend has public application routing; application Compose publishes no host ports.
  Backend and worker retain Dokploy's shared network for existing external connections. Managed
  PostgreSQL and MinIO must keep their data ports private; the shared network is not cross-project
  isolation.
- Signal-only Redis attaches exclusively to the project-scoped, `internal: true`
  `notification-signals` network, shared only with backend and worker. It has no published port,
  route or configured persistent volume, and never joins `dokploy-network`. This isolates the
  unauthenticated broker from other projects on that shared network, not from the Docker host
  administrator or a compromised backend/worker.
- Dokploy is protected by Cloudflare Access; automation reaches it with a service token.
- Production promotion is off until the owner enables it (`PRODUCTION_DEPLOY_ENABLED`).

See [UAT operations](uat-operations.md) and [production operations](production-operations.md).

## PWA cache boundary

The native `/sw.js` worker caches only the public, anonymous `/pwa/offline-v1.html` document.
Non-GET requests, API/auth/download requests, RSC/prefetch, private media and application assets
have no worker caching or replay path. Navigations use the original network request and preserve
HTTP errors; only a network rejection selects the generic fallback. Cached content includes no
User identifier or reflected URL. Private HTTP no-store policy still applies independently.

Application CSP explicitly allows `worker-src 'self'` and retains its nonce-based scripts.
The proxy excludes the exact worker/manifest URLs and `/pwa/` static assets from page nonce handling.
The worker has its own script/connect policy and no-store header; the offline document has
`default-src 'none'`, inline styles only, no executable scripts, no-referrer, and noindex metadata.
Installation rejects an unsuccessful, redirected or non-HTML offline response before cache writes.
See [PWA operations](pwa-operations.md) for scoped cleanup and same-URL repair.

## Not built yet

- Error telemetry and alerts on security-relevant failures.
- Broader retention enforcement and deletion reapplication after a backup restore.
- HSTS `includeSubDomains` and `preload`.
- Apple Sign In activation; its gated adapter exists and stays off until the owner approves it.
- Broad abandoned catalog/object cleanup under #87; personal avatar retry cleanup is implemented by #65.
- Owner confirmation of repository-level Dependabot security-update enablement before release readiness;
  the committed weekly-update configuration does not prove that account setting.

## Club invitation links

Club invitation tokens contain 32 random bytes; new links expire after 12 hours. Existing links
retain their stored expiry, and legacy personalized Session tokens keep their seven-day lifetime. The API stores only a
SHA-256 digest; it returns the token once to the authorized Admin or Moderator creating the link.
Preview and response require authentication, validate the optional recipient, and reveal no Club
data for unsafe states. Accept, decline, and revoke serialize on the Club row; acceptance checks
member capacity and writes the Membership, audit event, and invitation response atomically.

Tokens travel in POST bodies to fixed API paths. HTTP logging omits request URLs, referrers, and
redirect locations as well as authentication headers. Invitation pages send `no-referrer`, private
no-store responses, and noindex metadata. The UI holds a newly created link in component state for
copying; it never persists it in browser storage. Recent-invitation API responses contain no token
or digest. Better Auth's short-lived OAuth state retains the allowlisted return path during sign-in;
provider log messages and error arguments are omitted to keep that path out of logs.

Club form Back links reuse the same canonical internal-path allowlist for their `returnTo` query.
External or invalid values do not become navigation targets; they retain the existing safe fallback.

Nomination's Watchlist suggestions read only rows for the authenticated viewer's User ID and
are included only for that viewer's eligible submission flow. Peer nomination/author visibility
still follows the Session snapshot; suggestions never query another member's private Watchlist.

## Catalog media and outbound links

The backend downloads displayed posters from the five validated provider hosts into private
S3-compatible storage. Downloads reject redirects, stop after five seconds or 5 MiB, and accept
only PNG, JPEG and WebP signatures. Source URLs remain in internal catalog caches; API responses
contain opaque same-origin `/api/movies/images/:key` paths for detail posters. Search returns lazy
`/api/movies/:movieId/poster` URLs, resolving the configured validated details cache first, then validated private search caches
for the active source and redirecting to an ingested same-origin image. Search JSON never waits for downloads;
its image endpoint makes no provider metadata requests. Detail backdrops and cast portraits remain
null. The authenticated image endpoint
serves stored bytes through the existing frontend API rewrite. CSP limits images to self, data
and blob sources. Missing or failed downloads become text placeholders; storage errors propagate.
Provider text is escaped by React. Provider records are validated once, when the backend ingests
them; the web app trusts the API's contract types and does not re-validate its responses.
Yandex mirror URLs under `/get-kinopoisk-image/` normalize to the existing canonical
`avatars.mds.yandex.net` host before the full image URL validation. No new host is allowlisted.
Other unsupported optional PoiskKino image URLs are omitted before caching or image ingestion, so the
existing placeholder is shown without rejecting the Movie. The media host allowlist is unchanged.

Before playback, trailer previews load through the authenticated same-origin
`/api/movies/:movieId/trailers/:videoId/thumbnail` endpoint. The backend validates both parameters
and checks that the ID belongs to the Movie's cached trailers. It constructs one fixed
`https://i.ytimg.com/vi/<id>/hqdefault.jpg` URL without forwarding browser credentials or headers.
Downloads reuse the five-second, 5 MiB, no-redirect and raster-signature checks and private image
storage. The endpoint makes no catalog metadata calls. Browser image CSP remains unchanged.

Trailers play in YouTube's privacy-enhanced player: the page loads
`https://www.youtube-nocookie.com/embed/<id>` only after the viewer presses Play, from a video ID the
trailer contract has already validated, and the CSP allows that one frame origin. The backend
builds `links.imdb`, `links.kinopoisk` (a PoiskKino ID is the Kinopoisk film ID) and
`links.letterboxd` (from the IMDb, else the TMDB, ID) from stored validated identifiers; details
responses expose no external identifiers. Wikipedia links explicitly search an encoded title on the
fixed English Wikipedia origin; they do not assert a verified article correspondence. External detail
links use `noopener noreferrer`. Third-party scripts and API connections remain disallowed.

## Application operational controls

App Admin settings commands require current ACTIVE/App Admin authority, a strict typed body,
exact confirmation, expected revision and a UUID audit receipt. Before/after values and changes
commit together; failed auditing rolls back the setting. Database triggers serialize account
registration and new session inserts with maintenance changes. Existing sessions remain usable
during maintenance; suspension still revokes them. Verified email remains mandatory at registration.

Only AdminAuditEvent rows strictly older than the configured 30/60/90-day cutoff are purged,
in bounded hourly batches. This ends their retry-receipt guarantee; no other history or audit
policy changes. The worker stores a last-success timestamp and count, while failures remain
visible through logs and a stale timestamp/backlog. Legal/privacy approval remains separate.
