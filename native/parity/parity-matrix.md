# Native client parity matrix (teacher and student)

Reference: PR #42 baseline `662991e2936cb4585a90e464f2ae5a39db7f39b3` (the Electron
product) and the binding owner requirements in main `PROJECT_ROADMAP.md` §266–§274.
The statuses below are reconciled against the actual current implementation and
the evidence files named next to them; rows marked partial/blocked/missing are the
honest remaining gaps, not a claim of completion.
Status values: **implemented** = real code path wired to the authoritative
classroom core; **tested** = exercised with actual running code in this branch;
**partial** = present but deliberately narrower than the original;
**blocked** = external dependency missing; **missing** = not implemented yet.

The UI element inventory was produced from the original sources before the native
implementation: `native/parity/ui-inventory.md` (every control, dialog, shortcut
and menu) and `native/parity/core-ops.md` (every IPC channel, operation and the
authoritative state schema). Those two files are the traceability reference for
the rows below.

## Architecture

| Requirement | Native implementation | Status |
|---|---|---|
| Media control plane (teacher authority, student views) | `native/core/media-teacher.cjs`, `media-student.cjs`, `MainWindow.Media.cs` wire the portable `ClassroomMedia` authority, teacher server link, screen source, student receiver, idle rule and allowance/loss lifecycle into the framed core; `media-runtime.cjs` locates the packaged LGPL capture runtime beside the installed app (explicit host layout from WPF, no PATH fallback) and the student receiver derives its transport-backed grant port and real SDK DLL directory from the student session | implemented and tested over the real VPS/RTC path: owned-window capture → h264_mf encode → ingress/worker → decode → FrameBridge → WPF 16:9 surface; WPF teacher/student live playback reached 773 and 410 frames with continuously changing screenshots; the current private runtime now fails closed with `insufficient-allowance` because every app slot holds an unconfirmed-retirement block (see Current gaps), so new live sessions need reconciliation before more live runs |\n| Only the teacher owns the authoritative Classroom/Gateway | `native/core/teacher.cjs` composes `Classroom`, `Gateway`, `createClassroomAuthority`, `startTeacherTransport`, frp lifecycle and join-bundle issuance | implemented, tested (e2e) |
| Student uses the original remote proxy, credentials, reconnection | `native/core/student.cjs` instantiates `createStudentTransportProxy` (scoped credential store, pending store, resume, revocation) and has no local Classroom | implemented, tested (e2e) |
| No fabricated join JSON | `join-bundle` is produced by `service.issueJoinCapability` + `createJoinBundle`; the WPF copy/export uses that op only | implemented, tested |
| Single source of truth for portable modules | `native/stage-core.mjs` stages the original repo files and the production dependency closure; no divergent copies remain | implemented |
| Framed stdio with correlation, errors, bounds | `native/core/main.cjs` (newline JSON, 64 MiB guard, explicit error codes, `ui.respond`/read-only bypass, contained rejection reporting) | implemented, tested (`core-host-roundtrip.json`) |
| Role separation enforced by build | `Role` MSBuild constant, separate publish directories, student build cannot act as teacher | implemented |

## Teacher classroom operations

