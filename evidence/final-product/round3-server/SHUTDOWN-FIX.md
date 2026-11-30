# S5 formal fixture shutdown handshake fix (bounded async drain wait)

Stage: S.5 / D2 server-integration continuation (roadmap §249 contract).
Branch/PR: `integration/complete-product-candidate` / PR #33 (draft, unmerged).
Base: `dda23b2680af806dd6947a1cba7cf9847efdcedd`.

## Defect

`modules/server-media/tests/s5_formal_fixture.py` `stop` ran `scheduler.stop_all(...)`
followed by exactly 16 zero-sleep `scheduler.tick(...)` calls and then reported
`stopped=True` unconditionally. `Scheduler._rpc('DRAIN')` submits a
`ThreadPoolExecutor` future and `Scheduler._finish()` only reaps it once the future
is done, so on a slow CI scheduler 16 tight iterations can finish before the DRAIN
future is reaped, producing a premature success receipt and the observed
`ledger.workers=1` after `media.stop('test-stop')` in
`integration/media/readiness-tests/complete-product-server.test.mjs`.

## Change (fixture only, no production scheduler semantics changed)

Stopped branch replaced with a bounded wall-clock wait (2.5 s, inside the JS
fixture's 5 s command deadline):

- each iteration calls the real `scheduler.tick(MemorySample(...))`, advances the
  synthetic clock, and yields with `time.sleep(0.01)`;
- the loop exits only when `not scheduler.workers and scheduler.pending is None`;
- success receipt `{"ok": true, "stopped": true, "workers": 0}` is emitted only on
  actual teardown completion;
- on deadline expiry it emits `{"ok": false, "stopped": false, "workers": N,
  "pending": bool}` plus a `stopIncomplete` event so the caller cannot mistake
  incomplete cleanup for success.

No worker map is cleared or mocked, `_finish()` is not bypassed, no `workerRetired`
is fabricated, and no lease/ledger safeguard is relaxed.

## Validation (local, supported runner)

Direct fixture handshake (demand → stop → inspect), 3 consecutive runs:
`stopReceipt=true`, `stopResult={"ok":true,"stopped":true,"workers":0}`,
`workersAfter=0`, `stopIncompleteEvents=0`, elapsed 16/16/17 ms. Python
`py_compile` passes. Media regressions:
`integration/media/formal-client-runtime.test.mjs` 4/4 pass.

Local full JS test (`complete-product-server.test.mjs`) cannot reach the stop
step on this host: the initial `grantReserve` is refused locally
(`S5 allowance operation refused or uncertain`), a pre-existing local-environment
behaviour also observed at the previous base `eeb82f6`; the Windows CI run at the
same base reached the stop step and failed only there, which is the defect fixed
here. Authoritative validation is therefore the Windows CI run for the new head.

## CI

(new head and run URLs recorded after push; see project roadmap/evidence update)

## CI result (Windows validation, exact new head)

Head: `fb2cc0affaf770a5a8ed0e670ba17757819e50e1` (base `dda23b2`).

- push run <https://github.com/RXY712200/UUUClass/actions/runs/46390486931>: step `Run npm test` **success** — `ℹ tests 318 / pass 317 / fail 0 / skipped 1`.
- pull_request run <https://github.com/RXY712200/UUUClass/actions/runs/46390500570>: step `Run npm test` **success** — `ℹ tests 318 / pass 317 / fail 0 / skipped 1`.

The previously failing case `integration/media/readiness-tests/complete-product-server.test.mjs`
(the serialized Scheduler/SQLite shutdown assertion `ledger.workers=0`) passed in both
runs; no other test failed. Both runs were later stopped as `cancelled` during the
subsequent desktop-flow step 16, so the workflow did not reach its packaging steps;
that cancellation is unrelated to this fixture change and the test gate itself
completed successfully twice.

Remaining blocker: none for this fixture defect. Full Windows packaging/installer
acceptance remains the separate D.2/D.3 host-gated item.

## Coordinator-review note: CI discrepancy after the docs-only head `d42eef0`

The stop-handshake fix passed in every run where `npm test` completed at head
`fb2cc0a` (push 46390486931 and PR 46390500570: 317 pass / 0 fail / 1 skip).

At the docs-only head `d42eef0d7dbe95911fc55a25ec614611084c432e` (same code):
- PR run <https://github.com/RXY712200/UUUClass/actions/runs/46393214407>: `npm test` success.
- push run <https://github.com/RXY712200/UUUClass/actions/runs/46393204328>: `npm test` FAIL.

That failure is **not** the stop race fixed here; the test progressed past
`media.stop()` and failed earlier at the **grant renewal**:
`GRANT_REFUSED … renewal:true … lastRefusal:"time" … charge:[328,"committed",…]
… grants:[["e6ebd13b…","retired","e06d96ec…"]] … newCharge:null`.

`lastRefusal="time"` is set only by `s5_scheduler.grant_request`:
`now = int(self.wall()*1000); if type(fromMs) is not int or not now-10000 <= fromMs <= now or not now+40000 < coverageUntilMs <= now+coverage_max`.
The request was `fromMs=1796031870830, coverageUntilMs=1796032090822` (220 s
coverage, inside the 3600 s formal cap), so the only failing branch is the
wall-clock comparison `fromMs <= now` for a renewal. The same head passed the same
test in the PR run, so this is an intermittent wall-clock/grant-renewal condition,
outside the bounded stop-handshake scope.

Per the §249 contract this correction scope stops here: the prescribed async
shutdown race is fixed and validated; the remaining intermittent renewal refusal
(`lastRefusal:"time"`) is reported for coordinator decision rather than redesigned
locally.
