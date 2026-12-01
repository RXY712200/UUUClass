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
| Media control plane (teacher authority, student views) | `native/core/media-teacher.cjs`, `media-student.cjs`, `MainWindow.Media.cs` wire the portable `ClassroomMedia` authority, teacher server link, screen source, student receiver, idle rule and allowance/loss lifecycle into the framed core | implemented, tested (`media-control.json`); real capture/RTC blocked on packaged FFmpeg + provider profile |\n| Only the teacher owns the authoritative Classroom/Gateway | `native/core/teacher.cjs` composes `Classroom`, `Gateway`, `createClassroomAuthority`, `startTeacherTransport`, frp lifecycle and join-bundle issuance | implemented, tested (e2e) |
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
| Join bundle copy/export | clipboard + save dialog | `复制课堂加入文本` / `导出课堂加入信息` via core | implemented |
| Gallery + review + correction | thumbnails, review diagnostics, copy as correction exercise | `作品墙` cards, `review`, `source` on publish | implemented (thumbnails: upload path; teacher-side render fallback partial) |
| Materials (images) | nativeImage packaging, `addMaterial` | `发送课堂图片` → PNG data URL → core `send-image` | implemented |
| Statistics save/open | JSON snapshot + read-only viewer | menu 统计 + `StatisticsWindow` | implemented |
| Diagnostics log/export | log folder + export | menu 诊断 via core ops | implemented |
| Server profiles | full dialog with protected paths | `ServerProfileWindow` + original `server-profile-ipc` handlers | implemented |
| Maintenance/super-admin corrections | password-gated `admin*` ops | Members policy paths use the same authority ops; password UI | partial (no dedicated maintenance dialog yet) |

## Student flow

| Area | Old behaviour | Native | Status |
|---|---|---|---|
| Join by pasted text / file | textarea + file import, id/name, resume | `JoinWindow` + core `import-join` and `join` | implemented, tested (e2e via proxy) |
| Join status and phases | phase + message in dialog | bar text + error line from `join-status` | implemented |
| Attendance confirm | dialog with countdown | `CountdownWindow` + `confirm` | implemented |
| Classroom check respond | confirm/decline + ack | `CountdownWindow` + `checkAck`/`checkRespond` | implemented |
| Presence challenge | `present` | dialog + `present` | implemented |
| Draft / submit | autosave draft, immutable submit, thumbnail upload | `保存草稿` / `提交作答` + version fencing | implemented, tested (e2e) |
| Local document open/save/save-as | `local-open`, `local-save`, dirty prompt | editor + native dialogs, Ctrl+S/Ctrl+Shift+S | implemented |
| Materials list with retry | retrieve + cache + viewer | materials bar + `retrieve-material` + viewer | implemented |
| Pending archive | list/copy/delete unconfirmed operations | `PendingArchiveWindow` | implemented |
| Window policy | fullscreen/topmost follow | `apply-window-policy` + overrides | implemented |

## Installer and delivery

| Requirement | Native | Status |
|---|---|---|
| Normal multi-file self-contained win-x64 | `PublishSingleFile=false`, no runtime extraction | implemented |
| Complete Node core in package | publish tree contains `core/` (staged modules, node.exe, node_modules) | implemented |
| Role-specific MSI, Program Files, path selection UI | WiX `WixUI_InstallDir`, per-role product/upgrade codes | implemented (build verified; elevated install not yet run) |
| Desktop + start menu shortcuts with application icon | shortcut components with `Icon="AppIcon"` | implemented |
| ARP/installer icon | `ARPPRODUCTICON` + MSI icon table | implemented |
| Upgrade preserving user data | MajorUpgrade; user data lives in `%APPDATA%\UUUCLASS` | implemented (upgrade not yet run) |
| Offline prerequisite chain (WebView2/VC++) | none yet; WebView2 Evergreen is detected at runtime | missing |
| In-app update window + AtomGit verification | not implemented in this pass | missing |
| Media/RTC live path | control plane absent; vendor RTC runtime is operator-private and not redistributable without approval | blocked |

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

## Known gaps for the next pass

