# Authorized administrator maintenance — evidence

- Branch: `integration/d1-authorized-maintenance`
- Base: frozen PR18 `29964ef7391ec0d644c795f4b171051aabb3ce31`
- Disabled by default. Host owner provisions a local `maintenance.json` with a
  scrypt verifier; no embedded/universal password or secret bypass.
- Activation requires provisioning, correct password and current classroom; the
  session is classroom-bound. Deactivation uses the same authenticated password;
  classroom end/application exit clear it without authentication. Revocation is
  checked on every correction: removing or disabling provisioning invalidates an
  already active session.
- Dedicated owner-authorized boundary: generic teacher IPC/Gateway rejects all
  `admin*` operations. Corrections are applied through
  `maintenance.applyCorrection`, which requires the active grant; students cannot
  invoke them.
- Bounded allowlist corrections on existing classroom identities/records only:
  window exemption, recorded connection status, attendance and classroom-check
  outcome. Each requires a reason and records before/after/time/action/student.
  Live classroom checks reject outcome correction; transport liveness, admission
  and submission identity are untouched.
- Statistics export keeps `actualStatus` distinct from clearly labeled
  `corrected-connected` / `corrected-disconnected` recorded status; the teacher
  roster shows the maintenance-record label. Attendance/check corrections feed
  the existing statistics.
- UI supports both directions for attendance (`false`/`0` can undo) and
  check outcomes, and the same password-authenticated activate/deactivate toggle.
  Audit is shown locally; no routine teacher notification.
- `maintenance.cjs` and `maintenance-payload.js` are staged in the portable build.
- Actual maintenance IPC now returns `{ok:true, action, result, audit}` after
  persistence and logs the bounded action, not an undefined operation. The
  attendance dialog uses a separate check ID and explicit confirm/undo choice.
- Tests: `node --test classroom-maintenance.test.cjs` — 4 passed / 0 failed:
  provisioning/password/current-classroom/revocation gate; staging; four
  corrections on disposable synthetic records, before/after audit, generic
  Gateway bypass denial, non-teacher denial, actual-vs-corrected statistics and
  persistence; renderer attendance confirm/undo payload plus authorized IPC
  success result. C2 34/34 was not rerun for this narrow correction.
- Raw logs: `evidence/maintenance-test.log`, `evidence/c2-unit.txt`.
- Limitations/blockers: local host-owner facility only. Remote/student
  administrator entry and exact owner grant/credential/command contract remain
  unimplemented pending explicit host-owner authorization and provisioning
  decisions. No actual classroom records were changed. Electron GUI remains
  locally blocked; dialog is source-wired, not GUI-claimed.
- No VPS, RTC, installer, live service, CI, merge, tag or release.
