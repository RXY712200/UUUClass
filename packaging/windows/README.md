# Windows packaging and startup update gate

Provisional, independent D.2 packaging donor from C2 `36b15c86f47c67a2c767e802c3403141f9eb4750`.
Not a final product or accepted C2.

## Build (authorized Windows build environment)

```powershell
# Node/npm and npm ci are required; no system-wide install
npm ci
powershell -ExecutionPolicy Bypass -File packaging\windows\build-installer.ps1 -Role teacher
powershell -ExecutionPolicy Bypass -File packaging\windows\build-installer.ps1 -Role student
```

`build-installer.ps1` stages `packaging/windows/app`, then runs pinned
electron-builder NSIS with `packaging/windows/electron-builder.yml`.
The current host has Node but no `node_modules`/electron-builder, so installer
execution succeeded after installing the existing lock closure and a local NSIS cache; no installation was executed.

## Installer behavior

- Per-user install, optional install directory, desktop/Start-menu shortcuts,
  launch after finish, Simplified Chinese NSIS, upgrade in place, user data
  retained on uninstall.
- Teacher and student role installers share one app version and identity but
  carry distinct `role` metadata.
- Paths with spaces/Chinese are supported by the default per-user installer.

## Startup update gate

`entry.cjs` runs `runStartupGate` before `main.original.cjs`. It:

- makes one bounded HTTPS metadata request per normal launch;
- verifies pinned Ed25519 manifest signature, exact role/arch/version,
  approved HTTPS origins, SHA-512 and size;
- equal version enters; local newer enters with warning; lower version downloads,
  verifies and calls the installer hook;
- offline/timeout/malformed/untrusted/newer-local failures show the Chinese
  dismissible notice and enter the intact app (Section 57);
- never downgrades, never runs an unverified artifact, never forces a
  mid-session restart;
- manual retry is the normal next launch; no production feed is configured.

Shipping `applyUpdate` intentionally throws until Authenticode publisher
verification and a real installer hook are provisioned. Tests use a disposable
Ed25519 test key and injected transport only.

## Static publication recipe

1. Publish immutable versioned artifacts first:
   `uuuclass-<version>-teacher-x64.exe`, `uuuclass-<version>-student-x64.exe`
   on the approved asset host (not Cloudflare Pages if >25 MiB per asset).
2. Generate one role-specific manifest per installer with version, role, arch,
   size, SHA-512, HTTPS URL and publish time.
3. Sign the canonical JSON manifest with the release Ed25519 key; publish the
   signature in metadata.
4. Publish/cache-bust `latest.json` only after both assets are immutable and
   reachable. A single version field is authoritative for both roles.
5. Rollback is a new higher authorized release, never a lower pointer.
6. Cloudflare Pages is suitable only for small metadata (25 MiB per asset
   limit); use an approved external artifact host for installers.
7. `UUUCLASS_UPDATE_FEED`, `UUUCLASS_UPDATE_PUBLIC_KEY` and
   `UUUCLASS_UPDATE_HOSTS` are build/runtime configuration; no production domain
   is invented here.

## Verification

`node --test packaging/windows/update-gate.test.cjs` passes 6 tests: numeric
semver, equal/local-newer entry, signed update/restart, offline/malformed,
tampered/wrong-role/wrong-origin/hash notice, and failed-install fail-open.
Actual NSIS build/install/update is blocked by missing electron-builder and
installed-app isolation; see `evidence/packaging-windows.txt`.
