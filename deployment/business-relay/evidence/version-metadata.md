# Minimal V1 teacher/student version metadata — evidence

- Branch: `integration/d1-version-metadata`
- Base: frozen PR14 `7199902f998414cca42f2641c43a33a9b85b74d5`
- Teacher version comes from `app.getVersion()` and is stored on classroom
  creation; teacher status shows own version.
- Student sends its `app.getVersion()` with ordinary authenticated state calls;
  the teacher stores the latest reported version per current identity and shows
  it in the existing unified member list. Missing values display 未知.
- Student view receives the teacher version for display; version is metadata
  only, not identity, authentication or transport protocol version.
- Different or missing application versions do not reject otherwise valid
  admission; rejoin/state updates the reported value.
- No capability negotiation, ordering-based feature gates, version release
  change, packaging or installer work.
- Tests: `node --test classroom-version-metadata.test.cjs` — 1 passed / 0 failed:
  teacher/student differing strings, missing version, rejoin update and ordinary
  admission. Focused C2 suite — 34 passed / 0 failed.
- Raw logs: `evidence/version-test.log`, `evidence/c2-unit.txt`.
- Limitation: Electron GUI display and actual remote student version arrival are
  source-wired but not GUI-executed; local Electron remains blocked. No VPS,
  RTC, live service, CI, merge, tag or release.
