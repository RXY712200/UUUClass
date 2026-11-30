# Unified Round 3 candidate — integration evidence

## Donor merges

- Base: D2 PR33 exact `14c7419…`.
- PR38 accepted docs: `60dc8e630ddeff38a1de1d6f5e6fa545f2320ca6`.
- PR39 accepted Windows runtime/packaging: `129c88f220f7783006470c52f276bab43bd81568`.
- Merge commits: `0c7b157` (PR38), `1b78246` (PR39), then integrated fixes.

## Integration corrections in this candidate

- `main.cjs` packaged runtime discovery:
  - derives `resources/media-runtime/sdk` and `native/rtc-receiver.exe` for packaged runs;
  - enables `UUUB_RUNTIME_MODE=shipping` only when the runtime manifest exists;
  - consumes selected profile `frpcPath`;
  - private live mode is created only when SDK and helper paths actually exist.
- Grant refusal diagnostic sanitized/bounded; conservative uncertain accounting retained.
- Test fixtures aligned with current 15-slot owner file, staged runtime-assets manifest,
  and duplicate grant-refused listener removed.
- Server grant charge-start skew tolerance (2 s) retained; strict amount/coverage/
  retirement checks unchanged.
- Generic staging includes `integration/media/runtime-assets.mjs` and
  `modules/server-media/runtime-assets.json` only; no server source/private files.
- D1 documentation and D3 staging/updater tests retained.

## Verification (exact integrated tree)

- `node --test --test-concurrency=1`: **318 tests, 318 pass, 0 fail**
  (`evidence/final-product/round3-unified/npm-test-serial.log`).
- Python formal/S5/C6 suite: **44 tests, 42 pass, 2 platform skips**
  (`evidence/final-product/round3-unified/python.log`).
- Focused staged profile startup, formal policy/runtime, grants and production
  Scheduler/SQLite tests pass as part of the serial run.
- Prior Windows CI failure was the inherited `S5 allowance operation refused`
  path; local serial suite is green after the clock-skew tolerance and diagnostics.
  New CI run for this head was not completed at report time; no green CI claim.

## Deployment / external state

Authorized VPS `/opt/uuuclass` deployment preserved: Node24, SDK, native
supervisor/worker, 15 AppKeys, token adapter, TLS paths. No service started.

Still external:
- teacher public endpoint/route and trusted teacher TLS/CA for `host.uuuconfig`;
- approved session seconds, allowance/approved AppIds/capacity/budget, approvals
  and `allowLive`;
- separate authorization for real RTC/token/provider use and physical trial;
- final installers/publication by D3 after fixed-head acceptance.

No new final installer build, publication, vendor contact, paid use, live RTC,
donor edit, main merge or private-data exposure.
