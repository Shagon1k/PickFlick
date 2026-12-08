# PickFlick — Architecture

> How the system is built and where it is going. Product scope lives in [ROADMAP.md](ROADMAP.md),
> UX in [DESIGN.md](DESIGN.md), and decision rationale in the [ADR registry](_docs/decisions/README.md).
> Code and deployed configuration are the final word on current state.

| Owner     | Last reviewed | Verified against                                                                    |
| --------- | ------------- | ----------------------------------------------------------------------------------- |
| Developer | 2026-10-23    | Current Club-to-winner code, migrations 1–28, ADR-001–ADR-018 and Phase 12 evidence |

**States:** `Active` — implemented and verified; `Partial` — some exists, the gap is named;
`Proposed` — accepted direction, not built. An accepted ADR does not make anything `Active`.

## 1. System overview

PickFlick coordinates private Club movie nights and keeps shared and personal film history.

- **Actors:** registered User, Club Admin/Moderator/Member, App Admin, external providers.
- **Constraints:** registered members only; one blocking Session per Club; idempotent automatic
  transitions; personal data under GDPR; a bespoke responsive UI; early-stage scale and budget.
- **Non-goals:** microservices, event sourcing, anonymous access, dedicated search, offline
  conflict resolution, multi-region runtime, AI inference.

```mermaid
flowchart LR
  User["Registered User / App Admin"] --> Frontend["frontend (Next.js)"]
  Frontend --> API["backend (NestJS)"]
  API --> DB["PostgreSQL"]
  API <--> Redis["Redis notification invalidation"]
  Worker --> Redis
  API --> Objects["S3-compatible storage"]
  API --> OAuth["Google / Apple"]
  API --> Email["Resend"]
  EmailWorker["Email worker"] --> DB
  EmailWorker --> Email
  Email -->|signed webhook| API
  API --> Catalog["PoiskKino + TheTVDB / TMDB"]
  Worker["Deadline and Club inactivity worker"] --> DB
  API --> Stripe["Stripe Managed Payments (sandbox adapter)"]
```

| Concern    | Direction                                                                                  | State                                                                                                                                     | ADR               |
| ---------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Shape      | pnpm monorepo, frontend, backend, deadline and email workers plus a one-shot release job.  | Active                                                                                                                                    | ADR-014           |
| Frontend   | Next.js App Router, server components and server actions, UI kit on unstyled Mantine.      | Partial — public/auth, Clubs, catalog and Session flows through Session Rating and completion; later product routes Proposed              | ADR-013           |
| Backend    | NestJS feature modules, zod-validated REST, Better Auth database sessions.                 | Partial — auth, Clubs, Contact, health, catalog and Sessions through Session Rating and completion; later modules Proposed                | ADR-002, 010, 011 |
| Validation | zod request schemas in `@pickflick/contracts`, shared by backend and forms.                | Active                                                                                                                                    | ADR-012           |
| Data       | PostgreSQL through reviewed Prisma migrations; SQL constraints for invariants.             | Partial — identity, Clubs, catalog, Session roster, Nomination, Selection and durable result/notification intent; later entities Proposed | ADR-003           |
| Objects    | S3-compatible storage for avatars, catalog images and exports.                             | Active — private Club/personal avatars, catalog images and expiring personal archives                                                     | —                 |
| Background | Session deadlines and Club activity polled by the existing worker; no queue dependency.    | Active                                                                                                                                    | ADR-018           |
| Real-time  | Session progress polls every five seconds; notification changes use Redis Pub/Sub and SSE. | Active                                                                                                                                    | —                 |
| Delivery   | Dokploy UAT and production, source-built Compose, UAT-proven SemVer promotion.             | Partial — repository-verified; live production not provisioned                                                                            | ADR-007, 008      |

## 2. Repository

```text
apps/
  frontend/   Next.js routes, UI kit, server-side API client
  backend/    NestJS REST API, Better Auth, feature modules, deadline and email worker entrypoints
packages/
  contracts/  zod request schemas and response interfaces shared by both apps
  database/   Prisma schema, migrations, client, fixtures, seed/reset CLIs
  config/     environment schema and TypeScript presets
  eslint-config/ dev-only ESLint presets and plugins
assets/brand/ production brand imagery (imported as #brand/…)
tests/        Playwright: ui (local build + typed mock API), journeys (real API) and uat (deployed smoke)
_docs/        guides, decisions, design prototypes
```

A package exists only while something consumes it. When a second entrypoint needs server-side
domain code, extract a focused package instead of importing one app from another.

### Backend

`AppModule` composes infrastructure and feature modules. Runtime environment, `PrismaService`, and
storage come from global modules; feature modules are non-global and export only what another
module uses. A global `AuthGuard` protects every route unless it is marked `@Public()`.

| Module                  | Owns                                                                                                                                                                                | State                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| account                 | Own profile, read-only provider/email projection, personal Appearance and private avatar lifecycle.                                                                                 | Implemented locally; hosted acceptance pending                                                |
| data-exports            | Durable own-data archive jobs, manifest, private attempt objects, signed authenticated downloads and expiry cleanup.                                                                | Active — engineering verified; legal/privacy checkpoints remain separate                      |
| auth                    | Better Auth (Google, Apple behind a gate), database sessions, suspension, App roles.                                                                                                | Partial — Apple not activated                                                                 |
| clubs                   | Club creation, Hub projection, members, settings, avatar, roles, removal, archive/reactivate, inactivity reconciliation, leave, delete, audit.                                      | Active                                                                                        |
| contact                 | `POST /contact`, rate-limited, sent directly through the email module.                                                                                                              | Active                                                                                        |
| email                   | Resend client; a logging stub when delivery is disabled.                                                                                                                            | Active                                                                                        |
| storage                 | S3 put/get/delete/ping (AWS SDK).                                                                                                                                                   | Active                                                                                        |
| health                  | `/health/live` (revision) and `/health/ready` (database, object storage).                                                                                                           | Active                                                                                        |
| movies                  | Configurable catalog adapters, canonical UUID/external-ID resolution, one cached projection per search and Movie, and explicit failure states.                                      | Partial — authenticated search/details and stored catalog images; refresh worker pending      |
| sessions                | Live and past Session creation, detail, versioned edits, cancellation, member-only self-join and shared links, roster, nominations, personal suggestions, early closure, and audit. | Active — Nomination, Selection, Watching, Session Rating, completion and partial past imports |
| library                 | My Library: Personal Ratings (`personal-rating/`), the Watchlist (`watchlist/`), and searchable, paginated views of both.                                                           | Active                                                                                        |
| achievements            | Versioned Club/personal definitions, computed progress and immutable earned evidence.                                                                                               | Partial — hosted visual acceptance remains open                                               |
| notifications           | Durable per-recipient events and their write transactions (root), `preferences/`, `inbox/` (projection, read state, refresh stream) and `email-delivery/`.                          | Implemented inbox, Redis invalidation and email dispatcher; provider acceptance gates open    |
| billing                 | Own checkout, portal, subscription projection, invoice history, signed webhook ledger, reconciliation and account-deletion cancellation.                                            | Implemented locally; sandbox and hosted acceptance pending                                    |
| administration          | `admin` module: protected overview, bounded User/Club search, audited status/ownership/deletion commands and atomic session revocation.                                             | Active — locally verified; exact-head hosted owner acceptance tracked in Phase 21             |
| Privacy, Administration | Later operations follow the Roadmap phases.                                                                                                                                         | Proposed                                                                                      |

Copy `apps/backend/src/modules/contact` for a new module; [apps/backend/AGENTS.md](apps/backend/AGENTS.md)
holds the conventions.

### Frontend

Route groups `(marketing)`, `(auth)`, `(product)`, and `(internal)` hold the routes; a route keeps
its `page.module.scss`, `actions.ts`, and `_components/`. `src/components/ui/<Name>/` is the UI kit.
Server code calls the backend only through `src/api/<area>.server.ts`, which forwards the session cookie
and client address. Forms use `@mantine/form` and call server actions that return typed results and recovery feedback.
[apps/frontend/AGENTS.md](apps/frontend/AGENTS.md) holds the conventions.

### Personal Settings

The product route layout loads `GET /account` into a shared account context. User-owned appearance
JSON is validated through the shared contract and applied through ColorReveal, film-media markers,
spacing tokens and a common film-table column control. The API derives every read/write identity
from the session and rejects account selectors. Profile updates change only display name and the
English locale. Email and provider identities are projected read-only; credentials, object keys
and provider source URLs never enter the profile response.

`PUT /account/avatar` receives bounded image bytes through the existing raw parser; browser uploads
do not write directly to S3. `AccountAvatarObject` records each opaque key before storage. A User
row lock serializes pointer replacement/removal; object-row locks protect attachment from cleanup.
Replaced objects and failed attachments are removed immediately. Failed deletion retains a tracking
row. Each running API process checks at ten-minute intervals, taking up to 100 unreferenced objects
older than one hour. Storage deletion precedes tracking-row removal, and reference checks preserve
live objects. This personal-avatar cleanup is separate from broader release retention work.
The self-only avatar endpoint returns private/no-store bytes with an opaque revision for browser
refresh. Existing Club/member/participant provider-image projections keep their permissions.
The backend directly depends on the already-locked `sharp@0.35.5`: limit decoded input to 16,777,216
pixels, apply orientation, resize within 512 × 512 without enlarging, and encode a fresh static
WebP without source metadata. Corrupt or oversized decoded content is rejected before storage.

### How a request flows

Settings privacy tools reuse the existing `data-exports` REST module. Contract-validated server
actions request jobs, read status and issue authenticated download links through server-only API
adapters. The accepted job UUID is retained in the Settings page address for status recovery;
the backend rechecks session ownership independently of that reference. A browser API adapter
fetches the signed same-origin binary download, checks failures and creates a temporary Blob
download; archive bytes do not travel through server-action payloads. Status refresh is manual.
No new persistence, worker, environment variable or export field is introduced. See
[archive API and boundaries](_docs/gdpr-archives.md) and [surface evidence](_docs/phase-19-privacy-surfaces.md).

```mermaid
sequenceDiagram
  actor Browser
  participant N as frontend (Next.js server)
  participant A as backend (NestJS)
  participant DB as PostgreSQL

  Browser->>N: Submit a form (server action)
  N->>N: Validate with the shared zod schema
  N->>A: requestApi() with cookie and client address
  A->>A: ThrottlerGuard, then AuthGuard resolves the session
  A->>A: ZodValidationPipe validates the body again
  A->>DB: Service reads and writes through PrismaService
  A-->>N: JSON, or the error envelope
  N-->>Browser: Typed action result rendered by the form
```

Pages read data the same way: a server component calls `src/api/<area>.server.ts` during render.
The browser uses same-origin auth (`/api/auth/*`) and authenticated catalog-image paths through
the frontend proxy. Feature reads and mutations use server components/actions. A browser action
may POST to the current Club page even when it performs Movie search; the Next.js server then
calls the backend Movie endpoint. [Add a feature end to end](_docs/adding-a-feature.md) walks through each layer.

### PWA boundary

