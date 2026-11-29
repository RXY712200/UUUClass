# Minimal V1 teacher/student version metadata — evidence

- Branch: `integration/d1-version-metadata`
- Base: frozen PR14 `7199902f998414cca42f2641c43a33a9b85b74d5`
- Teacher version comes from `app.getVersion()` and is stored on classroom
  creation; teacher status displays own version.
- Remote student state passes `app.getVersion()` through the authenticated
  authority state path; authority stores the bounded version only when it
  differs, so unchanged polls do not add durable writes. The teacher's unified
  member list shows latest per-identity version; missing is 未知.
- Student status displays the teacher version and its own app version.
- Local student Gateway uses the same version metadata path.
- Version is metadata only; differing/missing versions do not reject admission.
  No capability negotiation, version ordering gates or release version change.
- Tests: `node --test classroom-version-metadata.test.cjs` — 2 passed / 0 failed:
  direct Gateway differing/missing/rejoin handling; actual two remote
  `createStudentTransportProxy` clients with differing versions reaching the
  teacher. Focused C2 suite — 34 passed / 0 failed.
- Raw logs: `evidence/version-test.log`, `evidence/c2-unit.txt`.
- Limitation: Electron GUI display and actual remote version arrival are
  source/transport-tested but not GUI-executed; local Electron remains blocked.
- No VPS, RTC, live service, CI, merge, tag or release.