| Area | Old behaviour | Native | Status |
|---|---|---|---|
| Create/end classroom | `create` / `end` | sidebar `创建课堂` / `结束课堂` via `command` | implemented, tested (core) |
| Roster text/range import | textarea + range append in import dialog | `ImportRosterWindow` incl. range generation, `roster` op | implemented |
| Excel `.xlsx` import | ExcelJS parse, A=id B=name, leading zeros | `import-roster` op with base64 bytes → `parseRoster` | implemented, tested (parse path via core) |
| Members dialog | 10 columns, filters, per-student policy, release seat | `MembersWindow` reproduces columns, history filter, policy select, release | implemented |
| Attendance rounds | `attendance` / `closeAttendance`, authoritative deadline | sidebar buttons + countdown text | implemented, tested (e2e) |
| Classroom check | `check` manual, configurable duration | `课堂抽查` + duration input | implemented, tested (e2e) |
| Exercise publish/stop | HTML+CSS definition, minutes, CSS policy | `发布练习` / `提前结束练习` | implemented, tested (e2e) |
| Library (prepare/load/delete) | `prepare`, `deleteDefinition` | 保存到题库 / 载入选中练习 / 删除选中练习 | implemented |
| Join bundle copy/export | clipboard + save dialog | `复制课堂加入文本` / `导出课堂加入信息` via core; the UI request is dispatched on the window STA thread, so the clipboard actually receives the bundle (verified: 1922-byte join JSON + success notice) | implemented, tested (WPF clipboard) |
| Gallery + review + correction | thumbnails, review diagnostics, copy as correction exercise | `作品墙` cards with uploaded thumbnails, WebView2 fallback rendering when a student upload is missing, `查看源码与网页` review and `复制为纠错练习`; uploaded thumbnails refresh through the server `thumbnailRevision`, fallbacks/failures are not cached, one bounded retry | implemented |
| Materials (images) | nativeImage packaging, `addMaterial` | `发送课堂图片` → PNG data URL → core `send-image` | implemented |
| Statistics save/open | JSON snapshot + read-only viewer | menu 统计 + `StatisticsWindow` | implemented |
| Diagnostics log/export | log folder + export | menu 诊断 via core ops | implemented |
| Server profiles | full dialog with protected paths | `ServerProfileWindow` + original `server-profile-ipc` handlers | implemented |
| Maintenance/super-admin corrections | password-gated `admin*` ops | dedicated `测试维护模式` dialog: password gate, audit, and attendance / check / window / connection / submission corrections through `maintenance-correct` | implemented, tested (`classroom-maintenance.test.cjs`) |

## Student flow

| Area | Old behaviour | Native | Status |
|---|---|---|---|
| Join by pasted text / file | textarea + file import, id/name, resume | `JoinWindow` + core `import-join` and `join` | implemented, tested (e2e via proxy) |
| Join status and phases | phase + message in dialog | bar text + error line from `join-status` | implemented |
| Attendance confirm | dialog with countdown | `CountdownWindow` + `confirm` | implemented |
| Classroom check respond | confirm/decline + ack | `CountdownWindow` + `checkRespond` (the student transport has no separate ack operation) | implemented |
| Presence challenge | `present` | dialog + `present` | implemented |
| Draft / submit | autosave draft, immutable submit, thumbnail upload | `保存草稿` / `提交作答` with version fencing; the legacy product only reports the pending-save hint (`activity.pendingSave`) and has no timer autosave, which the native editor preserves; after an acknowledged submit the thumbnail is rendered from the immutable submission's html/css/CSS mode/filename and uploaded with that version | implemented, tested (e2e) |
| Local document open/save/save-as | `local-open`, `local-save`, dirty prompt | editor + native dialogs, Ctrl+S/Ctrl+Shift+S | implemented |
| Materials list with retry | retrieve + cache + viewer | materials bar + `retrieve-material` + viewer | implemented |
| Pending archive | list/copy/delete unconfirmed operations | `PendingArchiveWindow` | implemented |
| Window policy | fullscreen/topmost follow | `apply-window-policy` + overrides | implemented |

## Installer and delivery

User-facing packages are the two Inno Setup installers
(`native/installer/inno/uuuclass-setup.iss`), built by
`native/installer/build-setup.ps1`. The MSI remains an internal/CI comparison
artifact and is not presented to ordinary users.

