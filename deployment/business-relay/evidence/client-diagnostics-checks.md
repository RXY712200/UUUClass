# Client diagnostics and classroom checks — evidence

- Branch: `integration/d1-client-diagnostics-checks`
- Base: frozen PR11 `22e0a56996ab2b82a6c5cd5bbd5fdeb4ee0356be`
- Diagnostics: role-local `userData/logs/diagnostics.log`, JSON lines with
  time/version/role/component/severity/event/opaque correlation ID, bounded
  rotation (512 KiB × 3), allow-listed/sanitized metadata, fail-open, no
  per-poll records. Both client windows expose 打开日志文件夹 / 导出诊断日志;
  export includes rotated files.
- Classroom check: teacher button 课堂抽查 creates a 10-second check for all
  current roster and connected identities. Automatic `check` accepts a selected
  valid current-viewer list. Student prompt records actual delivery only after a
  successful ACK, supports confirm/decline, first terminal response wins and
  retries are idempotent. Undelivered/unknown/disconnected are not missed;
  delivered-but-disconnected is not counted as missed by the unified view.
- Persistent records live in existing classroom JSON; no detail truncation that
  would lose accumulated counts. Authority and transport allow the new
  authenticated `checkAck`/`checkRespond` mutations.
- Unified teacher student view extends the existing roster/status dialog: all
  roster entries, numbered unknown participants, never joined/online/offline
  with actual-evidence wording, cumulative attendance and submission counts
  with denominators, manual/automatic check counts and combined totals; zero
  delivered is 未抽查.
- Tests: `node --test classroom-check.test.cjs` — 3 passed / 0 failed (direct
  authority, actual loopback transport, diagnostics rotation/redaction); focused
  C2 suite — 34 passed / 0 failed. Raw logs:
  `evidence/classroom-check-test.log`, `evidence/c2-unit.txt`.
- UI syntax checked with `node --check`; Electron desktop execution remains
  blocked locally before a window, so no GUI result is claimed.
- No VPS, public listener, real credentials, paid service, new CI, merge, tag or
  release.
