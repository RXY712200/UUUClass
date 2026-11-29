# Authorized local maintenance integrated into unified product

- Branch: `integration/d1-product-maintenance`
- Base: frozen PR21 `af0291161347493207415bce72da4ee4746366a5`
- Integrated source: frozen PR20 `7c97581267d02706e7d9260ce2f9d427298e9480` via
  three-way merge from common PR18 `29964ef7391ec0d644c795f4b171051aabb3ce31`.
- Host-owner provisioning is disabled by default and uses a local scrypt
  verifier; no universal/embedded credential. Activation is teacher-only,
  classroom-bound, and deactivation uses the same authenticated password.
- Generic teacher IPC/Gateway reject `admin*`; corrections use only the
  owner-authorized `maintenance.applyCorrection` boundary. Removal/disable of
  provisioning invalidates an active session.
- Correction allowlist on existing identities/records: window exemption,
  recorded connection status, attendance and historical check outcome, each
  with reason and before/after audit. Live checks cannot be modified; transport
  liveness and submissions are untouched.
- Statistics keep `actualStatus` separate from clearly labeled maintenance
  recorded status. Attendance supports confirm and undo; check outcomes support
  both directions.
- Main clears maintenance on classroom end, new classroom and application quit.
- `maintenance.cjs`, `maintenance-ipc.cjs`, `maintenance-payload.js` and the
  existing media integration closure are staged by `stageApplication`; the
  maintenance payload script loads before `ui.js` alongside `media-ui.js`.
- Tests: `node --test classroom-maintenance.test.cjs` — 6 passed / 0 failed:
  provisioning/password/current-classroom/removal revocation; staging;
  corrections/audit/statistics/persistence; renderer confirm/undo payload;
  production maintenance IPC registration with denied/ungranted, authorized
  confirm/undo, non-teacher denial, persistence result and config removal; actual
  `stageApplication` closure. Composition test — 5 passed / 0 failed.
- Prior focused C2 baseline 34/34 was not rerun for this composition merge.
- Raw logs: `evidence/maintenance-test.log`.
- Limitations/blockers: local host-owner facility only. Student-side/remote
  administrator entry and exact owner grant/credential/command contract remain
  pending explicit host-owner authorization. No actual classroom records changed.
  Electron GUI remains locally blocked; no GUI claim.
- No VPS, RTC, installer, live service, CI, merge, tag or release.
