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
