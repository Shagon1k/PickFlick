# Phase 21: App Admin operations

This implementation note covers [#75](https://github.com/Shagon1k/PickFlick/issues/75),
[#76](https://github.com/Shagon1k/PickFlick/issues/76),
[#77](https://github.com/Shagon1k/PickFlick/issues/77), and
[#78](https://github.com/Shagon1k/PickFlick/issues/78).
Project 3 owns task status. Roadmap Phase 21 owns acceptance; this document does not accept the
phase or the required owner visual review.

## Overview boundary — #75

`GET /admin/overview` and `/admin` deliver a read-only operational overview. Existing database
sessions authenticate requests. The service re-reads the actor's active status and App Admin role
inside the same repeatable-read transaction as the aggregates. Caller-supplied roles and identifiers
have no effect. The page waits for the protected projection before rendering Admin chrome; normal
Users see an access-denied state, anonymous visitors return through Login, and failed reads offer
retry without operational data. The existing own-account `/account` projection also includes
the caller's read-only app role for navigation.

The #75 overview delivery introduced no Admin SSE or user/Club management actions. Existing
notification SSE remains recipient-scoped and carries no Admin projection. User operations are
covered below under #76; Club operations belong to #77, and settings/audit retention plus expanded
job/provider indicators to #78. Unimplemented endpoints return 404. The #75 delivery added no
schema, migration, environment variable, billing provider call, external tracker, role assignment,
billing mutation or dependency.

## Metric definitions and freshness

All periods use UTC. Each request reads one consistent PostgreSQL snapshot without an application
cache. `generatedAt` is the snapshot's application timestamp; health probes run immediately after
that transaction. The page retains its snapshot until navigation or **Refresh overview**. It never
claims live updates; offline refresh reports an error and preserves the displayed snapshot.

| Metric                             | Canonical source and meaning                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Total users                        | Users whose status is not ANONYMIZED; suspended accounts remain included.                                                                                                                                                                                                                                                                           |
| Total Clubs                        | Clubs with no `deletedAt`; archived Clubs remain included.                                                                                                                                                                                                                                                                                          |
| This-month additions               | The same populations with `createdAt` on/after the current UTC month start. These are counts, not growth percentages.                                                                                                                                                                                                                               |
| Active subscriptions / Pro monthly | The existing `getSubscriptionPlan` paid-through resolver: non-null status other than PENDING/ENDED and `paidThrough` strictly after the snapshot time. Cancelling, paused and overdue accounts retain already-paid access.                                                                                                                          |
| Free                               | Total users minus current Pro access. There is no annual offer.                                                                                                                                                                                                                                                                                     |
| Monthly recurring revenue          | Estimate of €5 per currently paid, ACTIVE, non-cancelling subscription. Excludes paused/overdue accounts; before taxes, refunds and fees. This is not a provider revenue report.                                                                                                                                                                    |
| Today's activity                   | Counts of non-anonymized registrations, non-deleted Clubs created, Sessions created in non-deleted Clubs (including imports/cancelled Sessions), and BillingAuditEvents for non-anonymized accounts since UTC midnight. No names, content, entity IDs or event metadata are returned.                                                               |
| Billing freshness                  | Oldest non-null `lastReconciledAt`, never-reconciled count, due count (`nextReconcileAt <= generatedAt`) and failure count among subscription accounts linked to a provider customer for non-anonymized accounts (including pending Checkout reconciliation); plus all pending BillingEvents. No provider IDs, error text or payloads are returned. |
| Health                             | Existing database/object-storage readiness probes, with their two-second deadlines and bounded up/down results. This does not assert worker or provider availability.                                                                                                                                                                               |

Billing follows the existing five-second worker sweep and fifteen-minute successful reconciliation
schedule; failures retry after one minute. Backlog and provider outages can extend that interval.
The overview makes due/failed/pending work visible rather than promising a fixed provider SLA.
Paid-through expiry still changes Pro/Free counts on the next overview request without waiting for
provider recovery. Reading this page never reconciles billing or changes provider state.

## Design sources

Compare the rendered overview against `design/prototypes/admin-panel.html`, the exact design
contract and `responsive-baselines.html` at 390 and 1440. Desktop retains the heading, identity,
sidebar, continuous four-cell statistics strip and activity/subscription panels. Mobile has a
two-by-two statistics grid, stacked panels and a fifth Admin navigation entry with the shared
film-strip focus/dismissal behavior. Tables scroll locally. Current DESIGN.md header/footer
refinements supersede the prototype's older header. Only Overview was navigable in the #75 delivery;
the prototype's unbuilt management panels are not simulated. Aggregate activity replaces named
fixture events for privacy; monthly Pro/Free replaces the annual-plan fixture. Health/freshness is
an additional section required by #75.

## Verification and acceptance handoff

Verified during the #75 issue-scoped run:

- 24 integration tests across Admin, authentication and account APIs pass against isolated local
  PostgreSQL. Coverage includes forged roles/selectors, anonymous entry, role removal,
  suspension/revocation, read-only role projection, paid-through expiry, cancelling/paused/overdue
  access, anonymized/deleted exclusions, and saved provider-state reconciliation.
- The 22 focused Admin/shared-navigation browser checks pass in the pinned Linux Playwright image.
  The Admin page has no axe violations or page overflow at 390, 768, 1024 and 1440px. Loading,
  empty, denied, unavailable, offline and delayed states remain explicit; keyboard menu focus
  and dismissal use the shared navigation contract.
- New populated overview baselines at 390 and 1440 and updated Admin/shared product shell captures
  were generated in the pinned image and inspected against the rendered canonical prototype.
  The comparison corrected the statistics strip's height and revenue wrapping; it preserves
  the desktop/sidebar and mobile/grid/panel composition. Current header/footer refinements,
  aggregate activity, monthly-only billing and the additional health section are documented above.

The delivery checks pass:

| Check                                     | Result                                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm verify`                             | Pass: production audit, ESLint/Stylelint, knip, formatting, types, 788 unit tests in 80 files, and build.                             |
| `pnpm test:ui:smoke` in the pinned image  | 159 passed.                                                                                                                           |
| `pnpm test:ui:visual` in the pinned image | 128 passed, with zero pixel tolerance retained.                                                                                       |
| Final long-name CSS/test follow-up        | 10 final Admin contract checks pass, including the long-name regression. Scoped Stylelint, ESLint and root test type-check also pass. |

The long-name diagnostic showed that an 80-character name could consume the desktop identity
column and collapse the heading. The identity now wraps within a bounded column, preserving the
canonical composition. This changes no role or authorization behavior. The temporary PostgreSQL
container and its fixture volume were removed after integration checks; existing local services
were left running.

The exact pushed head must be hosted on a preview and the owner must acknowledge its visual review
before #75 can be accepted. A local screenshot or passing CI does not satisfy that checkpoint.

## User suspension and reinstatement — #76

The authorized scope is User search/status, confirmed suspension/reinstatement, immediate
AuthSession revocation, retry safety and AdminAuditEvent records. Club operations, app settings,
role assignment, billing mutations and audit retention scheduling remain with their owning issues.

### Interfaces and guarantees

- `GET /admin/users` requires an ACTIVE App Admin in its repeatable-read transaction. Strict
  queries accept `q` (trimmed, up to 200 characters), `status=ALL|ACTIVE|SUSPENDED` and a positive
  `page` up to 100,000. Name/email search is literal and case-insensitive. Results exclude
  ANONYMIZED accounts, sort by name then UUID, clamp stale pages, and return at most 25 rows.
  Only UUID, name/email for identification, app role, current plan, live Membership count,
  registration date and status are projected. No photos, provider data or private contributions
  are read for this projection. Club counts exclude deleted Clubs.
- `PUT /admin/users/:userId/status` accepts only `{ requestId, status, confirmation }` with a UUID
  request ID, ACTIVE/SUSPENDED status and the exact current display name. Query selectors reject.
  The transaction locks actor/target User rows in UUID order and rechecks ACTIVE/App Admin before
  reading the target or a receipt. It rejects missing/anonymized targets and mismatched names.
- Status change, deletion of all target AuthSessions and the audit receipt commit together.
  Reinstatement changes only status; old sessions, Club roles/content and subscriptions are
  preserved in their intended state. It grants no new Membership or app role. Self-suspension
  follows the same rules and ends the acting Admin's access too.
- The request UUID is the audit event's primary key. Repeating the same actor/target/action
  returns its receipt without repeating the operation, even after a later opposite command.
  Reusing it for another command returns a conflict. A fresh request for the already-current
  status records a no-op outcome. Receipts describe the original operation; refresh shows current
  state. Retention scheduling is #78; once a receipt is purged, its replay guarantee ends.
- Migration `20261130000000_admin_user_status` adds immutable-on-update AdminAuditEvent rows with
  actor/target UUIDs, action, changed flag, revoked-session count and timestamp. UUID references
  survive account anonymization without copying identifying profile data. Deletes remain possible
  for the separate retention workflow. Personal archives include own audit outcomes with peer
  UUIDs omitted. No new dependency, environment variable, process or provider request is added.
- The migration also replaces the AuthSession owner trigger with an ACTIVE check under a User
  share lock. Session inserts/refreshes serialize with suspension, including callbacks already
  in flight. Existing auth guards deny subsequent requests with revoked cookies at API, file,
  progress and stream entry boundaries. An open notification stream rechecks before every signal
  and at its existing thirty-second heartbeat. Requests authorized before suspension may finish;
  suspension does not cancel work already running.

### Design comparison

The exact sources are `design/prototypes/admin-panel.html` (Users panel and suspension dialog),
`design/prototypes/DESIGN.md`, `responsive-baselines.html` and current `DESIGN.md`. The Users view
uses `/admin?tab=users` in the existing protected shell. Desktop preserves the sidebar, full-width
search/status/count toolbar and seven-column bordered table. Mobile puts search above the
status/count row and scrolls only the table. Current shared header/footer and navigation refinements
supersede the older prototype. The fixture Support role is replaced by User. Both operations use
typed-name confirmation because Roadmap Phase 21 overrides the prototype's immediate reinstatement.

The implementation reuses TableSearch, Select, Avatar, Button, ConfirmDialog, Alert and bounded
HorizontalScroll. Table's management variant hides its accessible caption visually, preserves the
830px column composition and vertically aligns cells. The management dialog variant retains the reference
header divider, separate revocation warning and stacked mobile actions while reusing the shared
focus, input and button primitives. The inline success Alert visibly reports the receipt and
announces it politely, even when a status filter removes the row. Status dots, green Active text
and gold semibold Pro labels follow the canonical scanning cues using shared tokens.
Paging and explicit refresh are necessary for the bounded server projection. Offline/error
feedback preserves confirmation input and its request UUID so a lost response can be retried.
The action retains an explicit focus destination until both dialog exit and the Users refresh
finish, then returns focus to the available row action or to search if a status filter removes it.

### Verification and acceptance handoff

Verified during the original #76 delivery under Node 24.15.0 and pnpm 11.25.0:

- Production dependency audit: no high/critical advisories. Existing lower-severity metadata and
  the previously approved exception policy remain unchanged.
- Full ESLint/Stylelint, Knip, Prettier, workspace/test type-check and production builds pass.
  All 791 unit tests in 80 files pass. These are the components of `pnpm verify`; native command
  sessions that ended with exit 143 are not recorded as successful runs of that combined command.
- 45 integration tests pass across Admin, authentication, account, notifications and personal
  archives against a new isolated local PostgreSQL database with all 52 migrations. A focused
  seven-test rerun strengthens the race check by observing the session INSERT waiting on a
  database lock before releasing suspension. Tests cover strict/literal search and paging,
  anonymous/forged/stale authority, confirmation, anonymized/missing targets, all-session
  revocation, old-cookie denial, fresh sign-in after reinstatement, preservation of Club/Session/
  Membership/subscription state, concurrent/lost-response replay, no-op outcomes, audit rollback
  and immutability, and peer-free archive projection.
- The Users panel and confirmation dialog were compared with rendered canonical references at
  390 and 1440px in the pinned Linux Playwright image. Four new captures and the overview's
  updated desktop sidebar were inspected. The full smoke selection passes 164 tests and the full
  visual selection passes 130 tests with zero pixel tolerance. The final User-only refinements
  (32px shared avatars, singular result count and receipt wording) pass all 16 focused Admin
  behavior checks. Their four focused visual tests also pass with the reviewed final baselines.

Browser selections reuse the base Playwright configuration and a mock-backed production server
in the pinned image; only automatic web-server startup is disabled. Builds and type generation
finish before browser runs. Earlier interrupted command sessions, overlapping artifact writers
and a server whose assets were invalidated by type generation are excluded from passing evidence.
The isolated PostgreSQL fixture container and its anonymous volume were removed; existing local
services were preserved.

### Review fix round 1 — 2026-12-01

The three captured review findings restore visible operation receipts, status scanning cues and
Pro emphasis. The filtered-row browser check verifies an unclipped, polite status region; the
flow waits for reinstatement's refresh before changing search. All 16 focused Admin behavior
checks pass. The 390/1440 Users and receipt renders were inspected against the canonical Users
panel and current Design rules. Only the two populated Users baselines change; both dialog
baselines remain byte-identical. All 130 visual checks pass in the pinned Linux image at zero
pixel tolerance.

The full smoke selection records 163 passes and one timeout in the untouched two-client
Nomination offline-recovery case. That case passes when rerun alone with one worker; the
failed full run is retained as a verification limitation.

Full ESLint/Stylelint, Knip, formatting, workspace/test type-check, all 791 unit tests and production
builds pass. `pnpm verify` stops at the production dependency audit on the unaccepted critical
`cross-spawn` advisory `GHSA-ghv9-86vm-4v8m`. Dependencies and the exception policy are unchanged
in this bounded UI review fix.

### CI repair attempt 1 — 2026-12-01

Run `46611406682` fails the Admin Users dialog contrast scan at 768 and 1440px, with a flaky
1024px result. The scan starts immediately after reopening the fading dialog. It now calls the
existing `settle(page)` helper before axe measures contrast, retaining every accessibility and
behavior assertion. Application styles, authentication, rate limits and screenshot baselines
are unchanged.

The Delivery gate also reports `GHSA-ghv9-86vm-4v8m` in `cross-spawn@7.0.6`. The lockfile alone
moves it to the published `7.1.0` fix within both consumers' declared ranges. Frozen installation
passes, and the production audit reports zero high/critical vulnerabilities. No override or
exception-policy change is needed; see [Security](security.md#dependencies-and-supply-chain).

Verification under Node 24.15.0 and pnpm 11.25.0:

- `pnpm verify` passes, including all 791 unit tests, type checks and production builds.
- Both installed `cross-spawn` consumers resolve `7.1.0` and successfully spawn Node.
- All six focused Admin Users behavior checks, all 164 smoke checks and all 130 visual checks
  pass in the pinned Linux Playwright image without retries. Pixel tolerance remains zero.
  The container uses its own network because the host's UI test ports are already occupied;
  those processes are left running. The abandoned temporary-copy setup and interrupted native
  verification run are excluded from passing evidence.

### Review fix round 2 — 2026-12-01

Users waits for both dialog exit and refresh completion before restoring focus. It returns to an
available row action or to search when filtering removes the row, then consumes the saved
destination so later refreshes do not move focus again.

A browser regression holds the refresh response until the dialog has fully exited. It reproduces
lost search focus on source `64ea7feb` and passes with the fix, covering retained and removed rows
at 390 and 1440px. All 24 focused Admin checks pass in the pinned Linux Playwright image, including
keyboard cancellation, axe and existing screenshot comparisons. `pnpm verify` passes the production
audit, full ESLint/Stylelint, Knip, formatting, workspace/test types, 791 unit tests and builds.
The ordinary success flow waits for focus return before editing search; all 168 smoke checks pass.
The full visual run records 128 passes and two 661-pixel mismatches in the untouched mobile
Watching operator and Completed history captures. Both pass when rerun alone with one worker;
the failed full run remains a verification limitation. Pixel tolerance remains zero.
No screenshot baseline, dependency, infrastructure or authorization behavior changes.

The exact pushed head must be hosted on preview and the owner must acknowledge the required
visual review before #76 is accepted. Local checks do not satisfy that owner checkpoint.

### CI repair attempt 2 — 2026-12-01

Run `46645608275` fails UI smoke because the Club Ratings **Previous page** label locator
matches two links during streaming. The log identifies one accessible link; the other is retained
hidden markup. Delivery gate fails because UI smoke is required. The assertion now locates the
accessible link by role, following the existing streaming-route test rule, and still checks
`aria-disabled="true"`. Application code, authentication, rate limits, assertions, required check
coverage and screenshot baselines are unchanged.

All eight Club Ratings checks pass three repeats (24/24) without retries in the pinned Linux
Playwright image under Node 24.15.0 and pnpm 11.25.0. The container uses its own network because
the host's UI test ports are occupied; those processes remain untouched.
The full smoke selection also passes all 168 checks in that image without retries.
`pnpm verify` passes the production audit, full ESLint/Stylelint, Knip, formatting, workspace/test
types, all 791 unit tests and production builds. New-head CI and exact-head hosted owner visual
acknowledgment remain required.

## Club ownership and deletion — #77

Run `r_0e4126a07941d702335b` implements narrow Club operations in the existing Admin shell.
Project 3 owns live status. Exact-head hosted preview and owner acknowledgment remain required
before acceptance. No phase checkbox is accepted by this note.

### Interfaces and safety boundaries

- `GET /admin/clubs` accepts strict `q`, `plan=ALL|FREE|PRO`, and `page` filters. It searches
  Club/current Admin names literally and case-insensitively, sorts by name/UUID, clamps stale
  pages and returns at most 25 rows. Each repeatable-read snapshot rechecks ACTIVE/App Admin.
  Rows contain Club UUID/name/lifecycle/creation date, current Admin UUID/name, active Membership
  count, total Session count (including cancelled history), and the existing paid-through plan.
  Descriptions, media, contribution data, email and provider identities are excluded. There is
  no Admin SSE; refresh is explicit. Deleted Clubs are excluded.
- `GET /admin/clubs/:clubId/targets` projects UUID/name for current ACTIVE non-Admin Memberships
  whose accounts remain ACTIVE. It grants no Membership or private Club access. Suspended and
  anonymized accounts and departed members are excluded. A target list is advisory: the command
  rechecks eligibility under locks.
- `PUT /admin/clubs/:clubId/operation` accepts a strict discriminated request: UUID `requestId`,
  exact current Club-name `confirmation`, and `action=TRANSFER` with UUID `newOwnerId`, or
  `action=DELETE`. Query selectors reject. The command serializes the request UUID, the new
  Admin's existing administered-Club limit key for transfer, the Club, then actor/target User
  rows in UUID order. This matches Club/Session, account-deletion and suspension lock ordering.
  ACTIVE/App Admin is re-read before target or receipt disclosure.
- Transfer accepts only a current active member with an ACTIVE account. The previous Admin
  becomes a Member; the target becomes Admin. An adminless Club can recover to a current member;
  arbitrary User assignment and new Membership creation are excluded. Active Clubs check the
  target's existing administered-Club limit. Archived Clubs stay archived; reactivation retains
  its own limit check. Membership/Session IDs, participation and history remain unchanged.
  The existing partial unique index still prevents two active Admins. Both affected members
  receive existing role-change notifications; an App Admin outside the Club receives no Club
  notification or new private access.
- Subscriptions and invoices remain with their accounts. No provider request, payment change,
  cancellation or refund occurs. Club entitlements immediately follow the new Admin's existing
  paid-through projection. A Club exceeding the resulting member limit keeps history and existing
  participation; established access rules restrict new work and allow roster recovery.
- Deletion retains Roadmap's no-Session-history rule, including cancelled/imported history.
  Under the Club lock, it archives the soft-deleted tombstone, removes every active Membership
  and revokes pending invitations in the same transaction as the Admin receipt. Existing member
  and invitation reads deny access after commit. The tombstone retains Club metadata, including
  its inaccessible avatar object reference; this operation does not claim physical media erasure.
  Metadata/audit retention scheduling belongs to #78 and the privacy review. It never removes
  Session history, personal ratings/accounts or subscriptions.
- Migration `20261201000000_admin_club_operations` adds Club actions and nullable previous/new
  owner UUIDs to the existing immutable-on-update AdminAuditEvent. `targetId` identifies the
  Club for these actions; profile names and provider data are not copied. The UUID request ID
  is the receipt key. Same actor/Club/action/target replays return the original result, including
  after deletion or a later transfer; another operation with that key conflicts. Fresh transfer
  to the current Admin records a no-op. Receipt retention bounds the replay guarantee.
  Audit failure rolls back roles, lifecycle, invitations and notification intent together.
  Personal archives include receipts involving the requester as actor, target or affected owner,
  while continuing to omit peer identifiers.

### Design comparison

The exact sources are `design/prototypes/admin-panel.html` (Clubs table and transfer/delete
confirmations), `design/prototypes/DESIGN.md`, `responsive-baselines.html` and current `DESIGN.md`.
Rendered references and application views were inspected at 390 and 1440px. Desktop keeps the
218px sidebar, bounded seven-column table, search/plan/count toolbar and paired row actions.
Mobile puts search above plan/count, retains table-local scrolling and uses the existing Admin
film strip. Shared current chrome, focus treatment and footer supersede the older prototype.
The implementation uses Table, TableSearch, Select, Avatar, Button, Modal, TextInput and Alert.
Dialogs keep the header divider, consequence note, exact-name input, owner selector and final
separate danger action; mobile stacks actions. Additional effect copy follows the actual history
and billing rules. No default target is selected. Pagination/refresh and lifecycle/adminless cues
support the bounded operational projection. Prototype permanent-history deletion copy is
superseded by Roadmap's no-history rule and audit tombstone.

### Verification and acceptance handoff

Verified under Node 24.15.0 and pnpm 11.25.0:

- All 53 migrations apply to a new isolated local PostgreSQL `pickflick_test` database.
- `pnpm verify` passes: production audit (zero high/critical findings), ESLint/Stylelint, Knip,
  formatting, workspace/test types, 791 unit tests in 80 files, and production builds. Final
  journey-file lint and root test type-check also pass.
- 44 selected integration checks pass across Admin, notifications, account deletion and personal
  archives. Final focused reruns pass all nine Club-command checks, including uppercase UUID
  replay and the observed Club-lock race, and all three archive checks, including both affected
  owner projections without peer identifiers. Invalid authority/targets/names, literal search,
  bounded paging, entitlement limits, audit immutability, retry receipts and audit-failure rollback
  are covered.
- `tests/journeys/admin-clubs.spec.ts` passes through the production frontend and real API,
  using Better Auth test-plugin sessions against the isolated database. It verifies denied
  non-Admin entry, transfer with one Admin and unchanged Session history, history-deletion
  rejection, successful empty-Club deletion, revoked member/private access and persisted receipts.
- All 26 focused Admin browser behavior checks pass in the digest-pinned Linux Playwright image.
  They include axe and page overflow at 390/768/1024/1440, keyboard confirmation/focus return,
  history rejection, filters, empty/denied/offline states and a committed lost-response retry.
  The scan waits for the fading owner listbox to leave the accessibility tree; hidden Select
  listboxes remain mounted. No accessibility rule, pixel threshold or application control is weakened.
- Six focused visual checks pass during baseline generation. All six new Club/table/dialog PNGs
  at 390/1440 and the two changed desktop Overview/Users captures were inspected against rendered
  references. Medium shared avatars and wrapping dates retain the reference scanning cues and
  keep row actions visible. Existing User dialog baselines remain unchanged; the two existing-image
  differences are the new Clubs navigation entry. Screenshot comparison still uses zero tolerance.

The full mock-backed smoke selection passes all 173 checks. The full visual selection passes all
132 checks at zero pixel tolerance.

Browser runs reuse the repository configurations with an alternate API loopback port and automatic
web-server startup disabled. The full mock-backed selection uses the canonical browser port 41730;
an initial alternate-browser-port run failed an existing checkout fixture redirect to that port,
so it is excluded from passing evidence. No billing fixture or assertion was changed. Builds/type generation finish before serving browser assets. The
first container-to-host attempts could not reach the separate rootless network; later runs put
both servers and browsers in the pinned environment. Interrupted command sessions and transient
failed scans are excluded from passing evidence.

The isolated PostgreSQL fixture container and its anonymous volume, real-API journey container
and mock-backed browser container were removed. Existing local services were preserved; the
managed worktree remains for PR/owner review.

The exact pushed head still requires a hosted preview and owner visual acknowledgment. Local
engineering screenshots, CI and a Draft PR do not satisfy that acceptance checkpoint.

### CI repair attempt 1 — #77

Run `46677835192` failed at source head `d5da2bd875b527bd273c5d2bfa71c7fb0fcbfa93`:

- The Admin Club search integration test expected no Free Clubs after upgrading its fixture.
  CI also seeds `Synthetic Screening Club`, which remains Free. A new disposable seeded
  `pickflick_test` database reproduces the exact failure at line 92; the earlier empty-database
  verification missed it. Plan, deletion and adminless assertions now use the fixture's existing
  literal search filter, preserving the expected counts and fields without touching shared seed data.
- The Library empty-Ratings assertion matched two cells during streaming, including hidden retained
  markup. Both empty-state assertions now select the accessible cell by role, following the existing
  streaming-route testing rule. Visibility, error recovery and redirect assertions remain required.

The repair changes only these tests and this evidence note. Application behavior, authentication,
rate limits, CI coverage and visual baselines remain unchanged. The Delivery gate correctly failed
because integration and UI smoke failed; it needs no change.

Under Node 24.15.0 and pnpm 11.25.0, the focused Admin Club suite passes all four tests, and
the full integration suite passes all 450 tests across 49 files against the disposable seeded
database. The repaired Library smoke check passes three repeats with retries disabled in the
digest-pinned Playwright image, using the canonical test configuration and isolated container
network. `pnpm verify` passes the production audit, ESLint/Stylelint, Knip, formatting, all types,
791 unit tests and production builds. The disposable database container and its volume are removed;
existing services are preserved. New-head CI and exact-head hosted owner visual acknowledgment
remain required.

## Application settings and Admin audit retention — #78

The successor run preserves the owner's earlier decisions: on-demand catalog freshness with
no Movie queue (ADR-022), maintenance for new non-admin sign-in only, fixed provider-verified
email at registration, new-Club Free limit initially 8, and AdminAuditEvent retention choices
30/60/90 days with default 90. No public-copy, provider licensing or privacy sign-off is implied.

### Interfaces and operational behavior

`GET/PUT /admin/settings` require ACTIVE/App Admin and private/no-store caching. Strict commands
validate the whole settings value, UUID request ID, expected revision and exact `SAVE SETTINGS`.
An actor share-lock and singleton settings update-lock protect authorization and before/after
receipts in one transaction. Duplicate commands replay their immutable receipt; other payloads
with the same UUID and stale revisions conflict. Accepted no-ops also advance the revision.

Migration `20261204000000_application_settings` seeds singleton settings and cleanup status,
extends AdminAuditEvent with settings snapshots/revision, and saves each Club's Free limit.
Existing Clubs retain 8. New Clubs, including those initially Pro, snapshot the current default;
Pro keeps its existing 16 seats, and future Free access uses that Club's stored value. Auth hooks
and insert triggers apply the persisted registration/maintenance values, including callbacks in
flight. Existing AuthSession updates remain available during maintenance; suspension still blocks
all session writes. Catalog search/details read saved freshness only on request, without a crawl.

The existing deadline worker removes at most 1,000 expired AdminAuditEvents per hourly sweep.
Settings share-lock plus cleanup update-lock serialize parallel workers and settings changes.
Only records strictly older than the saved retention cutoff qualify. Deletion and last-success
timestamp/count commit together; failures reach the worker logger and leave success stale.
Remaining eligible count exposes backlog. Increasing retention cannot restore removed receipts;
Club/Session/billing audit and account/backup retention remain separate. No cleanup is run against
UAT or production by this task.

Operational indicators are an explicit repeatable-read snapshot: catalog source/enablement,
latest cache write across sources, due Nomination deadlines in active live Clubs, pending/failed
email deliveries, pending billing receipts, and cleanup success/backlog. No provider probe or
identity is returned, and these fields do not assert provider availability or worker liveness.
`CATALOG_REFRESH_HOURS` is retired from runtime configuration and Compose; the database owns
12/24/48-hour freshness. `CATALOG_STALE_HOURS` remains a deployment bound, now at least 48.

### Design and acceptance

Sources: `design/prototypes/admin-panel.html` Application settings, its exact design contract,
`responsive-baselines.html`, and current DESIGN.md. Two bordered sections retain heading/row
hierarchy, right-hand controls, a restrained save bar, desktop sidebar and mobile film-strip
navigation. Owner decisions replace the prototype's verified-email toggle, TMDB schedule and
month-based audit fixture text. Shared controls and typed confirmation provide keyboard/focus
behavior. Operational observations follow as a separate section.

Verified locally under Node 24.15.0 and pnpm 11.25.0:

- All 54 migrations apply to a new isolated PostgreSQL `pickflick_test` database. The complete
  seeded integration suite passes 457 tests in 52 files with private synthetic MinIO storage.
  This covers settings persistence/authorization/strict input, stale/concurrent changes, immutable
  before/after receipts, lost-response replay, audit-failure rollback, new-Club/Pro limits, auth hooks
  and database insert enforcement, and retention cutoff/concurrent sweeps with other history intact.
- Production audit, full ESLint/Stylelint, Knip and formatting checks pass. Workspace and root test
  types pass. The full unit suite passes 794 tests in 81 files and production builds pass.
  Exact-head CI is recorded in the PR acceptance evidence.
- The 60 auth-return allowlist checks include the exact Application settings return target. No
  arbitrary Admin query or authority selector is accepted. OAuth error copy also handles the
  callback's uppercase operational codes without rendering provider error bodies.
- New settings and confirmation captures at 390/1440 and the changed desktop Overview/Users/Clubs
  captures were inspected against rendered references. The comparison fixed clipped Select values,
  removed reserved empty help space and restored the compact section rhythm. Existing desktop
  changes add only the Application settings navigation entry. Shared current chrome/footer and
  the explicit operational snapshot remain intentional differences from the older prototype.
- The eight Admin visual checks pass in the digest-pinned Linux Playwright image. Axe and page
  overflow pass at 390/768/1024/1440. The complete local smoke selection passes all 180 tests
  and the full visual selection passes all 134 tests at zero pixel tolerance. The earlier
  overlapping-run artifact `ENOENT` failures are excluded from passing evidence.
- Compose rendering/topology checks pass. No dependency or new environment variable is added.
  No deployment, production mutation or broad audit/history purge is performed by this run.
  The exact pushed SHA must be hosted on preview and acknowledged by the owner before #78 is
  accepted. Implementation approval does not accept that checkpoint or any legal/privacy gate.

### CI repair — Rating fixture chronology

Run `47292297309` on source `6ac6619257d5ac0a36edb3f884a7f41e4bcd0490` passes static,
security, images, database integration, worker/E2E smoke and both full UI selections, but two
Rating journeys time out waiting for absent score controls. The trace confirms the pending radio
click; the failure screenshot shows Rating without a submission form. Their fixed screening date,
1 December 2026, has aged before Memberships created during the 4 December run. The existing
`predatesMembership` rule correctly excludes those participants; cleanup's context error masks
the original 120-second timeout.

The fixture now schedules its screening one day after setup, preserving the required order as
the clock advances. Production behavior, eligibility checks, assertions, timeouts, retries and
quality-gate coverage are unchanged. All three Rating journeys pass through the built frontend
and real API against isolated PostgreSQL/Redis/MinIO. Final full-journey and new-head CI evidence
belongs to [PR #220](https://github.com/Shagon1k/PickFlick/pull/220).

### Review round 1 — saved Club limits

The billing summary and provider-independent Free Club choice return each Club's saved Free
limit and effective current limit. Usage and selected-Club downgrade guidance consume these
values; the Free plan description refers to per-Club limits. Pro remains 16 members.

- All 54 existing migrations apply to a fresh disposable `pickflick_test` database. All 32
  focused Admin settings, Club tiers and billing API tests pass, including old/new Free limits
  of 8/10 and Pro capacity of 16 with the saved limits retained. The test container is removed.
- Full lint, Knip, formatting, workspace/root type checks, 794 unit tests and production builds
  pass. An overlapping Prisma generation invalidated one earlier root type-check attempt;
  the sequential repeat passes. The final browser test change also passes scoped lint/root types.
- The complete shared UI run records 184 smoke passes and 130 unchanged visual passes
  in the pinned Playwright image with two workers and no retries. Its only failures are the four
  expected Subscription copy captures. Those four Free/choice baselines at 390/1440 were compared
  with rendered `settings.html` and inspected, then regenerated; all six Subscription visual
  checks pass on the repeat at zero pixel tolerance. Across these runs, all 134 visual checks pass.
  The final four limit regressions also pass: Free capacities 10/6, Pro capacity 16, selected-Club
  guidance and saved-choice reload, with axe/overflow checks at 390/1440.
- `pnpm verify` stops at the production dependency audit: unaccepted high-severity
  `GHSA-w3gc-668g-rf8f` in the existing `cross-spawn` dependency. The lockfile and dependencies
  are unchanged; dependency remediation is outside this review item.

New-head CI and the exact-head hosted preview/owner acknowledgment remain unverified.

### #78 CI repair attempt 1 — 2026-12-05

Run `47535046250` fails Dependency security and Delivery gate on
`GHSA-w3gc-668g-rf8f` in `cross-spawn@7.1.0`; every other job passes. The authorized source
is PR #220 head `7162fa4253f1cb09a2b6022e0f4f34bca18a233f`.

The lockfile alone moves `cross-spawn` to the published `7.1.1` patch within both consumers'
existing `^7.0.6` ranges. Node requirements and dependencies are unchanged. No override,
exception-policy change or application change is needed; see
[Security](security.md#dependencies-and-supply-chain).

Frozen installation passes under Node 24.15.0 and pnpm 11.25.0. Both ESLint and
`foreground-child` resolve `7.1.1` and successfully spawn Node with literal arguments containing
spaces, quotes and shell metacharacters. The production audit reports zero high/critical
vulnerabilities. These checks run on Linux; the Windows-specific exploit is not reproduced locally.

`pnpm verify` passes: production audit, lint, Knip, formatting, workspace/root type checks,
all 794 unit tests and production builds. Integration and UI suites are not rerun locally for
this dependency patch; their required CI coverage is unchanged.

New-head CI and exact-head hosted preview/owner acknowledgment remain unverified. Project 3
status remains Human Review.
