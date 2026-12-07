# UI quality checks

The UI scripts build the web app, start it on loopback against a mock API
(`tests/ui/start-frontend-with-mock-api.ts`), and run Playwright in Chromium over
the public pages, Login, Club onboarding, Hub overview, settings, Club invitation states, the recovery
states, Hub membership restrictions and pending invitations, the `/ui-preview` component gallery,
live Session creation/edit/cancellation, member-only Session joining and roster
management, Nomination submissions and personal suggestions, immutable Selection ballots,
policy-filtered Selection results and early-close confirmations, historical Session Rating submission,
partial completion and permitted results, Completed facts/ratings/nomination disclosures, Hub
Sessions with concurrent Ratings and policy-filtered history scores, Club analytics and paginated
Ratings sorting at all four representative widths, and the seven `/shell-preview/*` shells.

Notification checks cover desktop/mobile read actions, pagination, focus and dismissal, axe,
overflow, two-tab updates, offline stream gaps, session expiry, loading/empty/error recovery and
lost browser action requests. They also cover persistent Club-frame navigation dismissal, reverse
Tab after a read action, heartbeat silence and reconciliation of overlapping signals. `notifications.spec.ts` includes smoke behavior at 390 and 1440px
and representative populated popover baselines at both widths. Compare the panel with the
canonical `app.html` notification popover and mobile Alerts panel before updating those baselines.

`admin.spec.ts` covers the protected overview at 390, 768, 1024 and 1440px, including axe,
page overflow, keyboard refresh, mobile Admin menu focus, denied/anonymous entry and
loading/empty/offline/error/delayed-billing states and long account-name layout. It keeps representative populated baselines at
390 and 1440. Compare these with `admin-panel.html`; the activity and subscription fixtures must
follow the privacy-safe aggregate and monthly-only definitions in
[Phase 21](phase-21-admin.md). The shared shell captures include the fifth mobile Admin entry. `admin-users.spec.ts` adds
User search/status, typed suspend/reinstate, focus return, offline/action-error/lost-response
recovery, axe and overflow checks, with populated Users baselines at 390 and 1440. Compare the
Users panel and dialog against `admin-panel.html` before updating them. `admin-clubs.spec.ts`
covers Club/owner search, plan filters, typed ownership transfer and no-history deletion, focus
return, retry/offline/empty/denied states, axe and overflow. Populated Clubs and both confirmation
dialogs have representative 390/1440 baselines; compare them with the canonical Clubs panel and
its transfer/delete dialogs. Roadmap's shared-history rule supersedes the prototype deletion copy.

`admin-settings.spec.ts` covers saved settings, typed confirmation, focus return, stale revisions,
lost-response retry, offline/denied/anonymous entry, axe and overflow at all four canonical widths.
Settings and confirmation baselines at 390/1440 follow the Application settings prototype with
owner-approved fixed verified email, request-driven catalog freshness and 30/60/90-day Admin audit
retention. Compare both reference and rendered views before changing these baselines.

`offline-guards.spec.ts` covers Club forms/avatar, visibility/moderator drafts, confirmations,
invitations, sign-in/sign-out and Club switching. It checks retained inputs, no offline request or
reconnect replay, deliberate retries and falsely-online request failure. `mobile-behavior.spec.ts`
sweeps critical surfaces at the four canonical widths and checks short dialogs, focus and simulated
display cutouts. `film-meta.spec.ts` verifies divider recovery when text metrics change inside a
fixed box; the earlier implementation fails this regression. These checks supplement the feature
suites and physical-device matrix.

## Run it

