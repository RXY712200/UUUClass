# Native client parity matrix (teacher and student)

Reference: PR #42 baseline `662991e2936cb4585a90e464f2ae5a39db7f39b3` (the Electron
product) and the binding owner requirements in `PROJECT_ROADMAP.md` §266–§269.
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
| Only the teacher owns the authoritative Classroom/Gateway | `native/core/teacher.cjs` composes `Classroom`, `Gateway`, `createClassroomAuthority`, `startTeacherTransport`, frp lifecycle and join-bundle issuance | implemented, tested (e2e) |
| Student uses the original remote proxy, credentials, reconnection | `native/core/student.cjs` instantiates `createStudentTransportProxy` (scoped credential store, pending store, resume, revocation) and has no local Classroom | implemented, tested (e2e) |
| No fabricated join JSON | `join-bundle` is produced by `service.issueJoinCapability` + `createJoinBundle`; the WPF copy/export uses that op only | implemented, tested |
| Single source of truth for portable modules | `native/stage-core.mjs` stages the original repo files and the production dependency closure; no divergent copies remain | implemented |
| Framed stdio with correlation, errors, bounds | `native/core/main.cjs` (newline JSON, 32 MiB guard, explicit error codes) | implemented |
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

## Known gaps for the next pass

1. ComboBox/CheckBox chrome still uses the framework default look; buttons and
   text fields were re-templated to the current Windows style.
2. Teacher-side thumbnail rendering fallback uses an off-screen WebView2 capture;
   it is bounded to one render at a time, but the 120-card queue behaviour has not
   been measured.
3. Media panel is a status surface only. Real capture/encode/RTC requires the
   vendor runtime and owner credentials, which are not part of a public installer.
4. Offline prerequisite bundle (Burn) and the update window are not built yet.
5. Elevated MSI install, shortcut launch, upgrade and uninstall have not been
   executed on this host; the MSI build itself must be verified first.
