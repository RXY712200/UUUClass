# Native Windows client (WPF + bundled classroom core)

Draft PR #43 on branch `integration/native-windows-client`, based on PR #42
(`662991e2`). The Linux server, its deployment and the classroom protocol are
unchanged.

## Architecture

- **WPF shell** (`native/UUUClass.Native`): native menus, dialogs, AvalonEdit
  HTML/CSS editors, WebView2 used only to render authored HTML/CSS, gallery and
  the statistics viewer. The role is compiled in (`-p:Role=teacher|student`), so
  launching the installed student EXE can never start teacher authority.
- **Headless Node core** (`native/core`): one child process per role over framed
  JSON-lines stdio. The teacher core owns the only authoritative `Classroom`,
  `Gateway`, `createClassroomAuthority`, `startTeacherTransport`, frp lifecycle
  and join-bundle issuance. The student core instantiates the original
  `createStudentTransportProxy` (scoped resume credential, pending-command store,
  reconnection, revocation) and has no local Classroom.
- **Staging** (`native/stage-core.mjs`): the original repository modules and the
  production dependency closure are copied into `native/core/app` (build output,
  not committed), so there is a single source of truth for classroom semantics.

## Build

```powershell
# 1. production JS dependencies (exceljs, parse5, entities, socket.io-client, socket.io)
npm ci --omit=dev
# 2. stage the portable modules into native/core/app
node native/stage-core.mjs
# 3. build the complete role packages (multi-file self-contained win-x64 + WiX MSI)
pwsh -File native/installer/build-msi.ps1
```

Artifacts: `native/dist/UUUCLASS-Native-teacher-x64.msi` and
`native/dist/UUUCLASS-Native-student-x64.msi`. Each MSI installs the whole
publish tree (native executable, .NET 10 self-contained runtime, `core/` with the
bundled Node LTS, staged modules and `node_modules`), a Program Files target
that the user can change in the standard install-directory page, desktop and
start-menu shortcuts with the application icon, and an ARP icon. Teacher and
student have separate product identities and upgrade codes; user data lives in
`%APPDATA%\UUUCLASS\<role>` and is untouched by upgrades.

Package hashes are recorded in the completion report for the exact delivered HEAD;
they are intentionally not duplicated here because every rebuild changes them
(WiX embeds timestamps) and a stale table is worse than none. `native/dist` is
git-ignored: the MSIs and Setup bundles are built locally, and the exact bytes are
identified by the SHA-256 values reported with each delivery.

## Verification performed

- `node native/core/tests/core-e2e.mjs`: real teacher core + real remote student
  core over the TLS relay fixture with a teacher-issued join capability —
  teacher authority, student admission, authoritative classroom state, teacher
  `create` rejection for the student role, attendance deadline and confirmation,
  teacher-configured check duration, draft and immutable submit, thumbnail
  dimension rejection, teacher `end` propagation, diagnostics directory.
  Recorded in `native/evidence/core-e2e.json`.
- Real WPF window started and rendered authoritative state (screenshots in
  `native/evidence/screens`). The build machine's AppContainer-style file sandbox
  denies `%APPDATA%\UUUCLASS` and `%TEMP%\WPF` to processes started from the
  agent shell, so the visual checks ran with `UUUCLASS_TEST_USER_DATA` and a
  workspace `TEMP`; this is a test-environment restriction, not an application
  requirement.
- Administrative MSI extraction (`msiexec /a`) succeeds: 991 files, and the
  extracted tree contains `UUUClass.Native.exe`, `core/main.cjs`, `core/node.exe`
  and `core/app/domain.cjs`.

## Distribution (one complete offline setup per role)

```
# official Microsoft prerequisites: signature-verified, not committed
pwsh -File native/installer/fetch-prereqs.ps1

# publish + harvest + MSI + complete offline Setup.exe for teacher and student
pwsh -File native/installer/build-msi.ps1 -DotnetRoot <dir containing dotnet.exe>
```

`native/dist` receives `UUUCLASS-Native-<role>-x64.msi` and
`UUUCLASS-Native-Setup-<role>-x64.exe`. The Setup bundle chains the official
WebView2 Evergreen standalone installer and the VC++ 2015-2022 x64 redistributable
with the role MSI, so an ordinary teacher or student only downloads and
double-clicks one file: no separate .NET, Node, WebView2, VC++ or FFmpeg step.
Prerequisites already installed at a supported version are skipped by the bundle
detection rules. A different installation directory can be preselected with
`Setup.exe INSTALLFOLDER="D:\UUUCLASS Teacher"`.