| Requirement | Native | Status |
|---|---|---|
| Installer, shortcuts, Installed Apps, uninstaller, window titles | "UUU课堂（教师端）" / "UUU课堂（学生端）" everywhere a person sees a name; internal exe and core file names unchanged | implemented |
| Default production directory | 64-bit `Program Files\UUUCLASS\Teacher` / `\Student`, changeable in the wizard; a genuine same-role upgrade keeps the previously chosen directory; fixture builds use a separate AppId/user directory | implemented, elevated install not executed here |
| Completion-page launch | checked-by-default "运行 UUU课堂（教师端）" option for interactive installs, launched as the original unelevated user; silent upgrade uses `/LAUNCHAFTER=1` so nothing launches twice | implemented and exercised with the unelevated fixture installer |
| Separate role identity | distinct AppId/UpgradeCode, directory and Setup file per role | implemented |
| WebView2 | detected in HKLM (both views) and HKCU before any write; never bundled, downloaded or installed; `0`/`0.0.0`/`0.0.0.0` rejected; Chinese dialog opens the official Microsoft page, copies the address and stays open | implemented; dialog photographed; real machine has the runtime |
| VC++ 2015-2022 x64 | version-aware reuse (>= 14.29.30133), bundled Microsoft redistributable executed only when missing/older, never uninstalled by UUUCLASS | implemented; host fixture reused 14.51.36247.00 |
| Update handoff | installer started first, then a detached helper waits for it, checks its exit code and the installed role version, relaunches the new version on success or the still-intact old executable on failure/cancellation, and records the outcome in `update-state.json`; a cancelled/failed start keeps the current window usable | implemented |
| Reproducible build entry | `build-setup.ps1` stages the full production dependency closure, publishes both roles, compiles both setups and writes `native/dist/setup-manifest.json` with bytes/SHA-256 | implemented |
| CI | `native-windows-client` builds both setups on Windows, fetches the Microsoft VC++ payload, installs Inno Setup and runs `verify-setup.ps1` | added |
| Real install/launch/upgrade/uninstall | unelevated fixture installer executed from `C:\Users\rxy71\Desktop`: install, launch (window "UUU课堂（教师端）", core ready), 0.2.0→0.2.1 upgrade keeping the chosen directory, and uninstall removing the program directory while keeping user data. The production Setup copied to the Desktop with a matching SHA-256 raises the standard Windows UAC prompt on the secure desktop; that prompt cannot be approved from this session, so the elevated install itself remains the owner action. Evidence: `native/evidence/screens/installed-teacher-main.png`, `installed-startup-gate.png` | fixture verified end-to-end; elevated production install pending owner UAC approval |
## Implemented in this pass (source + self-test evidence)

