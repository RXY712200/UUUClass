# Ordinary classroom window policy — evidence

- Branch: `integration/d1-window-policy`
- Base: frozen PR13 `b4d5d617d45fe48db396ca3e25426b76e7d92d9b`
- Classroom policy is teacher-owned in the existing classroom record:
  - global fullscreen and always-on-top default off for each new classroom;
  - per-student `follow`, `enable` or `exempt` override;
  - explicit overrides survive global toggles;
  - new join/rejoin evaluates the current classroom policy.
- Only the teacher gateway can change policy. Student state receives the effective
  policy; the existing student main-process BrowserWindow applies native
  fullscreen/always-on-top to the whole application window.
- Student UI computes one final effective policy after the accepted state/status
  update. Remote mode requires ready status; cached enabled state is released on
  disconnect/revocation/error, missing identity, ended classroom or stale update.
  Local student mode uses its legitimate bound Gateway policy. Classroom end
  resets policy to default and clears overrides. Editor, preview, materials and viewer remain ordinary in-window
  features.
- Teacher unified roster/status view contains the global switches and per-row
  three-state control; no new dashboard or tab system.
- Tests: `node --test classroom-window-policy.test.cjs` — 2 passed / 0 failed:
  policy combinations and end reset; final selector releases cached enabled policy
  on disconnected/revoked/missing identity/ended and restores on ready, with
  local valid path. Focused C2 suite — 34 passed / 0 failed.
- Raw logs: `evidence/window-policy-test.log`, `evidence/c2-unit.txt`.
- Limitation: Electron GUI execution remains blocked locally before a window;
  native BrowserWindow fullscreen/topmost and the teacher/student UI controls are
  source-wired and logic-tested, not GUI-claimed. Actual Windows whole-window
  behavior belongs to D3/D4.
- No admin maintenance, hidden sequence, RTC, media, installer, live service,
  new CI, merge, tag or release.