## Update channel

`update.json` in the role data directory (or the `UUUCLASS_UPDATE_*` environment
variables for a loopback test) configures the signed-manifest channel:

```json
{ "feedUrl": "https://…/latest.json",
  "versionPointerUrl": "",
  "publicKeyPem": "-----BEGIN PUBLIC KEY-----\n…",
  "allowedHosts": ["api.atomgit.com", "file-cdn.gitcode.com"],
  "atomgitApiBase": "" }
```

The verified artifact may be the role Setup bundle (recommended) or a bare MSI; the
type is sniffed from the bytes. A bundle self-elevates; an MSI is started through
`msiexec` with the `runas` verb. Cancelled elevation (1223/1602) keeps the current
version, 0/3010/1641 restart the same role, and every attempt is written to
`update-state.json` in the role data directory. Unsigned development builds are
reported as unsigned; Authenticode signing requires the owner's certificate.

## Media control plane

`native/core/media-teacher.cjs` and `native/core/media-student.cjs` wire the
portable `ClassroomMedia` authority, the teacher server link, the screen source and
the student receiver into the framed native core: explicit source selection,
start/stop/manual continue, the 30 s idle warning with the native
continue/stop dialog, the 40 s system-idle stop, allowance hard stop, teacher-loss
cleanup and student media views. Real capture needs the packaged LGPL FFmpeg media
runtime and real publication needs the owner's licensed provider profile and
credentials; without them the window shows the exact reason and the classroom keeps
working.

## Verification performed

- `node native/core/tests/core-e2e.mjs` — 14 teacher/student TLS checks.
- `node native/core/tests/host-roundtrip.mjs` — host dialog round-trip and responsive state.
- `node native/core/tests/media-control.mjs` — 23 media control-plane checks.
- `node native/core/tests/update-check.mjs` — signed-manifest download, SHA-512 and MSI handoff.
- `node --test classroom-zip.test.cjs classroom-maintenance.test.cjs statistics.test.cjs classroom-window-policy.test.cjs classroom-materials.test.cjs`
- `native/evidence/screens/ui3/teacher-main.png`, `native/evidence/screens/ui3/members-window.png`,
  `native/evidence/screens/preview-render2.png` — real window and WebView2 rendering.

## Startup update gate

The classroom window is created hidden. After the core reaches ready, a mandatory
update gate window performs the bounded check first:

- configured channel + verified newer package: the installer starts automatically
  (UAC for a per-machine install), the client waits, then restarts the same role.
  There is no "install later" action on this gate.
- no newer version, unconfigured channel, offline or any check/verify failure: the
  gate shows the reason and enables **进入课堂**; the classroom is never blocked by
  the network.
- manual **检查更新** from the menu is refused while a classroom is live.

Release metadata ships beside the core in `native/core/update-defaults.json`, so an
ordinary user never enters a URL or public key. The current build ships it empty
(no owner-published public channel yet), which the gate reports honestly.

## File drop and configuration import

- Dragging a join bundle (`.json`/`.txt`), local HTML/CSS (`.html`/`.css`) or an
  image (`.png/.jpg/.webp/.bmp/.gif`) onto the window uses the same open/send paths
  as the buttons; unknown types are refused. The join dialog also accepts a dropped
  bundle.
- Teachers import a `.uuuconfig` through **设置 → 服务器配置 → 导入 .uuuconfig…**:
  choose, review the validated profiles, then merge or replace. Protected local
  paths are never taken from the file.

## Student media presentation

The student receiver writes each decoded BGRA frame into one bounded buffer
(`media-frame.bin`) and announces it; the WPF window paints it into a
`WriteableBitmap`, keeps the last frame while playback continues and clears it on
stop/failure. Real video frames still require the packaged decoder/FFmpeg runtime
and the owner's licensed RTC grant.
## Remaining external blockers

1. Real screen capture/publication: licensed provider profile plus the packaged
   FFmpeg/Media Foundation runtime (owner-supplied).
2. Elevated MSI/bundle install, upgrade and uninstall: this harness shell cannot
   complete UAC; the owner or Codex host must run the Setup.exe once.
3. A signed production update channel: the owner publishes the manifest and
   Authenticode-signed packages; no live endpoint is changed from here.