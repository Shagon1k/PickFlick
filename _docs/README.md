# Documentation map

Start here before non-trivial product, design, architecture, implementation, or operations work.

## Canonical documents

| Document                                          | Owns                                                                                   |
| ------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [ROADMAP.md](../ROADMAP.md)                       | Scope, business rules, routes, phases and their evidence, and the Decision Log.        |
| [DESIGN.md](../DESIGN.md)                         | Experience direction, screens and states, components, and design QA.                   |
| [ARCHITECTURE.md](../ARCHITECTURE.md)             | Deployables, modules, data, interfaces, runtime, and delivery.                         |
| [ADR registry](decisions/README.md)               | Rationale for significant technical choices (ADR-001–ADR-024).                         |
| [Develop locally](local-development.md)           | How-to: run the app, work with the database, run the checks, fix common problems.      |
| [Add a feature end to end](adding-a-feature.md)   | How-to: schema, backend module, frontend call, form, and tests, using Contact.         |
| [Authentication and sessions](authentication.md)  | Explanation: sign-in, sessions, the auth guard, and abuse limits.                      |
| [Email delivery operations](email-delivery.md)    | Configure notification email, inspect failures and suppression, and generate previews. |
| [Security](security.md)                           | Explanation: headers and CSP, cross-site requests, input, secrets, and dependencies.   |
| [Personal ratings CSV](ratings-csv.md)            | Version 1 format, import limits, validation, ownership and spreadsheet safety.         |
| [Environment reference](environment.md)           | Variables, email identities, health, errors, logs, CI, images, and Compose.            |
| [UAT operations](uat-operations.md)               | Provisioning UAT and how automatic delivery works.                                     |
| [Production operations](production-operations.md) | Keeping production inactive, provisioning, promotion, rollback, and recovery.          |
| [UI quality checks](ui-quality.md)                | Running and reviewing the Playwright suite.                                            |
| [PWA operations](pwa-operations.md)               | Worker updates, scoped cache inspection, rollback and same-URL removal.                |

## Working rules

| Document                                                                                                                                     | Purpose                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [AGENTS.md](../AGENTS.md) ([CLAUDE.md](../CLAUDE.md) imports it)                                                                             | Operating rules for agents and the documentation contract.        |
| [Code style](../.agent-docs/rules/typescript.md), [CSS](../.agent-docs/rules/frontend-css.md), [tests](../.agent-docs/rules/testing.md)      | Conventions, most of them enforced by `pnpm lint`.                |
| [CONTRIBUTING.md](../CONTRIBUTING.md), [Git rules](../.agent-docs/rules/git.md), [GitHub issue rules](../.agent-docs/rules/github-issues.md) | Issues, branches, commits, pull requests, and Project 3 statuses. |

