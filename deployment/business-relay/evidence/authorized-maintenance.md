# Authorized administrator maintenance — evidence

- Branch: `integration/d1-authorized-maintenance`
- Base: frozen PR18 `29964ef7391ec0d644c795f4b171051aabb3ce31`
- Disabled by default. The host owner provisions a local `maintenance.json` with
  a scrypt verifier; there is no embedded/universal password or secret bypass.
- Activation requires the owner-provisioned verifier, correct password, and a
  current classroom; it is bound to that classroom. Classroom end, application
  exit and explicit deactivate clear the session. Ordinary student credentials
  and local password success alone do not authorize remote writes.
- The teacher-only maintenance dialog shows provisioning/active state and local
  audit entries; the owner can deactivate and remove/disable the provisioning
  file to revoke.
- Bounded allowlist corrections on synthetic/owner-authorized records:
  window-policy exemption, recorded connection-status correction, attendance
  correction and classroom-check outcome correction. Each requires a reason and
  records before/after, time, action and student in existing classroom JSON.
  Actual transport liveness, admission and submission identity are not changed.
- No arbitrary shell/database access, remote command channel, routine teacher
  notification or hidden universal administration.
- Tests: `node --test classroom-maintenance.test.cjs` — 2 passed / 0 failed:
  provisioning/password/current-classroom/revocation gate; four correction
  operations, before/after audit, persistence and non-teacher denial on
  disposable synthetic records. Focused C2 suite — 34 passed / 0 failed.
- Raw logs: `evidence/maintenance-test.log`, `evidence/c2-unit.txt`.
- Limitation/blocker: this implementation is a local host-owner facility. A
  remote maintenance channel and exact owner credential/command provisioning
  contract are not implemented because they are not owner-fixed; no actual
  classroom records were changed. Electron GUI execution remains locally blocked.
- No VPS, RTC, installer, live service, CI, merge, tag or release.
