# Client diagnostics and classroom check 鈥?evidence

- Branch: `integration/d1-client-diagnostics-checks`
- Base: frozen PR11 `22e0a56996ab2b82a6c5cd5bbd5fdeb4ee0356be`
- Diagnostics: role-local `userData/logs/diagnostics.log`, JSON lines with
  time/version/role/component/severity/event/opaque correlation ID, bounded
  rotation (512 KiB 脳 3), allow-listed metadata, fail-open, no per-poll records.
  Both client windows expose 鎵撳紑鏃ュ織鏂囦欢澶?/ 瀵煎嚭璇婃柇鏃ュ織.
- Classroom check: teacher button 璇惧爞鎶芥煡 creates a 10-second check for all
  current roster and connected identities; student prompt records actual
  delivery, confirm/decline; missed is counted only after delivery and timeout.
  Persistent records live in the existing classroom JSON, capped at 50.
- Authority contract: `check` accepts `{ trigger: "manual" | "automatic" }`;\n  future selected-viewer callers use the same operation/records. Current UI invokes\n  manual only; no scheduler or RTC is added.\n- Unified teacher student view extends the existing roster/status dialog: all
  roster entries, numbered unknown participants, never joined/online/offline,
  attendance and submission denominators, manual/automatic check counts and
  combined totals; zero delivered is 鏈娊鏌?
- Tests: `node --test classroom-check.test.cjs` 鈥?2 passed / 0 failed; focused
  C2 suite 鈥?34 passed / 0 failed. Raw logs:
  `evidence/classroom-check-test.log`, `evidence/c2-unit.txt`.
- UI syntax checked with `node --check`; Electron desktop execution remains
  blocked locally before a window, so no GUI result is claimed.
- No VPS, public listener, real credentials, paid service, new CI, merge, tag or
  release.