[GitHub Project 3](https://github.com/users/Shagon1k/projects/3) tracks actionable work and its
status; the Roadmap does not repeat it.

## Design sources

The package stays flat and self-contained so its relative links work. It is authoritative for visual
and interaction intent, not for code structure.

| Source                                                                                                   | Use                                                                |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [Prototype index](design/prototypes/index.html)                                                          | Every canonical screen and guide.                                  |
| [Design contract](design/prototypes/DESIGN.md)                                                           | Tokens, typography, components, navigation, motion, accessibility. |
| [Design system](design/prototypes/design-system.html)                                                    | Component and state reference with markup examples.                |
| [UX flow map](design/prototypes/ux-flow-map.html)                                                        | Journeys, branches, and handoffs.                                  |
| [Responsive baselines](design/prototypes/responsive-baselines.html)                                      | S/M/L/XL composition.                                              |
| [Asset catalog](design/prototypes/asset-catalog.html), [manifest](design/prototypes/asset-manifest.json) | Prototype image use and fixture warnings.                          |
| [Brand specification](design/prototypes/brand-spec.md)                                                   | Projector Noir and mascot intent.                                  |
| [Responsive critique](design/prototypes/critique.json)                                                   | Review notes behind the responsive reference.                      |
| [Package handoff](design/prototypes/FINAL-PACKAGE.md)                                                    | Provenance, canonical files, and superseded references.            |
| [Production brand assets](../assets/brand/README.md)                                                     | Semantic filenames, dimensions, and usage.                         |

## Source precedence

```text
latest explicit developer decision
  -> ROADMAP / DESIGN / ARCHITECTURE, each for what it owns
  -> the design package for visual and interaction intent
  -> production code and configuration once implemented and verified
```

The retired blueprint was removed after synthesis and is not a source of truth.

## Active phase

[Phase 23 backup preparation](phase-23-backups.md) records #83's owner-approved durability
decision and the remaining implementation, restore-evidence and privacy gates. The canonical
contract is in [production operations](production-operations.md#backup-and-recovery-contract-83).

[Phase 22 PWA discovery](phase-22-pwa.md) compares service-worker options and records the accepted
cache/update boundaries, browser/device matrix and staged verification for #79. Alex accepted
ADR-023 and the matrix on 2026-12-06. It also records #80's implementation and outstanding
hosted/device evidence, plus #81's offline guards, responsive verification and remaining acceptance checks.

[Phase 19 privacy preparation](phase-19-privacy.md) holds the data inventory, owner-backed
retention inputs, provider/cookie review and outstanding policy sign-offs for #64. It preserves the owner’s separate #65 implementation approval and the remaining legal/privacy
gates; it does not replace canonical requirements.

[Phase 19 personal Settings](phase-19-settings.md) records #65 implementation boundaries,
verification evidence and the exact-SHA preview acceptance checkpoint.

[Phase 19 personal ratings CSV](phase-19-ratings-csv.md) records #66 implementation boundaries,
verification and its required exact-SHA hosted preview acknowledgment.

[Phase 19 personal data archives](phase-19-gdpr-archive.md) records #67 implementation and
verification. [Archive reference](gdpr-archives.md) defines its field inventory, API and operations.

[Phase 19 account deletion](phase-19-account-deletion.md) records the same-account reauthentication,
shared-history preservation, durable file cleanup and outstanding visual/privacy checkpoints for #68.

[Phase 19 privacy surfaces](phase-19-privacy-surfaces.md) records #69's owner-approved draft boundary,
copy-to-implementation matrix, Settings archive controls and outstanding public-copy/hosted-review gates.

[Phase 20 billing preparation](phase-20-billing.md) records the accepted downgrade policy, sandbox setup, #71 checkout/portal/history implementation, #72 webhook/reconciliation implementation, #73 entitlements/recovery, and #74 inactive Club archiving/reactivation with their verification handoffs.
[ADR-021](decisions/README.md#adr-021--use-stripe-managed-payments-through-a-billing-adapter)
records the accepted Stripe Managed Payments adapter and provider-neutral data boundary.

[Phase 21 App Admin operations](phase-21-admin.md) defines #75 overview authorization and metrics, #76 User search, audited status commands and
revocation, #77 Club search, ownership transfer and no-history deletion, #78 application settings and Admin audit retention, design comparison and the required exact-head hosted review.

## Historical audits

The [historical simplification audit](simplification-audit.md) preserves the consolidated findings,
decisions and implementation notes from before the fixes. Its raw area reports were removed after
consolidation. Phase 18 evidence is summarized in the [Roadmap](../ROADMAP.md#phase-18--human-verification--bug-fixing-iii--done).

The temporary Phase 6–11 and 13–17 documents were consolidated into the canonical references above
and removed. [Roadmap phase evidence](../ROADMAP.md#11-progress) and
[Design QA](../DESIGN.md#8-design-qa) retain the recorded checks and outstanding acceptance gates;
the Phase 18 register holds current verification. Removing staging notes does not accept a phase.

Phase 12 closed under [#48](https://github.com/Shagon1k/PickFlick/issues/48). Its verification used
the existing branch and issue without a separate findings register.
