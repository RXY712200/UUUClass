# D1 server profile feature — evidence

- Branch: `integration/d1-unified-candidate`
- Base lineage: frozen PR25 `06e961b8070dc7372cf9f8ce78b0a65e5ba3abc4`
  (PR22 + PR23), PR24 test/evidence retained.
- Teacher-only Settings → Server configuration dialog supports saved profiles,
  select/delete, public export and confirmed import. Profiles are role-userData
  local, atomically persisted, and contain no secret/token/key/password fields;
  import/export is public configuration only. Switching is rejected while a
  classroom is active and reports restart requirement after changes.
- Contract `uuuclass.server-profile/1`:
  - `mode`: `volcengine-vps` (formal) or `self-hosted-experimental`;
  - `name`, optional HTTPS `endpoint` (no credentials), `port`, `route`,
    non-secret `appIdPool` identifiers, `trust` reference;
  - selected profile loaded before media bootstrap. Explicit `--media-config`
    retains precedence; no live config is invented.
- Formal mode readiness reports unavailable in this offline candidate; local
  teaching remains, media does not start, and no owner infrastructure is
  assumed or silently selected.
- Experimental self-hosted mode is persisted/selectable but explicitly reports
  `实验性功能：未经真实服务器测试，不保证实际可用性。`; no backend, cascade,
  receiver or generic-VPS claim is made.
- No secrets reach renderer/preload/student/join/log/export; provider AppIds are
  identifiers only. No third identity system.
- Actual staged teacher startup fixture (Electron API doubles, not GUI) stages
  the app, writes a selected formal profile, executes actual staged main/preload,
  verifies profile IPC/preload availability, and confirms `profileSelectedId`
  with readiness false. Existing student staged role also still starts.
- Tests:
  - `server-profiles.test.cjs`: 3/3 (persistence/secret rejection/readiness,
    teacher-only and active-class switch prohibition, explicit secret-free
    import/export).
  - `integration/product/tests/profile-staging.test.mjs`: 1/1 actual staged
    main/preload teacher startup.
  - `integration/product/tests/staging.test.mjs`: teacher and student staged
    roles pass.
  - `composition.test.cjs`: 5/5 (main/preload/menu/scripts/closure).
- Prior §131.1 evidence remains: maintenance 7/7, lifecycle 1/1, grants 21/21,
  media-session 4/4, 38 focused checks.
- Limitations: no real endpoint probe, VPS, RTC/provider call, credential,
  native media playback, GUI, installer or deployment. Formal live backend and
  provider/token/allowance/rights gates remain external. The self-hosted mode is
  explicitly experimental and unavailable for live start.
- No packaging work, manual CI, merge of existing PRs, tag or release.