`pwa.spec.ts` checks the built manifest/icons/headers, launch authentication, anonymous-only worker
cache, account switching/Back, offline/reconnect, registration failure, deliberate installation,
and incompatible Server Action recovery without replay. It includes keyboard/axe and 390/1440
offline/notice baselines. Compare the feedback/button examples in `design-system.html`, recovery
typography in `error.html` and responsive baselines; there is no dedicated PWA prototype.
`pwa-lifecycle.spec.ts` serves the real worker on an isolated local fixture and rehearses two-tab
waiting, failed install, activation, rollback and same-URL removal. These are Chromium checks,
not physical-device or installed-mode acceptance. See [PWA operations](pwa-operations.md).

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test:ui:smoke
pnpm test:ui:contract
pnpm test:ui:visual
```

Run these commands, journeys and other frontend builds sequentially. They share
`apps/frontend/.next`; rebuilding while a test server is running invalidates its assets and Server
Actions.

`pnpm test:ui` runs the full suite. Playwright's `@smoke` tag selects PR behavior checks with
`test:ui:smoke`: security headers and CSP, Club switching and stale access, invitation sign-in
continuation and responses, member removal, landing accessibility, a pricing interaction, product shell navigation, global Movie search and read-only Movie Details at 390, 768, 1024 and 1440px, and overflow
at 1024px, plus full-cycle creation/edit/cancellation, keyboard pre-selected Movie creation, Session
privacy for non-members, accepted-roster leave, operator removal focus, and personal-suggestion nomination with privacy and submission locking, plus Selection completeness, keyboard scoring and immutable submission. Screenshot comparisons use the `@visual` tag;
`test:ui:contract` excludes it, and `test:ui:visual` selects it. The contract selection includes
accessibility, keyboard and touch interaction, security headers and CSP, responsive overflow,
reduced motion, and other behavior assertions.

The suite checks:

- axe accessibility rules at 390 and 1440 pixels;
- keyboard, focus, form constraints, live regions, menus, tabs, score controls, dialogs, and shell
  overlays (the gallery flow lives in `interaction.spec.ts`);
- 44px touch targets and locally scrolling dense regions;
- no horizontal page overflow at every breakpoint and gap width (390, 640, 768, 900, 1024, 1200,
  1440);
- exact screenshot matches at 390 and 1440 pixels (visual selection);
- collapsed motion when reduced motion is requested.

Viewports are defined once in `tests/ui/viewports.ts`. Visual captures include Movie Details,
Session creation, Nomination, Selection and its outcome, Watching and Rating,
Completed history and Hub history, Personal Rating and Watchlist editors, Club Ratings, Library
tables and statistics, and the shared achievement shelf alongside the existing coverage.
`tests/ui/phase-states-visual.spec.ts` reuses the behavior fixtures for these later states.
The Nomination viewport checks also assert the Session header variant and the two-column to
single-column layout change at 1024px. Hub checks verify that tab navigation keeps the upper frame
mounted without document navigation, the creation slide is last, Watching uses real film metadata,
and Manage Club aligns with the shared Call Sheet. Archived settings captures return to the top
after checking dialog cancellation, so sticky chrome does not move into the middle of a full-page
capture.

## Review a failure

Playwright writes screenshots, diffs, video, traces, and an HTML report under `test-results/`; CI
uploads them when the job fails. Open the report with:

```bash
pnpm exec playwright show-report test-results/ui-report
```

## Update baselines

Change baselines only after the rendered result matches the canonical design. Run this in the
digest-pinned Linux Playwright image used by CI, with Node 24.15.0 from `.node-version`:

```bash
pnpm test:ui:update
```

Inspect every changed PNG and rerun `pnpm test:ui:visual` in that image before committing. An
updated baseline is not proof that a visual change is right.

Add a representative reviewed capture at 390 and 1440 for each new screen in the same PR.
Add another state only for a materially different composition. Permissions, validation, errors,
empty results and saved feedback normally belong in behavior tests. Record the prototype and
review findings in the PR. Visual tests assert that the intended content has loaded before capture;
use fixed fixture dates for visible timestamps and statistics.

## CI

One UI job runs as a matrix. PRs select `UI smoke` and `UI visual` checks for affected areas;
main pushes and manual CI runs use the full `UI contract` and `UI visual` suites.

`scripts/run-ui-checks.mjs` compares the PR with its base using Git's merge base and passes test
file paths to the existing Playwright commands. It combines all affected areas:

| Changed source or baseline                                                               | Selected area                                                                                |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Marketing routes, contact API                                                            | Public pages                                                                                 |
| Club invitation routes (`/invite/club/[token]`)                                          | Club invitations                                                                             |
| Login routes                                                                             | Authentication                                                                               |
| Club routes (except Session creation), Club/invitation API                               | Club onboarding, Hub, invitations, members, settings, Ratings and Achievements               |
| Session routes/components/API, including `/clubs/[clubId]/sessions/new`                  | Session workflows, roster, Nomination, Selection, Watching, Rating, history and Hub          |
| Movie routes/API                                                                         | Movie search/details, Personal Rating and Watchlist                                          |
| Library routes, achievement component, Library/achievement/personal-rating/Watchlist API | Library, statistics, Achievements, Club Ratings, Movie Details and rating/Watchlist controls |

The compact later-screen visual file is included in each relevant product area. Changed test
specs run directly; feature baseline updates select their area too. Shared components/styles,
layouts, UI fixtures, contracts, configuration, dependencies, the selector and CI changes run all
smoke and visual checks. Unmapped frontend or UI test paths also run both full selections.
Documentation/backend-only changes skip mock UI checks; the other CI jobs still run.
The shared authentication adapter `src/api/auth-session.server.ts` runs both full selections.
A selected area with no tests carrying that suite's tag succeeds without starting the app.
The Git comparison trusts only the current checkout directory for that command because the CI
container user differs from the checkout owner. It does not change stored Git configuration.

All UI runs use Linux in `mcr.microsoft.com/playwright:v1.63.0-noble`, pinned by digest in
`ci.yml`, with the locked Node and pnpm versions. CI retries a failure once and fails flaky tests.
The Delivery gate requires every selected check to pass. Missing or mismatched baselines fail it.
Normal runs use `updateSnapshots: 'none'`; only the explicit update command writes baselines.
To run both full suites before merging, open **Actions → CI → Run workflow** and select the branch.

On `main`, contract and visual regression must pass before `deploy-uat.yml` can deploy the exact
revision and upload its `uat-<sha>` screenshot artifact. A passing branch run does not prove that
the merged revision deployed; check those workflow results after merge.

## Baseline review, 2026-10-26

The 13 failures from CI run `40315852675` were reviewed as expected/actual/diff triplets against
the canonical sources below. The checkout also includes the Achievements delivery, so the
refreshed Hub captures include its tab. These are delivered feature changes; no pixel tolerance
was relaxed.

| Existing baselines                                         | Canonical source                        | Review finding                                                                                                                                                                |
| ---------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `club-hub` at 390/1440                                     | `app.html`, DESIGN Hub statistics rules | Delivered Sessions/Ratings/Achievements tabs follow the source navigation. Free Clubs show two real counters and the Pro explanation instead of seven placeholder statistics. |
| `pending-invites` at 390/1440                              | `app.html` invitation popover           | The same Hub changes move the content behind the popover; the invitation surface and actions retain their composition.                                                        |
| `club-members-{admin,adminless,member,over-limit}` at 1440 | `app.html` Members                      | Shared Hub navigation adds the delivered tabs; membership rows and role/limit notices retain their layout.                                                                    |
| `club-settings-{admin,member,archived}` at 1440            | `app.html` Manage Club                  | Shared Hub navigation adds the delivered tabs; settings columns, permission restrictions, and danger controls retain their layout.                                            |
| `movie-details` at 390/1440                                | `movie-details.html`                    | Personal Rating and Watchlist controls replace read-only placeholders. The media/credits/synopsis composition is retained.                                                    |

The later-state captures use the existing mock scenarios and shared 390/1440 viewports. Compact
film metadata keeps the phase workflow visible; long-content coverage remains in the behavior
fixtures and the Library statistics capture. Source review covers composition and responsive
behavior, not equality with prototype fixture films, counts, permissions, or proposed features.
The phone film ticket follows the approved refinements in [DESIGN.md](../DESIGN.md#watching);
phase controls and result visibility follow its current Session rules.
The review corrected the shared Achievements shelf to the prototype's continuous grid: two
columns on phones, three at medium widths, and five on wide screens, with centered display
titles and the earned badge highlighted. Versioned rule explanations and privacy text remain
part of each card.
Film metadata now occupies the available header width before its wrapping check, keeping the
hairline stable when short facts and genres fit on one line.
The existing roster smoke check waits for the Session settings menu reveal with `settle` before
clicking Kick.
The pre-selected Movie smoke flow observes its client-side mode change before filling Date and
Location, so hydration cannot clear values filled into the server-rendered form.

The owner review reduced the added set from 74 to 22 PNGs: eight representative page states
and two editor flows at both widths. Distinct phases and the Watchlist table remain covered;
permission/error/empty/save variants stay in the existing contract tests.

| Area                   | Representative capture                               | Canonical source                                                              |
| ---------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| Selection outcome      | Winner and ranking                                   | `session-detail-selection.html`, shared Watching hero, DESIGN Selection rules |
| Watching               | Operator screen                                      | `session-detail-watching.html`                                                |
| Rating                 | Rating form                                          | `session-detail-rating.html`                                                  |
| Completed history      | Completed ratings/rivals and Hub history             | `session-detail.html`, `app.html` Sessions                                    |
| Personal Rating        | Editor                                               | `movie-details.html`                                                          |
| Watchlist              | Priority editor and populated Library                | `movie-details.html`, `library.html`                                          |
| Club Ratings           | Populated leaderboard                                | `app.html` Ratings                                                            |
| Library and statistics | Populated Ratings table and statistics               | `library.html`                                                                |
| Achievements           | Shared shelf with earned, progress and private cards | `library.html`, `app.html`                                                    |

The retained captures were reviewed in the original pinned-image run. The original full run passed
154 visual and 91 smoke tests; the review removes 50 visual tests and 52 PNGs without changing
retained images. After reduction, all 20 retained later-screen visual tests pass again in the pinned
CI image with four workers, without retries or baseline updates. The selector passes 13 unit cases
and CLI checks for scoped arguments, no-UI changes, full manual runs and failure propagation.
A real Git checkout owned by another user reproduces the CI failure; the command-scoped directory
trust fixes it and selects only the expected Library tests.
Playwright listing confirms 22 visual tests for Library changes, 28 for Session changes and 10 for
public-page changes, versus 104 for shared changes. The inventory has 53 complete 390/1440 pairs.
Main, Delivery and the UAT artifact still require verification after merge.

## Phase 18 baseline review, 2026-11-01

The owner's Phase 18 choices refine the canonical screens as recorded in [DESIGN.md](../DESIGN.md)
and the Phase 18 verification under #63. The pinned Linux image generated
62 changed baselines and ten new captures, bringing the inventory to 118 PNGs at 390/1440.
All 72 changed/new images were inspected for composition and changed regions. Full-size checks
also covered the new mobile dialogs and wizard, including the nomination rows and score table.

| Area                            | Reviewed result                                                                                                                                                                                 |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared frame and public pages   | The mobile footer fits one row; Hub statistics appear on Free; optional screening time uses its venue value. Existing page content and navigation remain in their established compositions.     |
| Invitations and Club management | Unavailable invitations carry a reason stamp. New invite-ticket and Moderator-dialog captures cover both widths, including the shared Copy stub, Recent links accordion and single Save action. |
| Session results and Library     | Historical ratings use the compact list with review previews; Sessions combines running and Rating entries before history; Watchlist priority uses the compact segmented editor.                |
| Past Session wizard             | Six captures cover film/date/place, selected attendees with ratings, and two nominations with recorded/unknown cells. Ten stars fit one row; the score matrix scrolls inside its own region.    |

The capture update passes 110 visual tests in the pinned image. The subsequent full run passes
400/402: one filter check needs to wait for each pressed-state change, and a new dialog capture
includes the previous overlay/hover state. After synchronizing those actions and capturing the
resting backdrop, all six affected responsive cases pass three repeats (18/18), without retries.
The two updated Moderator PNGs were inspected again. No pixel tolerance or masking rule changed;
existing internal-shell masks remain. Full CI contract and visual checks still gate the committed
head. Local evidence does not establish hosted owner acceptance or a main/UAT deployment.

## Owner alignment review, 2026-11-01

The follow-up to `666ea16` refreshes 49 PNGs and adds two imported Completed captures, bringing
the inventory to 120. All 51 changed/new images were inspected at the same scale against their
previous captures and the canonical prototypes, with full-size checks of affected controls. The
review covers the footer, SVG stars and rating labels, selected-film cards, imported rival cards,
InfoTip typography, leaderboards and Nomination/Watching counts. The native Date/Time controls
keep the shared field gap. Recorded owner choices and partial historical evidence remain intact.

The pinned Linux image passes all 112 visual checks during the update and again without updating
snapshots. Pixel tolerance and masks are unchanged. Eight additional actual production-screen
before/after pairs use matching synthetic fixtures at 390×844, DPR 2; they accompany the owner
report. Interaction, keyboard and animation evidence comes from behavior checks, not static PNGs.
Final contract and static evidence is summarized in the
[Roadmap](../ROADMAP.md#phase-18--human-verification--bug-fixing-iii--done).

## Phase 18 verification follow-up, 2026-11-04

The owner ended the temporary test deferral after the UI and visibility follow-ups. The refreshed
set contains 77 existing PNGs; the inventory remains 120. All 77 before/after pairs were inspected
against the accepted choices in [DESIGN.md](../DESIGN.md) and the Phase 18 register. Full-size checks
also covered the mobile Selection controls, historical nomination rows and score matrix,
notification header, rating picker and priority editor.

The changes cover the left-aligned mobile brand and larger header controls, current Club
visibility, always-visible Club averages, compact shared result rows, Selection layout, the
historical Session wizard, short suggestion subsections, table typography/sorting and compact
notification feedback. Library captures now wait for a film row rather than the removed visible
film-count caption. Existing shell masks and the zero-pixel comparison threshold are unchanged.

Behavior checks include table transitions with held navigation responses, matrix sorting with
zero/missing/tied scores and a sign-in click held until hydration. The Login regression test fails
on the preceding implementation because the button is enabled before its handler exists; the
fix reuses the existing hydration hook. Final gate results are summarized in the
[Roadmap](../ROADMAP.md#phase-18--human-verification--bug-fixing-iii--done).

The hosted follow-up caught press-animation geometry in the Watchlist priority captures: scaling
the popover anchor left Floating UI at a fractional intermediate position. The control now pulses
its existing inner press surface; its anchor stays fixed. Captures also wait for the automatic
Medium save to finish. Seven Watchlist contract checks and ten repeated strict Linux comparisons
pass after the fix, without changing either baseline PNG or the screenshot tolerance.

## Personal Settings baseline review, 2026-11-10

Issue #65 adds four captures: Profile and Appearance at 390 and 1440. The review inspected rendered
`settings.html` references at both widths, the prototype Design contract and responsive baselines,
then the application captures. Profile keeps the heading/context, 218px sidebar, 36px column gap,
flat card and 72px photo. Phones use the shared product chrome, stack photo actions and expose
Settings sections through the bottom menu. Shared controls retain 44px targets and accessible
validation/save feedback. The upload limit is the existing 512 KiB boundary; the prototype's 2 MB
fixture is not used as policy. Appearance extends the same card foundation for #65's explicit
personal controls; it has no separate canonical prototype panel.

Six existing captures change: Club Ratings, My Ratings and populated Watchlist at both widths.
Expected/actual/diff inspection confirms the shared column control below search shifts the table
and following content while preserving row geometry, typography, pagination and local scrolling.
The canonical Design table rules and existing approved components still govern those tables.
All ten changed/new PNGs were inspected. No screenshot tolerance or quality gate changed.

These are local engineering comparisons. Exact-head hosted preview review and owner acknowledgment
remain required before #65 is accepted.

## Personal ratings CSV baseline review, 2026-11-12

Issue #66 adds two Settings Import & Export captures at 390 and 1440. The review inspected settled
renders of `settings.html?tab=import-export` at both widths, the prototype Design contract and
responsive Control-page baseline, then both application captures. The screen keeps the two flat
cards, grouped file/actions row, section typography and upward export arrow. The existing Settings
shell supplies the 218px desktop sidebar, 36px content gap and compact navigation below 1024px.
Existing shared chrome, footer and Appearance navigation follow the later canonical Design rules.

The versioned canonical-ID format, file limits, replacement explanation and preview/confirmation
step replace the prototype's two-column fixture behavior as required by #66. Shared controls keep
44px targets. Additional copy makes the mobile screen scroll vertically. Opening the preview
initially expanded the page to 614px; bounded grid tracks now keep the shared table's scrolling
inside its card. The browser check asserts both local table overflow on mobile and no page overflow.

Both new baselines were inspected and the six focused browser checks pass in the pinned Linux
image, including axe, keyboard selection, confirmation/cancel, validation, pending controls,
download states, offline/request failures and session expiry. No existing baseline, mask or pixel
tolerance changed. Exact-head hosted preview review and owner acknowledgment remain required.
