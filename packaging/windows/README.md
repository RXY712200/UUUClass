# Windows packaging (D.2 candidate)

Teacher and student full-package installers for the current composed desktop
product, plus the signed startup/manual update path. This directory is
packaging-only: it never redefines the application source.

## Roles

| | Teacher | Student |
|---|---|---|
| appId | `com.uuuclass.teacher` | `com.uuuclass.student` |
| product / exe | `UUUCLASS-Teacher` | `UUUCLASS-Student` |
| role manifest | `role: teacher` | `role: student` |
| start mode | local teaching window | explicit remote student (`UUUCLASS_ROLE=student`) |
| default user data | `%APPDATA%\uuuclass-teacher` | `%APPDATA%\uuuclass-student` |

The packaged `entry.cjs` sets `UUUCLASS_ROLE` before loading the product main, so
the student build never falls back to the local teacher/demo authority.

## Staging contract

`stage-app.cjs` calls the shared `build-demo.cjs` `stageApplication()` and then
adds only packaging-owned files:

- `main.cjs` → `main.original.cjs`, plus `entry.cjs`, `update-gate.cjs`,
  `update-actions.cjs`, `update-handoff.cjs`, `update-config.json`, `version.txt`
- `notices/` (license material)
- a role-specific `package.json` (`main: entry.cjs`, `role`, version, production
  dependencies)

New shared modules are picked up automatically when D1 adds them to
`stageApplication()`; this directory must not keep a second hardcoded app list.
`staging-check.cjs` verifies the resulting closure.

## Build

```powershell
npm ci
npm ci --prefix packaging/windows/tooling
node node_modules/electron/install.js
node packaging/windows/tooling/node_modules/electron/install.js
./packaging/windows/build-installer.ps1 -Role teacher -Version 0.1.0
./packaging/windows/build-installer.ps1 -Role student -Version 0.1.0
```

`-StageOnly` stops after staging (used by the verification workflow before
`staging-check.cjs`). electron-builder runs with the pinned tooling electron and
`--publish never`; artifacts land in `dist/windows`.

Update trust is embedded at build time through environment variables
(`UUUCLASS_UPDATE_FEED`, `UUUCLASS_UPDATE_PUBLIC_KEY`, `UUUCLASS_UPDATE_HOSTS`);
runtime environment overrides exist only for disposable tests. See
`DEPLOYMENT.md` for operator values and `RUNTIME-MANIFEST.md` for the included
runtime.

## Installer behaviour

- Per-user NSIS, Simplified Chinese, optional install directory, desktop/Start
  menu shortcuts, run after finish, in-place upgrade, user data retained on
  uninstall. `signAndEditExecutable` is disabled; no code-signing claim.
- Both roles use the same package version and separate app identities/data.

## Update path

Startup runs one bounded, fail-open check through the QUIVELD plain-text pointer
and version-selected signed manifest (configurable CNB-primary/AtomGit-fallback
templates). Manual checks use the same packaged controller: D1 adds the menu item
with the small documented hook in D1-HOOKS.md; the controller is single-flight
across startup and manual entries and fails closed when classroom state is
unknown or active. The full package is verified against the pinned
Ed25519 manifest (role, arch, version, size, SHA-512), streamed to a temp file,
and handed to a per-attempt PowerShell helper: it waits for the committed go
signal and the original process exit, runs the NSIS installer without a shell,
observes the real exit code bounded at 300 s, verifies the installed version and
relaunches with the original `--user-data-dir` and role arguments in a clean
environment. Failures keep the app running before handoff and are logged with
attempt ids; after handoff they are logged and never start an unverified build.
No rollback engine. Committed/cancelled attempt directories are retained for
diagnostics; only never-started leftovers older than a day are pruned.

## Role/data isolation

The packaged entry fixes the role from the package, strips conflicting --role
arguments, pins UUUCLASS_ROLE, and sets a role-scoped user data directory before
the single-instance lock and update gate; an explicit --user-data-dir or
UUUCLASS_TEST_USER_DATA override is preserved for tests. The entry writes
packaged-role.json (role/version/data dir) and the app writes its role/version
diagnostics under the same directory, so verification can prove the actual role
on disk.

## Verification workflow

`.github/workflows/windows-packaging-verify.yml` is `workflow_dispatch` only and
has not been run for this candidate. It builds both roles, installs the current
version silently, launches the role window, seeds isolated data (teacher:
classroom/roster/attendance/submission; student: marker), serves a disposable
loopback signed feed with one failing mirror, applies the full-package update,
and requires a distinct relaunched role window, the target version, the role
marker and diagnostics, the seeded record/marker, spaced install/user-data paths,
the initial installer exit code, and bounded update/install logs. A second
manual-only job installs and launches both roles together to show same-machine
identity/data isolation. It must be run only after the final composed
donor is frozen and with separate owner authorization.

## Limits

- No installer was built or run for this candidate; native NSIS/relaunch/data
  preservation and Authenticode are unproven.
- Native media binaries are not staged (source adapters only); the media SDK
  redistribution decision remains with the owner.
- PR23 grant/maintenance modules appear through D1's staging contract once the
  final composed donor includes them.
