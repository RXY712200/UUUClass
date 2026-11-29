# Client diagnostics and classroom checks - evidence

- Branch: `integration/d1-client-diagnostics-checks`
- Base: frozen PR11 `22e0a56996ab2b82a6c5cd5bbd5fdeb4ee0356be`
- Diagnostics: role-local `userData/logs/diagnostics.log`, JSON lines with
  time/version/role/component/severity/event/opaque operation/classroom
  correlation where available, bounded rotation (512 KiB × 3),
  allow-listed/sanitized metadata, fail-open, no per-poll records. Both client
  windows expose 打开日志文件夹 / 导出诊断日志; export includes rotated files.
- Classroom check: teacher button 课堂抽查 creates a 10-second check for all
  current classroom targets. Automatic `check` requires an explicit selected
  list and intersects it with actual current session identities; no default all.
- Authority connect/disconnect transitions call `markCheckPresence`, including
  disconnect during reconnect grace, before seat release. The old blanket
  `lastJoinAt` refresh for reserved sessions was removed; unrelated operations
  can no longer turn a disconnected delivered student into a false join.
- Delivery ACK is recorded only after a successful transport ACK.
  Confirm/decline is first-terminal-wins and idempotent. Overlapping active
  checks are rejected; each intended check has one visible prompt.
- Outcomes are finalized at the deadline into one authoritative record per
  addressed student: confirmed, declined, missed (delivered while eligible) or
  unknown (undelivered/disconnected/insufficient evidence). Later disconnect,
  reconnect, classroom end or process restart cannot change the frozen outcome.
- Unified teacher student view extends the existing roster/status dialog with
  all roster entries and numbered unknown participants, never-joined/online/
  offline state with available evidence, cumulative attendance and submission
  counts with denominators, manual/automatic/combined delivered, confirmed,
  missed, declined and unknown counts. Zero delivered is 未抽查.
- Tests: `node --test classroom-check.test.cjs` — 4 passed / 0 failed:
  direct authority response/expiry, frozen outcomes across disconnect/restart
  with two students, actual loopback authority/transport with two connected
  students plus an unrelated still-connected student operation between
  disconnect and deadline (one disconnect-before-deadline unknown, one
  connected-no-response missed, frozen through reconnect), and diagnostics
  rotation/redaction.
- Focused C2 suite — 34 passed / 0 failed.
- Raw logs: `evidence/classroom-check-test.log`, `evidence/c2-unit.txt`.
- Desktop recovery smoke expectation now matches the intended summary wording
  `当前在线 1 人（已知 0，未知 1）`; Electron execution remains blocked locally
  before a window, so no GUI result is claimed.
- No VPS, public listener, real credentials, paid service, new CI, merge, tag or
  release.
