# C.6 formal server capacity/fault verification

Branch `verify/c6-formal-server-capacity` from frozen PR30 exact
`79eae89bc4bf886d53f9b128c63e78bdcb6f5a02`. PR30/PR26/PR29 untouched.

## Scope

New unverified formal-server capacity only; accepted business 120/3000 and
native no-room evidence are cited, not rerun. One real formal Scheduler with 15
provisioned synthetic slots, synthetic native control/resolver, real
Scheduler/UsageLedger SQLite. Logical viewers, not physical computers or RTC
sessions.

## Focused result (`focused.log`)

- 120 logical viewers admitted; 15 demand-driven workers (one per slot), all 15
  distinct AppIds assigned; 121st demand refused.
- Scheduler stop: all workers retired (`cleanupWorkers=0`).
- Ledger operations 135 (viewer reservations + worker starts), conservative.
- Allowance-boundary scheduler (15 slots, 1 participant-minute each): demand
  remains unassigned, no viewer reservation; quota path refused.
- Synthetic memory sample 900 MiB available; no real memory/RTC throughput claim.

## Bounds / remaining integrated checks

- Existing S3 ingest bound is payload ≤ 2 MiB per video frame; classroom
  transport/authority remote-state bounds are separate and were reviewed
  read-only. Do not expand limits for thumbnails.
- Final C.6/D.3 integrated candidate must add the optional submitted-thumbnail
  companion payload: student-generated image bound to exact committed
  participant/exercise/submission/version, optional, teacher-only retrieval,
  fallback to existing teacher renderer, no source/other-student exposure and
  no repeated state payload duplication. D1 owns implementation; this branch
  only records the integration test requirement.
- Real native RTC publisher capacity, provider sessions, channel/CPU/memory
  throughput, owner 15-slot provisioning/rights/allowance and physical 3–5
  computers remain external/unproven.

## Commands

`python -m unittest modules.server-media.tests.test_c6_capacity -v`

Result: 2/2 pass. Raw: `evidence/c6-capacity/focused.log`.

No real provider/VPS/RTC/token/expense/deployment/installer/signing/manual CI.
