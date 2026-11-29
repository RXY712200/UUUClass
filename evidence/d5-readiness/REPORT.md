# D.5 deployment/distribution readiness — evidence

Branch `docs/d5-operator-release-readiness` from frozen PR30 exact
`79eae89bc4bf886d53f9b128c63e78bdcb6f5a02`. PR30, PR31, PR26 and active PR29
were not modified. No product source changes.

## Reviewed actual sources

- `README.md`, `config/README.md`, `config/server-profile.template.uuuconfig`,
  `config/server-operator.template.json`.
- `docs/C2-JOIN.md`, `deployment/business-relay/README.md` and frp templates.
- `modules/server-media/docs/OWNER_PROVISIONING.md`, `RIGHTS.md`,
  `INGEST_PROTOCOL.md`, `RESEARCH.md`; `modules/server-media/src/s5_scheduler.py`,
  `s5_runtime.py`, `s5_controller.py`, `integration/media/server-cli.mjs`.
- Frozen PR26 `packaging/windows/DEPLOYMENT.md`, `RUNTIME-MANIFEST.md`, updater
  source and dedicated workflow (read-only via `git show 39c5b2d…`).
- Accepted C.6 evidence (`verify/c6-formal-server-capacity`@`0debb097`) and
  accepted server/demand/ledger evidence cited, not rerun.

## Delivered

- `docs/OPERATOR-READINESS.md`: supported desktop/business-relay/formal-server
  start/stop, config field sources, diagnostics, backup/restore, verified vs
  unverified table. Explicitly distinguishes teacher `.uuuconfig` from operator
  provider/credential files.
- `docs/RELEASE-READINESS.md`: AtomGit-only four-asset contract, QUIVELD pointer,
  signing/verification sequence, artifact exclusions/rights, owner decisions.
- No duplicate D1 UI/thumbnail implementation or S.5/C.6 test rerun; optional
  thumbnail companion remains final integrated C.6/D.3 work.

## Actual state

- Documentation/source review only. No deployment, installer build/run, signing,
  provider/VPS/RTC/token call, expense, manual CI, merge/tag/release.
- Remaining: complete 15-slot owner provisioning/rights, SDK redistribution,
  authorized VPS/Linux SDK, real installer/update trial, physical 3–5 computers;
  D.5 remains PENDING until actual release gates.