| Area | Native implementation | Evidence |
| --- | --- | --- |
| Roster window | green heading accent, centered 75% divider (#D3D3D3, 0.8), #F8F9F8 window, centered 96% white table with ten star columns, in-place row updates keyed by identity, per-student 全屏加置顶 / 取消全屏加置顶 driven by the effective policy, 跟随全班 picker, 编辑, 释放席位 | `native/evidence/screens/ui/members-window.png` |
| Two-state switches | one `ToggleSwitch` control (40x22 track, 16 px thumb, grey/green, Space, disabled/focus states) for 显示历史身份与已离开记录 and the merged 全班全屏加置顶 | same screenshot |
| Record editing | owner-password gate, classroom-scoped audit before/after, connection / attendance / check / submission corrections; the submission correction is stored apart from the immutable source and thumbnail and feeds the roster cell and statistics | `classroom-maintenance.test.cjs`, `statistics.test.cjs` |
| Operation feedback | user-initiated failures raise a centered native dialog; status line stays for background polling | `UpdateWindow`, `MemberRecordWindow`, `ActAsync` |
| HTML template | the shipped multiline template loads with its LF breaks, two-space indentation and blank body line; the editor reports its own line count in the diagnostic log | `native/evidence/screens/wpf-teacher-template.png` |
| Preview | real WebView2 rendering through the production pipeline, external CSS inlined only for an explicit matching link, CSP first, style-text breakout escaped | `native/evidence/screens/preview-render2.png`, `preview-document.mjs` |
| Host dialogs | `ui.respond` and read-only snapshots bypass the ordered queue, dialogs expire explicitly, state stays responsive while a dialog is open | `native/evidence/core-host-roundtrip.json` |
| Clipboard images | native clipboard/file read, 1600x1200 fit plus 0.85 reduction to the 900000-character PNG limit, preview before send | source |
| Materials | automatic download on arrival/join/rejoin with downloading/available/failed-retry states and the core cache | source |
| Classroom ZIP | verified archive with manifest and per-entry SHA-256, history import that keeps the live classroom current and refuses duplicates/tampering | `classroom-zip.test.cjs` |
| Update | signed-manifest download gate reused unchanged, SHA-512 verification, MSI handoff, native update window with msiexec/relaunch, silent entry when unconfigured or offline | `native/evidence/core-update-check.json` |
| Real WPF live media, both roles concurrently on one PC | WPF teacher broadcast an owned window over the VPS/RTC path while the WPF student joined, watched and painted continuously; screenshots `wpf-live-1.png`, `wpf-live-2.png` differ and the painted sequence advanced past 700 frames; separate data directories, no port/lock conflict | `native/evidence/screens/wpf-live-1.png`, `wpf-live-2.png` |
| Idle warning countdown | the teacher warning dialog updates 10 → 1 every second and the broadcast stops at zero; the authority enforces the same 10 s deadline independently of UI telemetry | observed live; `MainWindow.Media.cs`, `coordinator.mjs` |
| Clipboard/file dialog dispatch | UI requests now run on the window STA dispatcher; join-text copy produced the 1922-byte bundle and the success notice, and export/save dialogs use the same path | live teacher run |
| Frame coherence and stale scope | the frame file carries a trailing sequence word and the broadcast/generation scope; the WPF drops torn or out-of-scope frames after the async read | `frame-bridge.cjs`, `MainWindow.Media.cs` |
| Renewal bounded retry | transient ACK deadlines retry inside the independent 6 s host lease (2.5 s per attempt); authoritative refusals or a stale lease still stop the broadcast | `coordinator.mjs`, `server-link.mjs` |

## Current gaps and gates

1. Live media after the current server state: the private runtime blocks all 15 app
   slots with `retirement-unconfirmed`/`restart-unconfirmed` records left by
   interrupted development sessions; the scheduler therefore refuses new viewer
   demands and reports the generic `insufficient-allowance`. The provider usage
   sync returns no rows (`refreshedApps: 0`), so provider-verified reconciliation
   cannot clear them here. This is the product's fail-closed design; a clean
   provider observation (or a freshly reconciled deployment) is required before
   further live sessions. The ledger itself is not reset and uses only 6666-minute
   budgets with tiny actual usage.
2. End-to-end latency measurement over the real path is prepared but not obtained:
   the harness (owned colour-flash source window, same-PC wall clock, WPF video
   centre pixel sampling at ~2 ms) is ready, but the blocked app slots above
   prevented a new live broadcast/student demand cycle.
3. Elevated install, in-place upgrade and uninstall on the owner host: the
   production Setup raises the standard Windows UAC prompt; completing it needs an
   interactive owner click. The unelevated fixture installer covers the full
   install → launch → upgrade → uninstall lifecycle.
4. Authenticode signing and the 3–8 PC classroom trial remain owner actions.
5. Gallery thumbnail queue behaviour at 120 submissions has not been load-measured;
   ordinary class sizes work through the upload path and the render fallback.
6. Student window policy, maintenance release and reconnect handling are covered by
   `classroom-window-policy.test.cjs` and the core e2e; observing them across real
   multiple hosts belongs to the classroom trial.

## Delivery status

| Item | State | Evidence |
| --- | --- | --- |
| Role Setup (Inno) | both roles built from current HEAD: Chinese names, 64-bit Program Files default, separate AppIds, checked-by-default launch, VC++ reuse, WebView2 preflight, fixture isolation | `native/dist/setup-manifest.json`, `native/installer/inno/uuuclass-setup.iss` |
| MSI (internal comparison) | per-role perMachine MSI with role UpgradeCodes, icon/shortcuts/ARP; not presented to users | `native/dist/UUUCLASS-Native-*.msi` |
| Installer lifecycle | unelevated fixture: install, launch (`UUU课堂（教师端）`, core ready), 0.2.0→0.2.1 upgrade keeping the chosen directory, uninstall removing the program directory and keeping user data | `native/evidence/screens/installed-teacher-main.png`, `installed-startup-gate.png` |
| Update handoff | detached helper waits for the installer, verifies exit code and installed role version, relaunches the new or old executable, records the outcome; start cancellation keeps the window usable | `native/UUUClass.Native/UpdateWindow.cs` |
| CI | `native-windows-client`: core tests, WPF role builds, role Setup build with contract assertions, MSI packaging | `.github/workflows/native-windows-client.yml` |

Still external: real RTC media (licensed runtime + credentials), elevated
install/upgrade/uninstall on the owner host, Authenticode signing and the 3–8 PC
classroom trial.