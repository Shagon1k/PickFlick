# Phase 21: App Admin overview

This implementation note covers [#75](https://github.com/Shagon1k/PickFlick/issues/75).
Project 3 owns task status. Roadmap Phase 21 owns acceptance; this document does not accept the
phase or the required owner visual review.

## Boundary

`GET /admin/overview` and `/admin` deliver a read-only operational overview. Existing database
sessions authenticate requests. The service re-reads the actor's active status and App Admin role
inside the same repeatable-read transaction as the aggregates. Caller-supplied roles and identifiers
have no effect. The page waits for the protected projection before rendering Admin chrome; normal
Users see an access-denied state, anonymous visitors return through Login, and failed reads offer
retry without operational data. The existing own-account `/account` projection also includes
the caller's read-only app role for navigation.

No Admin SSE, user/Club search or management actions are introduced. Unimplemented endpoints return 404. Existing notification SSE remains recipient-scoped and carries no Admin projection. User
operations belong to #76, Club operations to #77, and settings/audit retention plus expanded job and
provider indicators to #78. No database schema, migration, environment variable, billing provider call, external
tracker, role assignment, billing mutation or dependency is added.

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
refinements supersede the prototype's older header. Only Overview is navigable in this delivery;
the prototype's unbuilt management panels are not simulated. Aggregate activity replaces named
fixture events for privacy; monthly Pro/Free replaces the annual-plan fixture. Health/freshness is
an additional section required by #75.

## Verification and acceptance handoff

Verified during the issue-scoped run:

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