1. Media control plane: the branch still has no capture/encode/RTC wiring; only a
   status surface exists. This needs the vendor runtime and owner credentials.
2. A WiX Burn offline prerequisite bundle (WebView2/VC++ payload) is not built;
   the role MSI installs the application and its staged Node/core files.
3. Elevated MSI install, shortcut launch, in-place upgrade and uninstall must be
   executed on the owner host; only build and administrative extraction are
   verified here.
4. Gallery thumbnail queue behaviour at 120 submissions has not been measured.
5. Student-side profile/settings parity still needs a pass against the original
   `ui.js` panels.## Distribution status after this pass

| Item | State | Evidence |
| --- | --- | --- |
| Role MSI (teacher/student) | built from current HEAD, perMachine, WixUI_InstallDir, per-role UpgradeCode, icon/shortcuts/ARP | `native/dist/UUUCLASS-Native-*.msi`, hashes in the completion report |
| Complete offline Setup bundle | WiX Burn chains signature-verified WebView2 Evergreen standalone + VC++ 2015-2022 x64 redistributable + role MSI; prerequisites are skipped when already installed | `native/installer/bundle.wxs`, `fetch-prereqs.ps1`, `native/dist/UUUCLASS-Native-Setup-*.exe` |
| Prerequisite payloads | fetched from official Microsoft endpoints, Authenticode-verified, manifest with SHA-256 in `native/installer/prereq/manifest.json`; not committed | `native/installer/fetch-prereqs.ps1` |
| Update handoff | Setup bundle self-elevates; bare MSI starts through `msiexec` with the `runas` verb; cancel (1223/1602) keeps the current version; 0/3010/1641 restart the same role; every attempt is recorded in `update-state.json` | `native/UUUClass.Native/UpdateWindow.cs` |
| Real elevated install/upgrade/uninstall | **blocked in this environment**: the harness shell is not elevated and approval prompts are disabled, so UAC cannot be completed here. Installer build, payload verification, bundle assembly and administrative extraction are verified. | environment limitation, owner/Codex host needed |
## §276 gap closure (source + evidence at this HEAD)

| Confirmed gap | Implemented fix | Evidence |
| --- | --- | --- |
| Startup update gate was after the classroom timer | classroom window hidden until the mandatory gate finishes; verified update installs automatically and restarts, offline/unconfigured/failed checks allow entry, manual check refused during a live classroom | `native/evidence/screens/startup-gate.png`, `UpdateWindow.cs`, `MainWindow.xaml.cs` |
| Public update metadata required user configuration | release defaults ship in `native/core/update-defaults.json` (empty until the owner publishes); user file/env only override | `native/core/update-ops.cjs` |
| `.uuuconfig` import missing | choose → review → merge/replace flow in the server profile window through the existing IPC | `MainWindow.Dialogs.cs`, `server-profiles.test.cjs` |
| No real file drag-and-drop | Explorer drop for join bundles, local HTML/CSS and images; join dialog accepts a dropped bundle | `native/UUUClass.Native/Drops.cs` |
| Student maintenance broken and visible | positional password arguments, `provisioned`/`localActive` fields, authorized bounded window release, hidden About-only entry | `student-maintenance-release.test.cjs` |
| Student window policy read a non-existent field | reads `global`/`onTop` and honours the maintenance release | `MainWindow.Student.cs` |
| Unsaved edits overwritten on exercise switch | save/discard/cancel guard for exercise switch and template load | `MainWindow.Student.cs`, `MainWindow.Editor.cs` |
| Student frame presentation missing | bounded BGRA frame buffer → WPF `WriteableBitmap`, stop/failure clearing | `native/evidence/screens/student/media-frame.png`, `frame-bridge.json` |
| Burn bundle had no graphical directory choice | `WixInternalUIBootstrapperApplication` shows the role MSI wizard including the install-directory page | `native/installer/bundle.wxs` |
| No native CI | `native-windows-client.yml` runs core tests, both WPF role builds and MSI packaging | `.github/workflows/native-windows-client.yml` |

Still external: real RTC capture/decoding (licensed runtime + owner credentials),
elevated install/upgrade/uninstall on an owner machine, Authenticode signing and the
3–8 PC classroom trial.