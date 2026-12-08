# Phase 23 — Backup preparation

Decision handoff for [#83](https://github.com/Shagon1k/PickFlick/issues/83), recorded 2026-12-08.
Project 3 owns live issue status. Keep this document while Phase 23 is active; consolidate any
remaining durable evidence into canonical documents at the phase boundary.

## Scope and evidence

Alex approved daily PostgreSQL and uploaded-avatar backups, 30-day retention, 24-hour RPO/RTO,
existing S3-account reuse with a separate private PickFlick bucket/access, accepted account/region
risks, manual recovery, six-month drills, himself as operator and a €5/month ceiling in the
bounded #83 predecessor conversation. The successor run authorizes recording and delivering that
decision. It does not supply legal/privacy sign-off or production authorization.

[ADR-024](decisions/README.md#adr-024--use-daily-off-host-backups-in-the-existing-s3-account)
preserves the approval and alternatives. The
[production operations contract](production-operations.md#backup-and-recovery-contract-83)
owns implementation details, expiry, restore steps and separate incident responses. Reuse
Dokploy's DB scheduler; avatar copying is separate. No runtime, provisioning or access changes
belong to this discovery delivery.

## Remaining verification boundaries

- #88: paired DB/avatar copying, concurrency/integrity checks, isolated restoration, deletion
  replay and measured RPO/RTO before launch. Repeat every six months and after substantial changes.
- #94: actual bucket/region and hosting-account independence, PickFlick-only access, TLS/SSE-S3,
  production schedule/expiry evidence and a measured cost estimate/first bill against €5/month.
- #86: backup failures and a missing complete recovery set within 24 hours reach Alex.
- #68/#87/#88 and Alex/privacy reviewer: independently recoverable minimal deletion evidence,
  its reviewed lifetime and expiry-lag handling. Missing deletion evidence blocks reopening.
- Legal/privacy reviewer remains unassigned. Provider/transfer review, backup disclosure and
  physical expiry guarantees remain separate [Phase 19 launch gates](phase-19-privacy.md#external-actions-and-sign-off).

## Verification record

Official Dokploy scheduling/restore and AWS expiry/encryption/pricing sources were checked on
2026-12-08 and linked in the operations contract. Live TailorTales/AWS/Dokploy settings, costs,
backup jobs, expiry and restoration were not inspected or executed. Local documentation checks
and PR CI evidence belong in the #83 delivery record; no phase-level acceptance is claimed here.