[#79's accepted ADR-023](_docs/decisions/README.md#adr-023--use-a-native-service-worker-with-an-anonymous-offline-fallback)
uses a native service worker for an anonymous static offline fallback only. Application HTML,
RSC, API data, private media and mutations have no service-worker cache or replay path. The
existing request-specific CSP and deployment identifier remain the application boundaries.
The #80 implementation registers `/sw.js` after page load in production builds, including previews,
and packages `public/` with standalone output. Only `/pwa/offline-v1.html` enters the versioned
`pickflick-pwa-v1` cache. A failed installation leaves the previous worker active; activation removes
only older PickFlick caches. Native waiting activation requires closing all tabs/app windows.
The generated manifest uses `/app` for stable identity and launch, the existing brand icon variants
and standalone display. Launch retains the existing session and Club authorization checks.
See [PWA operations](_docs/pwa-operations.md) for release, rollback and same-URL removal, and the
[phase reference](_docs/phase-22-pwa.md) for remaining device and hosted acceptance gates.

## 3. Data

| Store                 | Holds                                                                                  | State                                                                           |
| --------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| PostgreSQL            | All domain state, sessions, audit.                                                     | Active for local/CI/UAT; production provisioning remains separate under #94     |
| S3-compatible storage | Club/personal avatars, catalog images and expiring archives under private opaque keys. | Active — archives are served through signed authenticated application downloads |
| Bundled assets        | Brand imagery, versioned with the frontend build.                                      | Active                                                                          |

The schema (`packages/database/prisma/schema.prisma` and its reviewed migrations) holds `User`,
`AccountAvatarObject`, `ProviderAccount`, `AuthSession`, `AuthVerification`, `AuthRateLimit`, `Club`, `Membership`,
`ClubAuditEvent`, `ClubInactivityDecision`, `ClubInvite`, `Session`, `SessionParticipant`, `Nomination`,
`SelectionBallot`, `SelectionScore`, `SessionRating`, `NominationDeadlineDecision`,
`SessionProgressEvent`, `Movie`, `MovieExternalId`, `MovieDetailsCache`, `MovieSearchCache`,
`PersonalMovieRating`, `WatchlistItem`, `AchievementAward`, `Notification`, `NotificationPreference`
and `NotificationEmailDelivery`, plus `Subscription` and `BillingAuditEvent`. Database-enforced invariants:

- one active Membership per User and Club, and at most one active Admin per Club;
- at most one Nomination/Selection/Watching Session per Club;
- one Nomination per participant with same-Session linkage;
- one SelectionBallot per participant and one SelectionScore per ballot/nomination, with
  same-Session foreign keys and integer scores bounded by 0–10;
- immutable Selection eligibility, saved result snapshots and selected Movies;
- Club score scale bounds and lifecycle consistency;
- unique invitation token digests, expiry order, and consistent response attribution.

Club invitations store only a SHA-256 digest of 32 random bytes. A raw token is returned once at
creation and sent back only in POST bodies. Admin/Moderator creation and revocation are
membership-scoped. Acceptance locks the Club row before re-checking expiry, revocation, target,
Club lifecycle, current Membership, and member limit; the Membership, audit event, and invitation
response commit together. Historical departed Memberships remain intact. New Club links expire after 12 hours and can be accepted or declined once; older links retain
their stored expiry. Unsafe states omit Club data; preview is available
only to authenticated Users. The invitation page and API responses are private and uncached.
Manager lists include the 20 most recent records and every live pending invitation, so older links
remain reachable for revocation. The creation action preserves its returned token if a subsequent
list refresh fails; the UI shows the link and a separate refresh warning.
A consumed Club invitation returns `used` instead of `invalid`; both responses omit Club details.

The reusable Session link is its canonical `/sessions/:sessionId` URL. Any active Club member may
read it and call `POST /sessions/:sessionId/participation` with `accept` or `decline`; this never creates
Club Membership. Club → Session locks serialize participation, phase completion and audit writes.
Repeated acceptance is idempotent; accepted participants use typed Leave instead of Decline, and
operator-removed participants cannot self-join. The roster projects `canJoin` from the same current
membership, lifecycle, phase and participant rules. Historical Memberships are matched by User
to prevent a second participation after rejoining. Rating Sessions scheduled before the caller's
current Membership began reject joining and rating. No new token table or migration is required.
`GET /session-invitations/pending` derives unanswered invitations from open Club Sessions and uses
Session IDs for their decisions. These rows have no separate expiry; closed Sessions disappear.

Club members join or decline a Session from the Session itself; personal Session invitation links
were removed in Phase 18, and migration `20261106000200_drop_session_invites` dropped their table
before launch. One rule governs Session roster removal: an Admin or Moderator in an active Club
that has an Admin and is within its member limit; accepted participants can leave open Sessions,
including in archived Clubs. Roster changes lock Club → Session before writing. Roster projections
use a repeatable-read snapshot. Club departure updates open Session participants in its membership
transaction, preserving completed history. Migration 16 adds five Session invitation/participant audit actions without
changing existing data. The current workflow also evaluates Nomination/Selection completion
after roster changes; deadline processing is described below.

The eleventh migration adds `MEMBERSHIP_REMOVED` to the audit enum. `POST
/clubs/:clubId/members/:membershipId/remove` validates typed `REMOVE` confirmation, locks the Club,
and re-reads actor and target roles. Admins remove non-Admins; Moderators remove Members. Self-removal
uses Leave Club. A repeated removal creates no extra event. Leave and role changes share the Club lock
with invitations and lifecycle writes; the historical Membership and Session rows remain intact.

`GET /club-invitations/pending` returns only eligible, recipient-targeted invitations in a
repeatable-read snapshot. Responses contain IDs and minimal preview fields, without tokens or digests.
`POST /club-invitations/:inviteId/respond` resolves the invitation only for its target User and shares
the token response's locked eligibility check and Membership transaction. Shareable links cannot be
listed for a recipient. Existing unsafe-state privacy rules apply to both flows.

Hub and Manage Club projections carry `IClubAccess` (`adminless`, `newWorkAllowed`, and restriction
`reasons`) and role permissions. Manage Club also identifies the caller's Membership. The access
resolver uses lifecycle, active administration, member count, and the Admin's Subscription projection.
The limits per plan are `CLUB_TIER_ENTITLEMENTS` in `@pickflick/contracts`, which the public
pricing pages also read, so the advertised and enforced limits cannot drift.
Paid access requires a confirmed paid period that has not expired; the browser never grants it.
`MEMBER_LIMIT` means excess roster size: history and existing participation stay available, and removal
and leaving can restore capacity. At exact capacity, the invitation API still rejects new links.
For multiple active administered Clubs on Free, `User.freeClubId` selects the only Club eligible
for new work. No selection is needed for zero/one. The server rechecks active administration and
lifecycle; a missing, foreign or archived choice grants nothing. `FREE_CLUB_SELECTION` explains
the restriction in Hub and Manage Club. Selection takes the existing Admin advisory lock, then
all administered Club locks in ID order, then the User lock, matching deletion's Club → User
order. Sessions, past imports and invitation acceptance already take the Club lock, so a choice
change cannot race their authorization. Neither selection nor renewal changes Club lifecycle.

Session persistence, live creation, editing/cancellation, member-only joining, Nomination,
deadlines and Selection outcomes are Active. Manual Watching → Rating, Session Rating submission and completion are Active.
Each new Session stores its own Selection scale bounds; it keeps no visibility settings. The
internal `snapshotSessionSettings` helper locks the Club and reads the scale; creation must call it
inside the same transaction as the Session insert. Club scale edits do not change saved Sessions. Migration 14 backfills skeleton Sessions from current Club settings because their original
settings were not stored; it preserves phase, version, details, and history.

Migration `20261103000200_club_visibility_periods` added six non-null Club period settings. As
approved on 2026-11-04, all disclosure reads use the current Club flags, including
`showNominationsBeforeSubmit`, for every Session, role and plan; no legacy role or tier rule
overrides them. Migration `20261106000000_drop_unread_visibility_columns` removed the Session
visibility copies and the legacy single Club flags, which no code read. Saving changed
visibility increments each Club Session's progressVersion in the same transaction without changing
updatedAt or emitting phase events/notifications. Existing version polling refreshes open Session
pages; the settings action also invalidates Session routes. Hub views retain their navigation/tab
return refresh. Per-Session sharing remains Deferred in #204.

Personal Appearance is Proposed as part of Phase 19 personal Settings (#65): per-user monochrome, quiet mode, list spacing
and optional table columns across Club Hub, Sessions and My Library. No preference storage or
runtime application has been added in the current Club-management pass.

`SessionParticipant` references a historical Membership, with invited, accepted, declined, left,
and removed states plus nullable attendance. Composite foreign keys require the Session and
Membership to share a Club. These storage constraints do not authorize a request: participation
and roster APIs re-read Membership, Club lifecycle, phase and actor permissions on every command.

The existing partial unique index still enforces one Nomination/Selection/Watching Session per
Club; Rating is outside it. A trigger keeps participant identity from moving between Sessions,
Memberships, or Clubs (migration 20). Phase decisions lock the Session and count accepted
participants inside that transaction, keeping the lock through the decision. Workflow writes take the Club lock before the Session lock and before
participant writes. Club departure updates Membership status and open participation before checking
completion. Automatic Nomination closure requires every active Club member to be an accepted
participant with a nomination, with at least two accepted participants. Selection uses the accepted
participant denominator. Deadline and manual closure are unchanged. Cancellation checks received Session
Ratings under the existing locks and refuses to erase a rated screening from history.

Optional screening time shares `scheduledAt` with its calendar date. UTC components represent
venue wall-clock values, not a time-zone-converted instant; midnight is treated as date-only.

`POST /clubs/:clubId/sessions` validates live modes, date, location, optional topic/notes/deadline,
and a canonical Movie UUID for pre-selected Sessions. Full-cycle starts in Nomination;
pre-selected starts in Watching. The server assigns the Session ID. A repeated request after a
lost response meets the one-blocking-Session rule and returns `BLOCKING_SESSION`, which the web
form explains with a link back to the Club Hub. Creation locks the Club and checks current operator role, access,
the blocking slot, and Movie existence before saving settings and audit together.

`GET /sessions/:sessionId` requires current Club Membership and returns a private/no-store detail
projection. `PATCH /sessions/:sessionId` and `POST /sessions/:sessionId/cancel` lock Club then
Session and re-read Membership/access. Edits change only date, location, topic, notes, and the
nomination deadline; type, Movie and settings snapshots stay fixed. `detailsVersion` rejects stale
writes; an identical edit is a no-op. Cancellation requires typed `CANCEL`, increments both
versions, revokes pending invitations, retains history and releases the blocking slot. Repeated
cancellation creates no extra audit event. Completed and Cancelled Sessions cannot be edited.
Archived, adminless and over-limit Clubs follow the existing manage-Sessions restriction.

A Session row carries four counters; each guards one kind of change:

| Counter           | Increments when                                      | Used for                                                                                 |
| ----------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `detailsVersion`  | An edit, a cancellation, or any phase change         | Optimistic concurrency for edits and cancellation; the API calls it `version`.           |
| `phaseVersion`    | Any phase change                                     | Early Nomination close sends it, so a close never applies to a phase already left.       |
| `progressVersion` | Details, roster, nomination, ballot or phase changes | Clients poll `GET /sessions/:id/progress` and reload the detail when it moves.           |
| `deadlineVersion` | The nomination deadline is set, changed, or ended    | The worker records one deadline decision per version, so a changed deadline is new work. |

Migration 15 adds the nullable Movie relation, details version, and Session references/actions in
Club audit events. Legacy skeleton Sessions keep nullable details and Movies; no history is invented.
Phase transitions increment `detailsVersion` alongside `phaseVersion`, so a stale cancellation
requires the operator to review the current Session.
Hub responses include every open Rating Session and the ten latest Completed/Cancelled rows,
independently of recent activity; older history is loaded through the authenticated cursor endpoint.
Detail and Hub reads use repeatable-read snapshots. Session creation makes no provider calls. The deadline worker below reuses the
backend package and adds no dependency or environment variable.

Notification email uses one PostgreSQL `NotificationEmailDelivery` per opted-in Notification,
created with intent in the source transaction. Migration 35 backfills pending email intent and adds
address-hash suppression and webhook receipts. The separate `email-worker` process polls one due row
every five seconds with a two-minute lease, `SKIP LOCKED` and fenced completion. The delivery row
keeps the attempt count, first attempt and last reason; each attempt is in the structured log. It
sends through the shared email adapter, bounded to fifteen seconds. Six attempts and a 23-hour
first-claim window bound provider idempotency: a retry reuses the idempotency key, and a provider
that refuses a changed payload under it ends the delivery as `FAILED`. The current authorization projection supplies static copy and safe
links before every request; preference decisions remain those captured at event creation.

`POST /webhooks/resend` is public to the provider and verifies signatures on the raw body before
shared-schema parsing. Unique receipts deduplicate callbacks; provider IDs or signed notification
tags and address hashes correlate early callbacks. Acceptance, confirmed delivery, terminal failure
and suppression remain distinct. Bounce, complaint and provider suppression block future email to
the address. One best-effort operator alert uses `CONTACT_DELIVERY_TO`; database/log evidence remains
when Resend cannot send it. See [ADR-020](_docs/decisions/README.md#adr-020--dispatch-notification-email-from-postgresql)
and [Email delivery operations](_docs/email-delivery.md). Local delivery is disabled by default.
An explicit local live configuration restricts recipients in both claiming and sending, claims only
Notifications created at or after the configured cutoff, prefixes subjects with `[LOCAL]`, and skips
operator alerts. It reuses the existing dispatcher without draining older pending rows. Test and
preview never send. Live provider and exact-head hosted visual verification remain pending.

Remaining entities in the [Roadmap domain model](ROADMAP.md#5-domain-model) are Proposed.

## 4. Interfaces

| Interface               | Path                                         | Contract                                                                       | State                                                                             |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Browser → API           | Browser → Next server (actions, pages) → API | JSON REST; zod request schemas, typed responses                                | Active for Contact, Clubs, catalog and Sessions through completion                |
| Errors                  | API → callers                                | `{ error: { code, message, requestId, reason? } }`                             | Active                                                                            |
| OAuth                   | Browser ↔ API ↔ Google/Apple                 | Better Auth routes behind an allowlist                                         | Partial — Apple dormant                                                           |
| Email                   | API → Resend                                 | Plain text; environment-specific senders (ADR-009)                             | Partial — Contact only                                                            |
| Club avatar             | Next → API → S3                              | Raw image ≤512 KiB, PNG/JPEG/WebP signature checked                            | Active                                                                            |
| Live progress           | Frontend → API                               | Authenticated version polling, re-fetch on change                              | Active                                                                            |
| Catalog providers       | Backend → provider                           | PoiskKino + TheTVDB or TMDB; verified IDs, normalized metadata and safe media. | Active when configured; provider coverage and media rights remain separate checks |
| Stripe Managed Payments | API → provider; provider → API webhook       | Signed, idempotent webhooks                                                    | Implemented locally; actual sandbox delivery remains unverified                   |
| CSV                     | Frontend ↔ API                               | Version 1 personal ratings CSV; bounded preview and atomic import              | Partial — local implementation; hosted acceptance pending                         |

Email sender identities follow ADR-009 and its 2026-10-28 amendment: production uses
`PickFlick <notifications@pick-flick.app>`, while UAT uses `PickFlick UAT <uat@pick-flick.app>`.
Separate sending-only keys share the verified `pick-flick.app` domain; application validation
enforces the exact sender. Preview delivery stays disabled. Operator-managed provider and UAT
environment configuration are not changed by repository updates.

Active Session flows serialize Club → Session updates, persist submissions, evaluate completion
and transition at most once in one transaction. The deadline worker reads due Sessions directly and
rechecks each one under its locks. Stripe Managed Payments flows verify events, store provider
IDs and project current state idempotently; account deletion removes shared attribution and revokes
every authentication session.

### Billing boundary (Partial)

The `billing` backend module implements checkout, portal, provider invoice history and manual
subscription refresh under [ADR-021](_docs/decisions/README.md#adr-021--use-stripe-managed-payments-through-a-billing-adapter).
Its provider folder owns Stripe SDK 23.2.0 and the pinned `2026-11-18.endive` API. Domain services
use PickFlick snapshots and opaque IDs. The disabled stub is the runtime default without configuration;
tests inject an enabled stub. No SDK code reaches the frontend or Club authorization.

`Subscription` has one row per User, provider-scoped unique customer/subscription/checkout IDs,
paid-period data and a durable checkout request identity. The random row identity isolates local,
preview and UAT customers in their shared sandbox, including databases with identical seed Users.
`BillingAuditEvent` records checkout creation, portal handoff, state changes and deletion cancellation.
The API serializes billing with account deletion on the User row. A lost response reuses its
committed identity; an unresolved request older than 23 hours fails for reconciliation before
Stripe's minimum 24-hour idempotency retention can expire.

`GET /billing/offer` exposes availability only. Authenticated `GET /billing`, `POST /billing/checkout`,
`POST /billing/portal` and `GET /billing/invoices?cursor=...` use the caller's account, never a
browser-supplied Customer, price, Subscription or return URL. Return URLs come from `AUTH_BASE_URL`.
Only matching provider price/quantity and a paid invoice period can show Pro. Browser return
parameters grant nothing. History cursors are checked against the same customer in the adapter.
An outage remains an explicit unavailable state. Customer-facing URLs are HTTPS Stripe/Link URLs.

The deletion worker expires unfinished checkout and cancels the subscription before marking billing
complete. Provider failure retains the existing durable job for retry, without restoring account access.
Subscription and minimal billing audit remain linked to the history User; their financial/privacy
retention and external provider deletion remain separate legal/privacy gates. Own-data archives
include the stored subscription projection and audit actions, excluding internal retry identities.

`POST /webhooks/stripe` (public `POST /api/webhooks/stripe`) verifies raw bytes through the adapter,
with a five-minute signature tolerance and the pinned API version. Missing signing configuration
refuses callbacks. `BillingEvent` stores unique `(provider, providerEventId)` receipts, normalized
kind, opaque customer/payment references, timestamps and processing state; it never stores payloads.
The API acknowledges after insertion, before provider reads. Unsupported events are recorded as ignored.

The billing worker runs in the API process, following the existing deletion-worker lifecycle.
Every five seconds it processes one due receipt with `FOR UPDATE SKIP LOCKED` and one due
Subscription reconciliation. It locks the User before re-reading local state and fetching current
provider truth through the existing projection. Transactions serialize with checkout and deletion;
anonymized accounts are skipped. Customers absent from this database are ignored because the
nonproduction environments share a sandbox. Disputes resolve their opaque payment reference inside
the adapter; refund/dispute events do not imply immediate revocation.

Projection, audit and notification writes share a transaction. A savepoint rolls them back before
recording a bounded failure and a one-minute retry. State changes record one mandatory
`BILLING_SERVICE` notification through Phase 17; unchanged projections create no new notification.
Request-driven Settings and checkout refreshes use the notification transaction wrapper to publish
recipient refresh signals after commit, as worker reconciliation does.
Successful reconciliation schedules the next check in 15 minutes. Persisted failures, attempt counts,
processing lag/backlog and mismatch-repair logs support operation and retry; see the
[environment reference](_docs/environment.md#billing-webhook-operations).

`GET /billing/free-club` reads the caller’s local plan projection, active administered Clubs and
choice without contacting the provider, so recovery survives billing outages or disabled billing.
`PUT /billing/free-club` accepts only an active Club administered by the caller. Its UUID is a
revalidated preference, not an authorization relation; account deletion clears it and own archives
include it. Free Club selection gates new Sessions, past imports and invitations; existing Session
management keeps its role, lifecycle, Admin and member-limit checks without requiring selection.
The existing Club access/entitlement functions enforce Free/Pro limits, with 180/360-day
inactivity grace used by the Club inactivity worker. Current
During/After visibility rules and all Overview statistics remain available on both plans.

`PUT /billing/cancellation` accepts `{ cancelAtPeriodEnd, confirmation: "CONFIRM" }` for the
caller's subscription. The User lock serializes it with checkout, reconciliation and deletion.
The adapter rechecks ownership/current state and updates only period-end cancellation. Replays
reuse provider truth; changes persist the projection, billing audit and notification atomically.
Payment methods and billing details remain hosted. Sandbox portal availability is owner-evidenced
on 2026-11-28; actual in-app cancellation/resume provider parity is still unverified.

Sandbox destination registration and real signed delivery remain
unverified under #72; its test fixtures are synthetic. Owner-created Payment Link checkout and portal opening are
recorded in the Phase 20 reference. App-linked sandbox checkout/tax/anchor and cancellation/resume
parity, plus exact-SHA hosted owner review, remain unverified.
Support/descriptor configuration, live activation and eligibility remain #94 gates.

## 5. Cross-cutting contracts

- **Movie catalog:** `MoviesService` accepts canonical Movie UUIDs and exposes normalized PickFlick
  DTOs. `MOVIE_PROVIDER` selects TMDB or one composite PoiskKino + TheTVDB adapter. The composite
  fetches and merges both sources; the service owns the single freshness rule.
  `CATALOG_ENABLED` and `CATALOG_TIMEOUT_MS` apply to every source in the selected adapter.
  Display titles prefer English, then the available source alternative/local title; missing English
  descriptions remain null. Search never enriches every result through additional provider calls.
  The module keeps service and persistence in its root; `providers/` contains the shared
  contract, composite, three API clients and their common HTTP transport. Source clients return
  normalized snapshots directly; only the selected adapter builds the unified provider result.
  Verified external-ID mappings
  deduplicate concurrent ingestion; title/year never establishes identity. Movie UUIDs survive
  source changes. Public links and future Session/Library relationships use those UUIDs.
  Search omits records with conflicting external IDs and logs the skipped count, preserving
  valid results and existing mappings. A page with only conflicts remains unavailable.
  [ADR-017](_docs/decisions/README.md#adr-017--keep-movie-identity-independent-of-catalog-sources)
  defines matching, section precedence and missing English metadata behavior. The merged details
  projection is the only details cache; search cannot renew details. Projection/search keys hash
  a merge-policy version, the configured provider and locale; source-normalization changes refetch
  caches without changing Movie UUIDs. `Movie.title`/`releaseYear` hold nomination summaries.
  — Active internal service
- **Provider fallback:** callers receive `fresh`, `partial`, `stale` or `unavailable`. Cached data
  younger than the persisted `ApplicationSettings.catalogRefreshHours` is served as is, including `partial` details. Source
  failures stay in provenance; a single-source NOT_FOUND preserves Movie identity and other-source
  data. Stale fallback requires opt-in, a cache younger than `CATALOG_STALE_HOURS` and a transient
  error; invalid payloads, authentication, disabled configuration and NOT_FOUND never reuse it.
  Adapters cap response bodies, reject redirects, apply timeouts and retain the longest bounded
  Retry-After cooldown. Images use allowlisted HTTPS CDN URLs; trailers remain safe YouTube links,
  which the frontend plays through `youtube-nocookie.com` only after the viewer presses Play.
  Detail posters prefer TheTVDB's image, then the available PoiskKino image. Verified Yandex
  mirror paths normalize to the already allowlisted canonical host. Displayed posters are copied
  to private `movie-images/<sha256-of-source-url>` objects. Source URLs stay in internal caches;
  detail responses use authenticated `/api/movies/images/:key` paths. Search returns lazy
  `/api/movies/:movieId/poster` paths without image I/O. That authenticated endpoint resolves the
  validated detail-cache poster for the configured projection, then the newest validated
  search poster for the active source, ingests it through the same bounded image
  service and redirects only to the same-origin stored-image path. It makes no catalog API calls.
  Authenticated `GET /movies/:movieId/trailers/:videoId/thumbnail` validates both path parameters
  and requires the video ID to match a trailer in the Movie's validated details cache. It downloads
  the fixed `i.ytimg.com/vi/<id>/hqdefault.jpg` image through the same bounded image service and
  redirects to the stored same-origin image. It makes no catalog metadata calls; missing previews
  return 404. The frontend uses the selected video's preview instead of a film poster or backdrop.
  Backdrops and cast portraits remain null. Details carry directors, writers, cast, and budget and
  worldwide revenue in whole US dollars (other currencies stay null). The composite prefers TheTVDB's
  credits, amounts and English YouTube trailers and falls back to PoiskKino's, keeping only persons
  with an English name; PoiskKino YouTube embeds lose player parameters before trailer validation.
  PoiskKino's RuTube trailers stay out because the trailer contract is YouTube only. Image
  downloads reject redirects and enforce five-second, 5 MiB and raster-signature limits. Failed
  downloads return missing media; storage failures propagate. Existing objects are reused.
  Details expose `links.imdb`, `links.kinopoisk` and `links.letterboxd`, built on the backend, without
  external identifiers. The frontend
  detail transport allows 100 seconds for three provider requests (each configured up to 30 seconds),
  a five-second poster download and response overhead; other API calls retain ten seconds.
  Authenticated `POST /movies/search` validates the shared search schema and opts into bounded
  stale cache use. Responses are private/no-store; the existing global auth guard and a
  60-request/minute endpoint limit apply. The header calls it through a server action and
  `requestApi`, keeping credentials and provider calls on the server. Debounced queries discard
  obsolete responses and render text through React. Links use `/movies/[movieId]` with canonical
  UUIDs. Search summaries retain optional genres; TMDB genre IDs and known PoiskKino genre names
  normalize to English without per-result provider requests. The search projection key has its own
  version so old summaries refresh without invalidating detail caches or canonical identities.
  The HTTP projection fills missing genres from existing validated detail caches where available.
  Authenticated `GET /movies/:movieId` validates the UUID and returns normalized
  detail state with backend-built outbound links; it has the same private/no-store and rate-limit
  boundary. Movie Details validates the response and opts into the existing bounded stale policy.
  A separate streamed section resolves up to six deduplicated related UUIDs through the same
  endpoint. TMDB appends similar-title identifiers; the canonical repository resolves them.
  Posters load from the authenticated stored-image endpoint without Next.js image optimization;
  trailers play in place (see above). No background refresh, migration or new configuration is
  added.
  Live source completeness is not guaranteed. ADR-022 replaces scheduled Movie refresh with
  persisted on-demand cache freshness; the Nomination worker makes no catalog requests.
- **Authentication:** Better Auth in the backend; identities keyed by provider subject; implicit
  linking disabled and explicit linking deferred; opaque database sessions (seven days, refreshed
  daily) in a host-only `__Host-` cookie; provider tokens never stored; suspension revokes every
  session. Next.js renders and redirects but never authorizes. See
  [Authentication and sessions](_docs/authentication.md). — Partial (Apple dormant)
- **Authorization:** deny by default. App roles User and App Admin; Club roles Admin, Moderator,
  Member re-read from the database on every command. A Club the caller cannot see answers `404`;
  App Admin does not inherit Club rights. — Active for built routes
- **Club Hub:** `GET /clubs/:clubId/hub` reads one current Membership and its Club counts and
  Sessions in a repeatable-read transaction. The API marks the response private and no-store;
  Next.js fetches it without a cache. Active Rating lookup is independent of the recent-activity
  limit. Direct visits and Club switches save the last-Club cookie only after API Hub authorization;
  a switch that loses Membership returns to `/app`. `/app` checks current Memberships before using
  the cookie. — Active for Overview. Members and Manage Club use the repeatable-read settings
  projection with the same access contract. The Hub also returns Club establishment date, roster
  participation counts, phase progress and join eligibility. Call Sheet numbers follow creation order
  within each Club, including cancelled Sessions; no rows are renumbered after cancellation. The
  Club's Session count excludes cancelled Sessions.
  Completed-screening statistics use validated cached Movie metadata and aggregate historical
  Session Ratings. Every plan gets the same statistics. Active selected-Movie enrichment runs after the
  snapshot transaction and reuses the catalog's fresh/stale policy; provider URLs remain behind the existing poster endpoint.
  Manage Club loads the active Session's detail and roster for Admins and Moderators and reuses the
  Session page's closure, Kick and cancellation dialogs; those actions revalidate every Club Hub view.
  Overview, Sessions, Ratings, Members and Manage Club share a persistent route-group layout. Its `loading.tsx` lets
  Next.js prefetch only the loading boundary of these dynamic routes (no data or authorization), and
  the frame prefetches every section on mount because phone navigation sits in a closed strip. Each panel performs a
  fresh authorization read and updates the frame's client snapshot, including clearing it on denial
  or service failure. React request memoization deduplicates layout/panel Hub reads within one render;
  it adds no cross-request cache.
- **Validation:** every body, query, file, and provider payload is checked at the boundary; output
  is encoded for its context. — Active for built routes
- **Rate limits:** `@nestjs/throttler` (120/min globally, 5 per 10 minutes for Contact, 600/min for
  Session progress polling) keyed by the visitor address Express resolves by trusting two proxy
  hops (the Next.js rewrite and the Cloudflare entry); Better Auth limits its own routes to 60 a
  minute (10 for social sign-in). — Active
- **Observability:** nestjs-pino structured logs with a request ID; health endpoints. Error
  telemetry and alerts are Proposed.
- **Privacy:** private own-data archives and account deletion with shared-history attribution removal
  are Active; broader retention enforcement remains Proposed. [Phase 19 preparation](_docs/phase-19-privacy.md) maps current tables,
  snapshots, files, mail and provider copies to deletion/export review. Product targets are
  immediate access revocation, private cleanup within 24 hours, seven-day archives, 30-day logs,
  90-day audit and 30-day backups; clock origins/exceptions and legal/privacy sign-off remain
  open. [Archive operations](_docs/gdpr-archives.md) specify the implemented seven-day download
  deadline, tracked artifact cleanup and metadata-retention limitation. #68 owns deletion,
  #87 broader retention enforcement and #88 backup/restore implementation. #83's accepted
  [ADR-024](_docs/decisions/README.md#adr-024--use-daily-off-host-backups-in-the-existing-s3-account)
  sets the backup clock at snapshot creation; expiry-lag disposition, independent deletion evidence
  and legal/privacy review remain open.
- **Security headers:** every page gets a per-request nonce CSP from `proxy.ts` (scripts only with
  the nonce, no framing, no plugins); every frontend response adds HSTS, `nosniff`, a referrer
  policy, a permissions policy, and a same-origin opener policy; the backend sends its own
  restrictive headers because Next.js does not add headers to proxied responses. See
  [ADR-015](_docs/decisions/README.md#adr-015--send-a-nonce-based-csp-and-security-headers-from-each-runtime)
  and [Security](_docs/security.md). — Active
- **Security baseline:** treat browser, provider, upload, and webhook input as untrusted; keep
  secrets server-side only and out of logs; render user text as text; hash invitation tokens; audit
  high-impact actions.

## 6. Runtime and delivery

| Environment | Topology                                                                                                                                                                                                                 | Data                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Local       | Frontend, backend, deadline worker and email worker run natively; PostgreSQL, Redis and MinIO in Docker.                                                                                                                 | Synthetic seed; email disabled by default, scoped live opt-in |
| CI          | Audit, lint, knip, types, unit, integration, browser journeys, images; PRs select UI smoke and visual checks by affected area (full selections for shared changes); main/manual run full contract and visual regression. | Ephemeral services                                            |
| UAT         | Dokploy Compose (`release`, `backend`, `worker`, `frontend`, Redis) + managed data.                                                                                                                                      | Synthetic; test-inbox email                                   |
| Production  | Same shape, pinned to a SemVer tag.                                                                                                                                                                                      | Real users; live providers                                    |

```mermaid
flowchart LR
  subgraph Dokploy["Dokploy project (one per environment), dokploy-network"]
    Release["release<br/>(migrate, seed)"] -->|completes| Backend["backend :3001"]
    Release -->|completes| Worker["deadline worker"]
    Worker --> PG
    Backend -->|healthy| Frontend["frontend :3000"]
    PG[("Managed PostgreSQL")]
  end
  Internet["Cloudflare → Traefik"] --> Frontend
  Frontend -->|"/api/* rewrite"| Backend
  Release --> PG
  Backend --> PG
  Backend --> S3[("S3 / MinIO")]
  Backend --> Resend["Resend"]
```

- **Configuration:** one zod schema in `@pickflick/config`; startup fails on invalid values.
  [\_docs/environment.md](_docs/environment.md) lists every variable. Secrets live only in the
  platform's secret store.

```mermaid
flowchart LR
  Push["Push to main"] --> CI["ci.yml<br/>Delivery gate"]
  CI -->|success| UAT["deploy-uat.yml<br/>job UAT E2E"]
  UAT --> D1["Dokploy deploys the SHA"] --> H1["/health/live reports the SHA,<br/>ready is up"] --> Smoke["Playwright smoke"]
  Manual["Run Promote to Production"] --> V["Validate: version,<br/>UAT E2E passed for the SHA"]
  V -->|"PRODUCTION_DEPLOY_ENABLED = true<br/>and approval"| P["Tag, pin Dokploy,<br/>deploy, check health"]
  V -->|guard off| Stop["Stop: nothing changes"]
```

- **Deployment:** after CI passes on `main`, including Linux visual regression,
  `deploy-uat.yml` deploys that exact revision, waits
  until `/health/live` reports it with every dependency ready, and runs the Playwright UAT smoke.
  `promote-production.yml` requires a successful `UAT E2E` check for the release revision, tags it,
  pins Dokploy to the tag, and deploys — only when `PRODUCTION_DEPLOY_ENABLED=true`. See the
  [UAT](_docs/uat-operations.md) and [production](_docs/production-operations.md) guides.
- **Migrations:** reviewed Prisma migrations applied by the release job before the backend and worker start.
- **Rollback:** redeploy a previous tag when the schema is compatible; otherwise fix forward.
- **Backups and restore drills:** Proposed runtime, accepted direction under
  [ADR-024](_docs/decisions/README.md#adr-024--use-daily-off-host-backups-in-the-existing-s3-account).
  Alex owns daily PostgreSQL (Dokploy scheduler) and separate uploaded-avatar copies to a private
  PickFlick bucket in the existing TailorTales AWS S3 account, with separate access, TLS and SSE-S3.
  Retain for 30 days from snapshot creation. Normal RPO/RTO targets are 24 hours, with manual
  isolated recovery and six-month drills after the pre-launch check. Full S3-account loss and
  storage-region outage risks are accepted; no standby or second-region copy is required.
  [Operations](_docs/production-operations.md#backup-and-recovery-contract-83) define restoration,
  deletion replay and implementation/verification gates; nothing is provisioned or proven by #83.
  Abandoned avatar/catalog objects have no periodic sweep; #87 owns cleanup and retention.
  Failed avatar writes already clean up their rejected object.

## 7. Decisions

| ADR | Direction                                                               |
| --- | ----------------------------------------------------------------------- |
| 002 | Authentication and sessions live at the API boundary.                   |
| 003 | PostgreSQL with reviewed Prisma migrations.                             |
| 007 | Proportional Dokploy baseline with source-built Compose.                |
| 008 | Promote UAT-proven revisions to production as SemVer tags.              |
| 009 | One public contact address; environment-specific Resend senders.        |
| 010 | Better Auth inside the API.                                             |
| 011 | Feature modules; global infrastructure modules.                         |
| 012 | Shared zod schemas at every boundary.                                   |
| 013 | UI kit in the frontend on unstyled Mantine.                             |
| 014 | Two entrypoints until the first background job.                         |
| 016 | Unaccepted queue proposal superseded by ADR-022 on-demand refresh.      |
| 017 | Source-independent Movie UUIDs and the simplified merged catalog cache. |
| 018 | Session-row deadlines and the Nomination polling worker.                |
| 024 | Daily off-host backups in the existing S3 account; manual recovery.     |

Superseded: ADR-001, 004, 005, 006. Update this document whenever a deployable, module, data owner,
interface, integration, environment, or guarantee changes.

### Nomination submissions and projection

Active Nomination storage links a canonical Movie to one SessionParticipant in the same Session.
A compound unique key enforces one submission per participant; a composite foreign key prevents
cross-Session linkage. Submission and operator early closure reuse Club → Session locking. Closure
updates phase/details versions and records `SESSION_NOMINATION_CLOSED` atomically.

`GET /sessions/:sessionId` includes nested nomination data while Nomination is open. Session
`version` represents `detailsVersion`; `phaseVersion` is a separate concurrency token.
`POST /sessions/:sessionId/nominations` submits the caller's nomination;
`POST /sessions/:sessionId/nominations/close` accepts `phaseVersion` and `CLOSE`
confirmation. Responses are private and uncached. The server filters hidden films and author names
using the Session snapshot, exposes aggregate accepted/nominated counts, and derives up to twelve
personal suggestions from earlier same-Club losing nominations with a resolved winner.
The viewer's own Watchlist is projected separately. Watchlist reads are scoped to the
authenticated User ID and only included when that viewer can submit; order is priority descending,
saved date ascending, then Movie ID. No private list is shared with another participant and no new
write endpoint or migration is needed. Movie titles and years come from `Movie.title` and
`Movie.releaseYear` through `MoviesService.findSummaries`;
genres come from already cached, validated Movie details. Session reads never call providers.
Missing summaries have an explicit placeholder and missing genres an empty list.
Nomination mutations return no projection. Refresh and successful mutations revalidate the Session
page, which fetches the authoritative Session detail once; the client keeps no projection copy.
No saved-film entity or provider request on submission is added. Completion on submission and live
progress version signals are Active under #44.

### Nomination deadlines

Active deadline automation follows [ADR-018](_docs/decisions/README.md#adr-018--persist-nomination-deadline-jobs-in-postgresql).
Migration 18 adds Session `deadlineVersion` and `NominationDeadlineDecision` audit records without a
human actor. Migration 22 removed the separate `NominationDeadlineJob` scheduling table: the Session
row is the schedule. The decision transaction records `NOMINATION_STALLED` or the phase-change
Notification rows; migration 36 dropped the earlier write-only `NominationDeadlineNotification`
recipient intent, which nothing read once Notifications existed.

Edits increment `deadlineVersion` when the deadline changes. A Session is due when it is in
Nomination in an active Club, its `deadlineAt` has passed, and no decision exists for its current
`deadlineVersion`. Migration 23 indexes `Session (phase, deadlineAt)` for that poll; because every
decision clears the deadline or leaves Nomination, the poll itself selects only undecided rows. The
worker locks Club → Session and rechecks the conditions. Zero accepted nominations leave Nomination
open, clear the deadline with a details-version bump and record one operator-alert decision per
deadline version.
One selects that Movie for Watching; two or more nominations, including repeated Movies, open
Selection. Transitions clear the deadline and increment phase/details/deadline versions. The
decision, recipient intent and transition commit atomically.

`apps/backend/src/deadline-worker.ts` runs independently of the API. Every five seconds it selects
due Sessions and decides each in its own transaction; crashes and restarts leave nothing to repair.
Archived Clubs pause until reactivation. Structured events record each cycle's due count,
outcomes, stale work, safe failure reasons and lateness without user text or database error
details. Pending work retries on the next poll after failure or process restart. SIGTERM/SIGINT
stop accepting candidates, finish the current transaction and disconnect Prisma. A private heartbeat
file marks completed cycles; Compose checks its freshness. No queue library or generic job
framework is introduced. Production activation remains unauthorized.

### Automatic Nomination completion and live progress

Migration 19 adds Session `progressVersion` and `SessionProgressEvent`, a Session-specific
transactional outbox keyed by `(sessionId, version)`. Nomination, roster, details, cancellation,
manual closure and deadline transitions persist their new version with an event. Events retain
phase, phase/details versions, accepted/nominated counts and accepted Membership recipients.
`AUTOMATIC` records the machine decision without a human actor. No dispatcher or message broker is
introduced. The Early Bird achievement reads the first `SELECTION` event as the Selection opening
time. Notifications do not read the outbox: `publishProgress` records them in the same
transaction, and no code reads `recipientIds`. The outbox is kept by owner decision (#172), an
explicit exception to the no-speculative-code rule. Existing rows start at version 1 without invented events or retrospective transitions.

Submission and roster changes evaluate active Club Memberships and accepted participants under
Club → Session locks. Automatic closure requires all active members to have joined and nominated,
with at least two accepted participants; repeated Movies count as separate nominations. An unjoined
active member keeps Nomination open. Club departure updates Membership and participation first,
then rechecks Nomination even when that member had no participant row.
Archived Clubs publish progress without advancing; reactivation checks the current roster.
The shared transition clears the deadline and increments phase/details versions exactly once.
Outbox failure rolls back the state change and submission. Deadline decision/recipient records remain
independent, preserving ADR-018's empty-deadline operator intent.

Session detail and roster expose their snapshot's `progressVersion` separately from editing,
and phase concurrency tokens; the former roster-version counter was removed in migration 20.
`GET /sessions/:sessionId/progress` returns only `{ version }` to current Club members. The Session
page polls it every five seconds while visible, and on focus and when the browser comes online.
SSE was removed in #172: the stream itself polled the database every five seconds per connection,
so a client poll gives the same latency with no long-lived connections or proxy buffering rules.

The frontend compares the version to the older of the rendered Session detail and roster progress
versions and refreshes authoritative server components after newer versions. Recovery stays mounted
when either page read fails transiently; without a rendered version, an unchanged version also
retries the page. A failed poll shows feedback; losing access reloads once and stops polling.
Manual refresh remains available. The client owns no film/progress projection copy. No dependencies, runtime variables or topology changes
are required. Apply migration 19 before releasing the API and worker images.

### Selection ballots

Active ballot submission uses `POST /sessions/:sessionId/selection` with one integer score per
eligible Nomination ID. A PostgreSQL phase trigger marks accepted participants' nominations as
`isInSelection` when a Session enters Selection, including writes from an earlier API or worker
during rollout. This set stays fixed through Selection even when a participant departs. The
Session's inclusive scale snapshot supplies the bounds. The API locks Club → Session, checks
current Membership, accepted participation, phase and Club lifecycle, validates completeness,
and inserts the ballot, scores and progress version/event in one transaction. Database unique
keys prevent duplicate ballots and scores; composite foreign keys prevent cross-Session scores.
There is no ballot update endpoint. Duplicate requests return `ALREADY_SUBMITTED`.

`GET /sessions/:sessionId` includes a Selection projection only during Selection: eligible films,
policy-filtered authors, accepted/submitted counts and the caller's own submitted scores. It
never includes another participant's scores or totals. The existing authenticated progress poll
revalidates authoritative detail and roster projections. Departed participants' ballots remain
stored; progress counts only accepted participants. Migration 24 backfills the eligible films
for existing Selection Sessions using their currently accepted participants. It takes an `EXCLUSIVE`
Session table lock before Nomination DDL so in-flight phase writers finish first.

### Selection winner resolution

Active automatic completion evaluates positive N/N accepted participants after ballot submission,
Session/Club departures, removal, invitation responses and Club reactivation. It uses the existing
Club → Session locks and progress outbox. Archived Clubs pause automatic completion. All received
ballots count in the winner calculation, including ballots retained after departure; eligible films
remain fixed. Zero accepted participants do not trigger automatic closure.

`POST /sessions/:sessionId/selection/close` accepts `phaseVersion` and `CLOSE`. The existing
Admin/Moderator management rule applies, including Club lifecycle and access restrictions. An
operator may close with zero ballots; an empty eligible nomination set returns `NO_NOMINATIONS`.
Stale open-phase requests return `SELECTION_CHANGED`. Authorized retries after a saved result
succeed without another transition, audit event or outbox event. Manual closure records
`SESSION_SELECTION_CLOSED`; automatic closure uses the actor-free `AUTOMATIC` outbox event.

The pure resolver follows the Roadmap tie-break order. One transaction writes Watching, the selected
Movie, phase/details versions, progress event and Session `selectionResult` JSON. The snapshot stores
scale, accepted participant IDs, eligible nominations and their provider mappings, received ballots
and scores, ordered candidate metrics, winning nomination, decisive tie-break, closure kind/actor
and timestamp. Migration 25 adds the column, audit action and a trigger that rejects changes to a
saved snapshot or its selected Movie. It leaves historical Sessions untouched. Apply it before the
updated API; existing Selection Sessions are checked on their next workflow mutation.

This internal snapshot is never included in Session detail responses. Session detail returns a
discriminated `selectionOutcome` after closure, including in later phases. Native results have
`source: 'LIVE'`; imported evidence has `source: 'IMPORTED'` without fabricated closure or ranking fields. Every current Club member
can see the winning Movie and closure information. All Sessions gate aggregate and named scores
through the current Club Selection period policy: before Completed the caller must also have submitted
a ballot, while Completed uses After. There is no operator or plan bypass. App Admin status grants
no Club access. Nominator names use the independent current Club author period flag. Legacy
visibility snapshots have no authority over disclosure. Provider mappings,
closure actor IDs and the internal snapshot never enter the DTO.

The separately authorized `selectionScores` DTO exposes only the saved scale, film summaries and
named submitted score rows with opaque participant/nomination IDs. Reads use submitted relational
scores during Selection and frozen closure inputs afterwards; Past imports retain sparse cells.
Names reflect current anonymization. `nominationAuthors` supplies author-only rival facts when
author visibility is enabled but the score breakdown is hidden, without totals or score counts.

Totals, maximum-score counts, supporting-voter counts, order and the decisive tie-break come
from the saved snapshot; reads and closure retries never recompute them. Movie summaries and
permitted author display names use current catalog/account data. The existing transactional
`PROGRESS` and `AUTOMATIC`/`MANUAL` Watching events signal submission and winner publication.
Clients keep the authenticated version poll, focus/online recovery and authoritative page refresh
described above. #47's older SSE wording does not reinstate the transport removed in #172.
No dispatcher, connection layer, migration, dependency or runtime variable is added.

### Manual Watching transition

`POST /sessions/:sessionId/rating/open` accepts a positive `phaseVersion` and typed `OPEN`.
The command locks Club → Session and rechecks the current Membership and the shared
Admin/Moderator management rule before every attempt, including retries. A stale Watching
version or another phase returns `WATCHING_CHANGED`; an authorized retry in Rating succeeds
without another write. Reads, progress polls and roster changes never advance Watching.

One transaction changes the phase to Rating, increments phase/details/progress versions,
records `SESSION_RATING_OPENED` and writes one `MANUAL` progress event. The existing partial
unique index excludes Rating, releasing the Club's blocking slot at commit. Audit or progress
failure rolls everything back. The selected Movie, saved Selection result, settings and
participants are preserved; physical attendance is not inferred from browser activity.
Migration 26 adds only the audit enum value and must precede the updated API. Session and
Manage Club reuse one confirmation dialog and revalidate the Session and Club views. Rating
submission and completion are described below. No dependency or environment change is required.

### Historical Session Ratings and completion

`POST /sessions/:sessionId/rating` accepts an integer `score` from 1 to 10 and an optional
comment of at most 2000 characters. Current active Club Membership and accepted Session
participation are required; archived Clubs reject submissions. The shared zod contract normalizes
comment line endings and trims whitespace. Session Ratings have no update or delete API and stay
separate from editable `PersonalMovieRating` records.
Rating entries expose `isOwn`, derived on the server, so the caller's final response can share
the results list without exposing another identity.

Migration 27 adds `SessionRating`, its unique participant/Session key, same-Session foreign key,
score/comment bounds and an update-rejecting trigger. Inserts lock the Session row and require
Rating, preventing a late insert after completion. Apply this migration before the updated API.
No existing history is backfilled or changed.

Commands use the existing Club → Session locks. An identical submission retry succeeds without
writing another rating or progress event, including after automatic completion; a different
response returns `ALREADY_SUBMITTED`. Submission, roster changes and Club reactivation evaluate
positive N/N accepted participants. Departed participants' received responses remain stored and
count in published results; only accepted participants count toward progress and automatic closure.
Archived Clubs pause completion, and zero accepted participants never trigger it.

`POST /sessions/:sessionId/rating/close` accepts `phaseVersion` and typed `CLOSE`, under the shared
Admin/Moderator management rule. It permits partial or empty completion, returns `RATING_CHANGED`
for a stale open phase and succeeds without another write on an authorized Completed retry.
Both paths use one transition that writes Completed, increments phase/details versions and
publishes the existing progress event. Manual closure also writes `SESSION_RATING_CLOSED` in the
same transaction. Any event or audit failure rolls back completion and its submission.

Session detail includes `rating` in Rating and Completed: accepted/submitted/received counts,
permissions, the caller's own immutable response and a results object. `results.average` includes
all received responses and remains available to current Club members regardless of individual-rating
visibility or their own submission; it is `null` only when there are no received scores.
`results.entries` follows the current Club During/After policy for all roles and is `null` when
hidden. During entries require the viewer's own submitted rating; After begins only at Completed.
Legacy Sessions use the same global policy. Current Club Membership remains required for
every read. The existing version poll refreshes other clients; no new transport, dependency,
notification delivery, runtime variable or deployment topology is introduced.

### Completed detail and Hub history

Completed detail composes the saved Selection outcome, immutable SessionRating rows and terminal
Session roster with the existing Movie and Session facts. It creates no extra rating/history rows.
Later Club settings and source ballot edits cannot change saved Selection
metrics or Session settings; Club departure leaves terminal attendance intact. Movie summaries and
account display names remain current as described above. The UI renders only server-authorized
aggregate, author-only and named-score projections under current Club visibility.

`GET /clubs/:clubId/hub` projects `activeSession` only from Nomination, Selection or Watching.
Every open Rating Session remains in `ratingSessions`, regardless of the recent-activity limit.
Rating `progressCount` counts received responses from accepted participants. History rows expose
`ratingAverage` for every Completed Session, including legacy and imported Sessions, independently
of the individual-rating visibility flags. The average includes every received historical response,
including departed participants. Empty and open results return `null`; comments and
individual scores are never added to Hub responses.

`/clubs/[clubId]/sessions` reuses the persistent Hub frame and authorization/error boundaries.
It shows all open Ratings, followed by ten initial Completed/Cancelled rows; the blocking Session
is already available in the Call Sheet. Hub responses include `historyNextCursor`.
`GET /clubs/:clubId/sessions/history?cursor=:id` returns the next ten rows with one-row lookahead,
ordered by `(updatedAt DESC, id DESC)`. Every request rechecks current Club Membership and scopes
its optional UUID cursor to a closed Session in that Club. Both readers reuse the same ordinal,
Movie and Club-average projection. The client deduplicates appended rows and retains older
pages across ordinary refreshes; changing the Club role remounts the history collection so older
privileged projections do not remain visible.

Open Rating rows include accepted participants' names and nullable same-origin avatar paths,
without scores, submission flags or provider URLs. The authenticated participant-avatar endpoint
checks Club Membership and the matching accepted SessionParticipant before downloading only
`https://lh3.googleusercontent.com` images. Redirects are rejected; downloads have a five-second
whole-request deadline and a 512 KiB streaming limit, and must have PNG/JPEG/WebP signatures.
Unsupported/missing photos return 404 for initials; upstream failures return sanitized 503.
Responses are private/no-store. No browser CSP origin, storage service, environment variable,
dependency or migration is added. Manage Club retains the open Ratings collection; Overview omits
the duplicate card. The header's authenticated `GET /account/avatar` reads only the current user's
stored Google image and reuses the same bounded downloader. It accepts no user ID or source URL.
The browser requests it directly through `/api`, bypassing the Next image optimizer so session
cookies reach the API. Initials remain visible while the photo loads or after a failed request.

Active Club member projections likewise expose nullable same-origin avatar paths.
`GET /clubs/:clubId/members/:membershipId/avatar` validates both UUIDs, checks the viewer's current
Club Membership and the target's active Membership in that same Club in a repeatable-read snapshot,
then reuses the same Google downloader. Departed or foreign memberships return 404. Responses stay
private/no-store and expose no provider URL. Members, AvatarGroup and the header share one frontend
Avatar primitive for photo/initial fallback and grayscale-to-color transitions.

Session Rating entries now include nullable same-origin `avatarUrl` alongside their existing
author fields, behind the unchanged result-visibility gate. Only accepted participants with stored
images receive the existing participant-avatar path; departed/removed rows keep null and initials.
The caller's own rating includes its actual `author` and nullable `/api/account/avatar` path, so
the own-only projection can render the same Avatar without exposing hidden peers. No provider URL,
new endpoint or broader image authorization is introduced. Ratings and Rival rows retain their
separate historical data models while sharing UI geometry; imported totals remain read-only.

Manage Club loads open Rating control snapshots in parallel and projects only phaseVersion,
canClose and response counts to its Active Ratings widget. It reuses the Session detail's typed
CLOSE workflow; a failed or changed read exposes per-row retry feedback. It adds no transition
endpoint and does not send own-rating content or result payloads just to render the close action.

### Past Sessions and imported evidence

`POST /clubs/:clubId/sessions/past` creates a PAST Session directly in Completed, with required
date/location/Movie, optional topic/notes, selected historical Memberships and optional attendee
1–10 scores. Club locking, current operator authorization, the settings snapshot and the
SESSION_CREATED audit commit together with the record. Past Sessions do not occupy the blocking
slot. Repeat viewings reference the same canonical Movie in distinct Sessions; duplicate attendees
and Memberships outside the Club are rejected before writing.

The request requires a UUID `submissionId`, used as the Session primary key. The form retains it
across retries. Under the Club lock, an authorized replay by the original creator returns the saved
Session only when its date, location, Movie, topic, notes, attendees, nominations (including optional authors) and optional scores match.
Attendee, nomination and matrix order are ignored; dates and optional text are compared after normalization. Changed
evidence returns `SUBMISSION_MISMATCH` without rewriting history or adding audit events.
A key already used by another Club, creator or Session type returns `SUBMISSION_CONFLICT`.
A new form uses a new key for an intentional repeat screening. The existing database primary key
enforces retry uniqueness.

`GET /clubs/:clubId/sessions/past/members` lists each person once using their latest current or
departed Membership, only for authorized operators. Attendees reference those retained Memberships,
so later departure or anonymization does not erase shared history. No creator participant, live nominations,
ballots, Selection result snapshot or phase times are generated.

Optional `nominations` contain objects with a unique canonical `movieId` and optional
`nominatorMembershipId`. Authors may be current or former Club members, including non-attendees;
missing authors remain unknown. Foreign-Club Memberships reject the entire import.
The shared creation schema caps nominations at the selected attendee count, including the screened
Movie if nominated. No selected attendees permits no recorded nominations; existing imports are
not rewritten. Nominations need no scores.
`scoreMatrix` contains selected attendee Membership IDs with sparse Movie/score cells. A matrix
may omit rows and cells; empty rows carry no score evidence. Duplicate rows/Movies, unselected attendees,
unknown Movies, malformed cells and scores outside the Club scale snapshot reject the entire import.
An unchanged replay uses the saved evidence even if the Club scale has since changed.

Migration 29 adds `PastNomination` and `PastSelectionScore`, separate from live records that require
a nominator and complete ballots. Same-Session participant foreign keys retain Membership attribution
without copying names. Database triggers require Completed PAST provenance, enforce the saved scale
and prohibit evidence updates. No original submission times or missing nominators are fabricated. Apply the
migration before the API; existing Sessions need no backfill.

Migration 30 adds nullable `PastNomination.nominatorMembershipId` with a retained Membership foreign
key and same-Club checks on inserts and Club reassignment. The existing evidence trigger prohibits
author edits. Existing imported nominations retain null authors; no author backfill runs.
Apply migration 30 before the updated API.

The `selectionOutcome` union replaces the separate imported response field. Its `IMPORTED` variant
returns the saved scale and permitted imported nomination summaries, including author display names
when the current Club author policy permits them. Names follow current account data and anonymization;
Membership IDs remain private. Its `LIVE` variant preserves native winner, closure and breakdown
behavior. Active voting still uses `selection`; imported post-screening ratings still use `rating`.
Zero is a recorded score; an absent score total is null. Totals count only supplied cells and do not
rank nominations or recalculate the screened Movie. Current Club period flags use the same rules
as live post-close breakdowns; sparse named cells are exposed only when After permits them,
including for legacy imports. Membership IDs remain private. Completed reuses the live rival-card presentation for permitted imported nominations,
labels the screened film independently of totals, and shows missing totals as `—` beside the recorded
score count. One LOGGED info popover explains missing evidence; no winner or ranking is invented.

The PAST Session type records imported provenance. Migration 28 makes SessionRating.submittedAt
nullable: imported ratings require a Completed PAST Session and a null original submission time;
live ratings still require Rating and a timestamp. The database retains response immutability and
same-Session foreign keys. Existing ratings keep their timestamps. Apply the migration before the
API. Completed detail and Hub history reuse the existing role/visibility projections; no Personal
Rating, new dependency, environment variable or runtime service is added.

### Current Personal Ratings

`PersonalMovieRating` stores one current 1–10 opinion per `(userId, movieId)`, enforced by its
primary key and database score constraint. `source` is PERSONAL or SESSION; `updatedAt` records
the last write. Migration 31 adds this table without backfilling or modifying Session history.

Authenticated `GET /movies/:movieId/personal-rating` returns `{ rating: null }` or the caller's
score, source and ISO update time. `PUT` accepts only `{ score }` and returns the saved rating.
The server takes user identity exclusively from the authenticated session. Both responses use
private/no-store caching; a missing Movie rejects writes with 404. No user selector is accepted.

A new live Session Rating requires a selected Movie and upserts the current Personal Rating in the existing
Club → Session transaction, before completion. Personal persistence failure rolls back submission;
completion failure rolls back both records. Identical Session retries return before the upsert,
so they cannot overwrite later personal edits or newer screenings. Concurrent writes to one
User/Movie use the database's atomic upsert; the last write becomes the current opinion.
Personal edits have no path to Session or Club history. Imported past evidence remains historical
and does not set another user's current opinion. No recomputation or historical backfill runs.

### Personal ratings portability

Personal ratings portability uses `GET /library/ratings-csv` and raw `text/csv` POST endpoints at
`/preview` and `/import` below that path. Identity comes only from the session; responses remain
private/no-store. A bounded parser validates UTF-8, CSV structure and the shared version 1 record
schema before resolving canonical Movie IDs. Validation reports every invalid record and blocks
the whole file. Import revalidates in its transaction, then uses a parameterized bulk upsert on
the existing `(userId, movieId)` key. Equal scores preserve source/update metadata; changed/new
scores become PERSONAL. No historical Session data is read or written. Export quotes all cells
and prefixes formula-like names with an apostrophe. Files and exports are not retained. This
synchronous personal CSV path adds no job or storage infrastructure; the GDPR archive remains
separate. See [format and limits](_docs/ratings-csv.md).

### Personal data archives

The `data-exports` module serves `/account/data-exports`. Strict shared contracts and the global
auth guard bind requests, status and signed downloads to the active requester. `DataExportJob`
persists the lifecycle and retry count; `DataExportObject` registers each immutable private attempt
key before upload. A Nest background sweep claims one due job every five seconds with PostgreSQL
`SKIP LOCKED`, a five-minute lease and token fencing. Up to three claims recover after crashes;
fixed reasons and structured attempt events expose failure without content or exception text.

Generation takes an explicitly selected own-data snapshot, writes a gzip JSON document with a
manifest and disclosures, then publishes only a current claim. READY starts the seven-day window.
HMAC links point back through the authenticated API for at most five minutes, capped at archive
expiry; storage stays private. Downloads recheck ownership, active account and deadlines after reads.
Cleanup sweeps remove expired artifacts and abandoned attempts with thirty-second deletion abort
deadlines, retaining tracking rows on failure. Claim leases start after cleanup completes.
No dependency, new environment variable or separate deployable is introduced. See
[inventory, limits and operations](_docs/gdpr-archives.md). Legal/privacy sign-off, job-metadata
retention, deletion and backup handling remain gated separately.

### Account deletion

The account module serves `POST /account/deletion/reauth` and `POST /account/deletion`.
Preparation stores the original session UUID and intent time in `AccountDeletion`. Confirmation
accepts only `{ confirmation: "DELETE" }` from a different same-user session created after intent,
still unexpired and less than five minutes old. Settings starts a new OAuth flow and asks for final
confirmation after returning; a query parameter alone cannot authorize deletion.

Acceptance locks the user's Clubs in UUID order, then the User. One transaction stores PENDING
cleanup, anonymizes profile attribution, revokes all sessions/provider accounts, ends Memberships,
propagates departure to open Sessions through the existing phase-completion workflow, removes
private Library/notification/achievement rows, revokes unanswered invitations and records
Club audit plus mandatory adminless notifications. Shared participants, nominations, ballots,
ratings, comments, frozen Selection inputs and Club achievement evidence remain. Existing Club
access projections disable new work and owner actions when there is no Admin.

Private-table triggers share-lock their owner and reject writes for ANONYMIZED accounts. This
serializes in-flight private writes with deletion; accepted deletion also seals the profile against
late provider writes. Profile/avatar mutations require ACTIVE.
Every API replica polls due deletion jobs every five seconds with `FOR UPDATE SKIP LOCKED`.
Each transaction deletes at most one tracked avatar/archive object with a ten-second storage
abort deadline. Storage failure keeps intent and retries after a minute. Cleanup waits for export
leases plus the thirty-second upload deadline; export generation rechecks active account/current
claim before upload. Completion removes export-job metadata after all tracked objects are gone.
No queue dependency, environment variable or extra deployable is introduced.

The billing hook records `PENDING`, `NOT_REQUIRED` or `CANCELLED`. Its provider failure retains the job for retry; see the [billing boundary](#billing-boundary-partial).
The history User UUID, Membership/audit references and job evidence remain; this is attribution
removal, not proof of irreversible legal anonymization. Unattached avatar uploads use the existing
orphan sweep. Comment text, residual linkability, audit/job retention and restore handling still
need privacy approval. See [working evidence](_docs/phase-19-account-deletion.md).

### Searchable personal Library

The authenticated Library module serves `GET /library` with private/no-store caching. The shared
strict query contract accepts `tab` (`my-ratings` by default, or `watchlist`), a trimmed title search
`q` (up to 200 characters), exact `score`/`priority`, `sort` (`default`, `title`, `year`, `recent`,
`genre`, `value`), optional `direction=asc|desc`
and a positive page up to 100,000. Unknown and repeated parameters are rejected. The inactive tab's
filter is ignored. Identity always comes from the authenticated session.

Queries select the caller's PersonalMovieRating or WatchlistItem rows in PostgreSQL. Search is
case-insensitive and escapes SQL wildcard characters. A repeatable-read transaction counts matches,
clamps the page to the current last page and reads at most 25 rows. Movie ID breaks sort ties;
missing titles and years sort last. The response carries the tab, rows, total, page, pages and
pageSize. Empty results retain page one of one.

`value` orders the current tab's priority or personal score. Omitted direction preserves existing
sort defaults. Genre sorting uses a parameterized PostgreSQL query over the configured cached
genre labels to select only one page of Movie IDs, then reuses the existing Prisma projection in
the same transaction. It orders the displayed joined label, with missing/invalid genre arrays last.
The SQL branch checks the genre-array shape; a malformed cache whose other fields invalidate the
full details schema can therefore sort by a label that the response omits. Normal field ordering
stays in Prisma. The UI replaces dropdowns with shared sortable headers and centered title search.

Genre labels come only from the configured provider/locale's existing details cache; absent or
obsolete cache shapes yield an empty genre list. Listing a Library makes no provider calls.
Both Movie and Library editors share their server actions, which revalidate both routes after a
successful mutation. No schema migration, new dependency or environment variable is needed.

`GET /library/statistics` is an authenticated private/no-store projection with a strict empty query;
identity comes only from the session. A repeatable-read transaction reads all the caller's current
PersonalMovieRating scores/update dates and the configured provider/locale's Movie details cache,
and counts their Watchlist rows. A pure calculator returns the eight personal summaries without
provider calls or writes. Table filters and pagination do not affect these totals. Only aggregate
values cross the boundary; no other user's activity or historical Session responses enter it.

Yearly activity uses current rating update dates in UTC. Each rated Movie contributes one runtime
and at most one occurrence of each exact genre/person name. Equal frequencies use code-unit name
order. Missing or obsolete caches make the corresponding metadata summary unavailable across the
whole set. The cache's latest validated data is used even when stale; refresh changes descriptive
values intentionally. Counts, scores and dates remain independent of provider metadata. No snapshots,
persisted aggregates, migrations or refresh worker are introduced. Read cost grows with the caller's
number of rated Movies. The Library loads statistics and table rows concurrently and handles their
read failures independently; existing mutation revalidation refreshes both.

### Prioritized Watchlist

Migration 32 adds `WatchlistItem`, keyed by `(userId, movieId)`, with a PostgreSQL
LOW/MEDIUM/HIGH priority enum and `addedAt`. Foreign keys cascade private saved items when their
User or Movie is deleted. The migration is additive, changes no existing rows, and must precede
the updated API.

The Library module's Watchlist exposes private/no-store `GET /movies/:movieId/watchlist`, plus `PUT` and `DELETE` on the latter path. Identity comes only
from the session; reads and writes always include that User ID. `PUT` accepts only `{ priority }`,
requires an existing Movie and uses the database's atomic upsert. Duplicate saves and priority
edits retain the original added date; repeat deletes succeed. Concurrent different priorities use
the database's last write. There are no item IDs or user selectors exposed for mutations.

`GET /watchlist` retains its existing stored-title/year projection ordered by High, Medium, Low,
then added date and Movie ID. The Library screen uses the bounded `/library` projection above.
Movie Details and the Library reuse the same priority editor and server action. The Watchlist
adds no dependency, environment variable, worker or deployment change.

### Club analytics and rating rankings

The Hub and authenticated `GET /clubs/:clubId/ratings` reuse active Membership authorization and
repeatable-read Completed Session projections. Aggregate rating queries include all received
responses regardless of individual-rating visibility, including legacy and imported Sessions.
No App Admin bypass exists. Archived Clubs remain readable. The response uses private/no-store
caching. Every plan gets the ranking rows and all Overview statistics. The existing
entitlement adapter supplies the plan; this adds no billing behavior.

The shared pure calculators count completed screenings, group received historical ratings by
canonical Movie and weight every response equally. Departed participants and partial PAST imports
remain history. PersonalMovieRating, open Rating and Cancelled Sessions do not affect the result.
The strict shared query accepts `sort=rating|time|title|year|genre`, optional `direction=asc|desc`,
an optional trimmed title search up to 200 characters and a positive page up to 100,000; unknown
or repeated parameters reject. Search applies literally and case-insensitively before pagination.
Sorting uses Movie ID for stable ties, missing values last, and the latest permitted rated screening
for legacy time order. Omitted direction preserves the existing sort defaults. Responses clamp stale pages and
contain at most 25 rows. Individual scores, comments and participant identifiers stay internal.

Cached metadata supplies genres and person/runtime summaries without provider requests. A summary
is unavailable if any screening lacks its required details. Refreshing descriptive metadata can
change those summaries, but never changes the immutable rating inputs or screening counts.
No new persisted aggregate, backfill, migration, worker, dependency, environment setting or runtime
service is introduced. The Ratings route reuses the mounted Club Hub frame, local table scrolling,
loading boundary, sign-in continuation and error recovery.

### Versioned achievements

The `achievements` Nest module owns private/no-store `GET /library/achievements` and
`GET /clubs/:clubId/achievements`. Strict empty queries reject caller-selected subjects. Identity
comes from the authenticated session; Club reads reuse the active Membership boundary. Both
endpoints compute current progress within their transaction and return summaries, never evidence JSON.

Migration 33 creates earned-only `AchievementAward` snapshots directly. Each award stores
its key, version, title, description, explanation, target, privacy classification, measured progress,
evidence and award time.
Exactly one nullable User or Club foreign key identifies ownership. Unique `(key, version, userId)`
and `(key, version, clubId)` indexes make concurrent inserts idempotent with `skipDuplicates`;
no Club/User row lock is required. A SQL trigger rejects every award update. No definition table
or pending-progress rows are stored. The two previously unmerged migrations are consolidated;
no shared-database upgrade or data copying is required.
Source deletion does not erase earned evidence; owner/Club hard deletion cascades its own awards.
New rule versions append; old earned versions remain visible. Pending progress is computed from
current source data and code definitions, without database writes.

Pure Club and personal evaluators consume existing Session evidence and only the configured
provider/locale's cached metadata. Stored evidence captures measured facts and source IDs at
earning, including each ballot's Session ID and submission time alongside Selection opening times.
Awarded rows retain the snapshot and award time. Attendance streaks are evaluated within individual
Membership intervals, matching historical attendees by User. Pending progress recomputes on each read.
For Completed live Sessions, accepted participation supplies attendance when the stored value is
null; PAST imports still require recorded attendance. This is derived without a history backfill.
There is no new worker, event bus, provider request, dependency or environment variable. Read/write
cost grows with the subject's activity; source writes do not trigger awards. Transient criteria
removed before a view evaluation are not captured. Results use statement snapshots under the
existing default transaction isolation; the next read incorporates concurrent source changes.

Result-derived Club award state is restricted to Admins/Moderators to avoid leaking historical
hidden results after visibility changes. Saved privacy classification also protects retired versions.
Members receive only current private definition cards with masked state, independent of earned rows;
retired private award rows are omitted. Hidden Selection results mask Perfect Split for operators
too, including older earned versions. Individual-rating flags do not mask average/count-derived
criteria: Club averages and received counts remain available. Award records remain stored.
Notification production and resolution recheck the same Selection keys.
Personal Hot Take evaluates only currently accessible
Completed results. World Tour uses the configured catalog's cached production countries. TheTVDB's
client maps production-country records from its existing extended request into uppercase codes for
the composite catalog; TMDB maps two-letter codes in its separate provider cache. The nullable
metadata field defaults to null when absent in older cache rows. Silent Era uses known release years
before 1930. Missing facts add no evidence. The shared shelf renders Club and personal summaries with
local status filters, counts, progress, versions and calculation explanations. The Library retains
its existing statistics summary above the Achievements tab. An async summary component and tab
content render concurrently, with independent read-failure recovery and a shared timeout policy. Hosted preview and
owner visual acceptance are still pending.

### Club inactivity

The existing deadline worker also reconciles active, non-deleted Clubs. `Club.lastActivityAt` is
the durable schedule, indexed with lifecycle. Creation, successful audited Club/Session commands,
Nomination submissions, Selection ballots and Session Ratings advance it inside their existing
Club lock and transaction. Reads, personal Library activity, automatic phase transitions and
billing reconciliation do not. The additive migration backfills the latest creation, audit and
submission timestamp; later audit retention cannot erase this clock.

Each candidate is rechecked under the Club row lock using the current Admin's subscription
projection and the poll's clock: 180 days Free / 360 days Pro. The final seven days produce an
Admin warning. Expiry sets `ARCHIVED` and notifies all active members, including the Admin.
`ClubInactivityDecision` records the system action without attributing it to a human. Its unique
Club/activity/interval/stage key deduplicates warnings and archive decisions. Decision, lifecycle
and notification intent commit atomically; open Session progress versions advance so mounted pages
refresh their read-only controls. The next poll retries a failed transaction. A missed
warning window does not delay an overdue archive. Existing preferences and email suppression
still apply. Safe `inactivity.outcome` / `inactivity.failure` logs contain IDs and bounded errors.

The worker never deletes data or changes ownership, membership or subscription state. The
existing Admin-only reactivation checks the administered-Club limit and records fresh activity.
Restored Pro alone never reactivates a Club. The API and worker require migration 51 before
starting. There is no new process, provider call, dependency or environment variable. Local
engineering evidence lives in the [Phase 20 reference](_docs/phase-20-billing.md#inactive-clubs--74);
exact-SHA hosted owner acceptance remains separate.

### Durable notification intent

Phase 18 adds `SESSION_PARTICIPANT_REMOVED` with additive enum and notification-shape migrations.
It notifies the removed member in the inbox; personal Session invitations no longer exist, so no
targeted-invite producer is added. Audited Club/start actions omit actor
self-notices, while Admin transfer retains the former Admin's role-change notice. Achievement
awards still originate from view evaluation.

Live Session starts and Club archive/reactivation target active Club members other than the
audited actor. Phase events target accepted participants with active Membership; NOMINATION_STALLED
targets current Admins/Moderators. Membership audit events target the affected User when actor and
subject differ; Admin transfer also notifies the former Admin. Past imports emit no start alert.

Migration 34 adds Notification, NotificationPreference and NotificationDeliveryAttempt; migration 38
drops the per-attempt table and the email request hash in favour of the delivery row. Apply it
before the updated API and deadline worker. Per-attempt history is removed; delivery counters and
the latest failure remain.

Session transitions, audited Membership/Club changes and new achievement awards record intent in
their existing transaction. Notification writes failing roll back the source mutation. The
per-recipient/event/source UUID/occurrence unique index handles concurrent replay; phase/deadline
versions distinguish repeated Session events. First-write preferences and delivery rows survive
retries.
Existing SessionProgressEvent records retain their role (live progress and the Early Bird
achievement's Selection opening time); they are not a second inbox. Only future writes produce
Notifications.

The authenticated preference GET/PUT API is private/no-store, derives identity from the session,
and validates strict shared contracts. Optional defaults are in-app on/email off; transactional
BILLING_SERVICE is mandatory on both channels. The database also rejects disabled mandatory rows.
Preferences apply prospectively. Eligible email intent has one `NotificationEmailDelivery` row
per Notification; the Phase 17 email worker claims and retries that row using its saved counter
and idempotency key.

Only typed references and delivery/read metadata are stored. There is no payload JSON or copied
entity content. Entity UUIDs intentionally have no foreign keys: deletion retains generic inbox
history. Recipient deletion cascades private notifications, attempts and preferences. The internal
projection checks the recipient's current account, Club Membership, source existence, award owner
and saved privacy classification before returning static copy and a canonical relative link.
Deleted/private sources share one unavailable message without a link or exposed entity UUID.
Private Club awards only fan out to current Admins/Moderators. Inactivity is produced by the Club worker above; billing is produced by the billing module. No worker, broker, provider call, environment or dependency is
added. #61 owns inbox/read state/SSE; #62 owns templates, authorization rechecks at send time,
provider idempotency using Notification UUIDs, retries and suppression.

### Notification inbox and refresh transport

`GET /notifications` returns the signed-in recipient's in-app rows and authoritative unread count.
Strict queries accept a limit from 1 to 50 (default 20) and an optional recipient-owned cursor.
Descending `(createdAt, id)` pagination and projection run in one repeatable-read transaction;
suppressed rows never enter the inbox. `POST /notifications/:id/read` and
`POST /notifications/read` preserve the first read timestamp and accept no User selector.
Responses are private/no-store. Existing entity and file routes retain their own authorization.

`GET /notifications/stream` sends a refresh on connection and when Redis reports a change for
that recipient. Each backend subscribes to an environment-scoped channel carrying only recipient
UUIDs and forwards matching signals to all local connections. REST remains the authorization and
content boundary. The stream rechecks its original session before each event and every thirty
seconds through a named heartbeat. Heartbeats do not request inbox state. Nest disables caching,
transformation and proxy buffering and unsubscribes disconnected clients.

The product shell reads REST initially, on stream open/message, reconnect and focus, plus every
five minutes to recover missed signals. Overlapping requests coalesce; a change received during
a request schedules one follow-up. Pagination stays loaded. PostgreSQL is authoritative; Redis
has no replay or durable notification data.

The concrete notification transaction wrapper collects newly inserted in-app recipients, then
publishes after Prisma commits. Club, Session, achievement and deadline-worker producers reuse
it; read-state updates publish after their database write succeeds. Rollbacks and duplicate intent
send no signal. Separate official Node Redis publisher/subscriber connections use bounded commands,
no offline publish queue and the client's automatic reconnect/resubscription. Broker failure is
logged without connection details and never fails a committed business action. See
[ADR-019](_docs/decisions/README.md#adr-019--distribute-notification-invalidation-through-redis-pubsub).

Local, CI, preview and deployment definitions include an ephemeral Redis service. Deployment
Compose confines Redis to the project-scoped internal `notification-signals` network with only
backend and worker; those consumers retain their existing `dokploy-network` connections. Frontend
and release do not join the Redis network. Compose supplies the environment-specific `REDIS_URL`
without a new operator value. Redis publishes no host port and has no configured persistent volume;
snapshots and AOF are disabled. ADR-019 narrowly amends ADR-007 for reconstructable signals only,
not managed PostgreSQL or future durable queues. API startup
and business actions remain available during broker outages. This repository change does not
authorize shared-environment deployment or production activation. Exact-head hosting and owner
visual acknowledgment remain pending for #61. Settings preferences UI and email dispatch remain
with their owning work.

### App Admin overview

The `admin` module serves `GET /admin/overview` with private/no-store caching. Global session
authentication precedes a service-level database check of ACTIVE/App Admin inside a repeatable-read
transaction; aggregate reads follow that check. `/admin` renders its shell only after the protected
projection succeeds. `/account` includes the caller's app role so shared account/mobile navigation
can expose Admin entry. Navigation grants no access.

The response contains platform totals, UTC activity counts, monthly Pro/Free mix, an explicitly
estimated MRR, billing projection freshness and existing database/object-storage readiness results.
It contains no User/Club identifiers, names, private content, provider identifiers or failure bodies.
There is no Admin stream, cache, new worker or direct provider call. Refresh is explicit; billing
uses its existing reconciliation process. See [metric definitions and freshness](_docs/phase-21-admin.md#metric-definitions-and-freshness).

### App Admin Club operations

The `admin/clubs` services provide a bounded repeatable-read Club search/usage projection and
an active-member transfer-target projection. Each checks ACTIVE/App Admin; these endpoints grant
no access to ordinary private Club routes or contribution content. `/admin?tab=clubs` uses the
existing protected shell and shared table/dialog primitives.

`PUT /admin/clubs/:clubId/operation` validates a strict shared discriminated request and exact
Club-name confirmation. Request UUID and target entitlement advisory locks precede Club and
sorted actor/target User locks. Transfer demotes the prior Admin and promotes an eligible active
member atomically, retaining the partial unique Admin index, the existing target entitlement
limit and member-limit recovery policy. Account subscriptions never move. Club audit/notification
intent and the Admin receipt commit with the role change. No new Membership is created.
Deletion refuses every Session history row and atomically archives a soft-deleted tombstone,
removes active Memberships and revokes pending invitations. Tombstone metadata and its inaccessible
avatar reference remain; there is no new media-erasure worker or retention policy.

Migration `20261201000000_admin_club_operations` extends the existing AdminAuditEvent with Club
transfer/delete actions and previous/new owner UUIDs. Club UUIDs occupy `targetId` for these
actions. Names, provider data and free text are excluded. Same-command UUID replays return the
original immutable receipt without reversing later work; mismatched reuse conflicts. Personal
archives include affected-owner receipts without peer UUIDs. No dependency, environment setting,
provider mutation or process is added. See [Phase 21 boundaries and review](_docs/phase-21-admin.md#club-ownership-and-deletion--77).

### App Admin User operations

`GET /admin/users` rechecks ACTIVE/App Admin before a bounded, repeatable-read name/email/status
search. Its strict shared query and 25-row projection expose only account identification, app
role/status, registration time, current plan and live Membership count. It excludes ANONYMIZED
accounts and deleted Clubs and makes no provider calls.

`PUT /admin/users/:userId/status` locks actor/target User rows in UUID order, rechecks the actor,
compares the exact typed display name, changes only account status, revokes all sessions on
suspension and writes AdminAuditEvent atomically. The caller's UUID request ID is its receipt key;
replays return the original outcome and cannot undo a later command. Reinstatement requires new
sign-in and grants no roles, Memberships or restored sessions. Audit rows retain only UUID
references, action, changed flag, revoked count and timestamp; updates are rejected in PostgreSQL.
Personal archives include own outcomes without peer UUIDs. Audit retention remains #78.

Migration `20261130000000_admin_user_status` also share-locks and requires an ACTIVE User for
AuthSession inserts/updates. This serializes racing sign-ins with suspension. Existing request
and stream authorization remains authoritative; already-authorized work is not cancelled.
Both Admin APIs use private/no-store responses. `/admin?tab=users` reuses the protected shell and
shared controls with server filtering/paging and typed confirmations for both status directions.
No new dependency, environment setting, worker, provider call or Club/billing mutation is added.
See [Phase 21 interfaces and verification](_docs/phase-21-admin.md#user-suspension-and-reinstatement--76).

### Application settings and Admin audit retention

`GET/PUT /admin/settings` use private/no-store responses and recheck ACTIVE/App Admin in
the database. A singleton ApplicationSettings row holds registration, maintenance, new-Club
Free member limit, catalog freshness and Admin-audit retention. The strict shared command
contains an expected revision, UUID request ID, exact `SAVE SETTINGS` confirmation and values.
Actor share-lock then singleton update-lock serialize authority, optimistic revision, mutation
and immutable before/after AdminAuditEvent receipt. Same-command retries return the original
receipt even after later edits; mismatched UUID reuse and stale revisions conflict. The revision
advances for every accepted command, including a no-op. Retention bounds receipt replay.

Auth hooks give safe denials; database triggers serialize in-flight account/session inserts
with setting changes. Registration closure blocks new accounts only. Maintenance also blocks
new non-admin AuthSession inserts; existing session updates and App Admin sign-in remain
available. Provider-verified email remains a fixed registration rule. New Club inserts snapshot
the current Free limit; existing Clubs retain 8 after migration. Pro remains 16; downgrade,
adminless recovery, invitation capacity and new-work access use the Club's saved Free limit.
Billing summary and Free Club choice projections include each Club's saved `freeMemberLimit`
and effective `memberLimit`; Subscription usage and downgrade guidance use those values.

MoviesService reads persisted freshness on cache hits before deciding whether the requested
search/detail needs a provider call. No queue, database sweep or additional provider probe is
introduced. `CATALOG_REFRESH_HOURS` is retired; `CATALOG_STALE_HOURS` remains a deployment
bound for transient fallback and must be at least 48 hours. See ADR-022.

The existing deadline worker runs AdminAuditRetention: at most 1,000 expired AdminAuditEvents
per hourly sweep, strictly older than the persisted 30/60/90-day cutoff. A settings share-lock
and cleanup row update-lock serialize settings and parallel workers. Deletion and the durable
last-success timestamp/count commit together; errors propagate to the existing worker logger.
No other audit, Club, Session or billing row is deleted. A backlog can take several hourly batches.

Settings indicators use one repeatable-read snapshot: configured catalog source/enablement,
latest search/detail cache write across all sources, active-Club due Nomination deadlines,
pending/failed email deliveries, pending billing receipts, and last successful audit cleanup plus
remaining eligible count. They disclose no identities, credentials, provider IDs or failure bodies.
These observations do not assert provider availability or worker liveness; explicit reload reads
current values. Existing overview readiness and billing freshness remain available. No new
process, dependency, infrastructure service or environment variable is added.
