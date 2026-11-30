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

Current build (HEAD `289300c`):

| Package | Bytes | SHA-256 |
|---|---|---|
| teacher | 91,230,522 | `78373be3069f28459a1c11e41d58e22305636bd23bd86b632082307e4ea106bd` |
| student | 91,226,426 | `a4faa4796e8fcfa3f6ce6416b5ba710e13aa9e4b0c28a903ba076b8a2b66d742` |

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

## Not done yet (next continuation point)

1. Elevated interactive install, shortcut launch, upgrade and uninstall on a
   normal user account.
2. Offline prerequisite chain (WebView2/VC++ Burn bundle) and the in-app update
   window with AtomGit manifest verification.
3. ComboBox/CheckBox chrome polish and the remaining UI parity rows that are
   marked partial in `native/parity/parity-matrix.md`.
4. Media/RTC live path: blocked on a redistributable vendor runtime and owner
   credentials; the current media panel only shows the real state.

`native/parity/ui-inventory.md`, `native/parity/core-ops.md` and
`native/parity/parity-matrix.md` are the traceability records for the migration.
