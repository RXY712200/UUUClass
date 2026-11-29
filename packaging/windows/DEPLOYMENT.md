# D.2 deployment configuration (operator-owned values)

This is a template contract, not a provisioned deployment. No real host, key,
account, credential or published artifact is included. Values in `<...>` must be
supplied by the host owner in the deployment environment.

## Roles, identities and data

| Item | Teacher | Student |
|---|---|---|
| AppId | `com.uuuclass.teacher` | `com.uuuclass.student` |
| Product / exe | `UUUCLASS-Teacher` | `UUUCLASS-Student` |
| Default install | `%LOCALAPPDATA%\Programs\UUUCLASS-Teacher` (per-user, changeable) | `%LOCALAPPDATA%\Programs\UUUCLASS-Student` |
| Default user data | `%APPDATA%\uuuclass-teacher` | `%APPDATA%\uuuclass-student` |
| Role start | local teaching | explicit remote student (`UUUCLASS_ROLE=student`); joins with the teacher-provided bundle |

Install and data directories are distinct per role and preserved across
in-place upgrades.

## Build-time update configuration

Set these before building each role; they are embedded in `update-config.json`:

```text
UUUCLASS_UPDATE_FEED        = https://<update-host>/<channel>/latest.json
UUUCLASS_UPDATE_PUBLIC_KEY  = <Ed25519 release public key PEM>
UUUCLASS_UPDATE_HOSTS       = <update-host>,<mirror-host>
UUUCLASS_VERSION            = <semver>            # build script -Version
```

Runtime environment overrides are supported for disposable tests only
(`UUUCLASS_UPDATE_FEED`, `UUUCLASS_UPDATE_PUBLIC_KEY`, `UUUCLASS_UPDATE_HOSTS`,
`UUUCLASS_TEST_UPDATE_HTTP=1` for a loopback-only feed). Production builds must
embed real values and must not ship test flags.

## Feed and manifest layout

```text
https://<update-host>/<channel>/latest.json
https://<update-host>/<channel>/uuuclass-<version>-<role>-x64.exe   (immutable)
https://<mirror-host>/<channel>/...                                (mirror)
```

`latest.json` (`make-test-manifest.cjs` shows the exact schema):

```json
{
  "version": "<version>",
  "publishedAt": "<ISO-8601>",
  "manifest": {
    "version": "<version>", "role": "teacher|student", "arch": "x64",
    "url": "https://<host>/<path>/<asset>.exe",
    "size": 123456789,
    "sha512": "<base64 SHA-512 of the installer>",
    "mirrors": ["https://<mirror>/<path>/<asset>.exe", "https://<host>/<path>/<asset>.exe"]
  },
  "signature": "<base64 Ed25519 signature over canonical manifest JSON>"
}
```

One manifest per role; a teacher build rejects a student manifest and vice
versa. Release artifacts are published and immutable first, the signed metadata
last. Mirrors are probed sequentially and bounded; failures fall back to the next
mirror and finally enter the intact app with a dismissible notice (fail-open).

## Signing and key custody

- Ed25519 release key generated and held offline by the host owner; the public
  key is embedded at build time (`UUUCLASS_UPDATE_PUBLIC_KEY`).
- The canonical manifest JSON (exact `JSON.stringify(manifest)`) is signed; the
  app verifies before downloading and never accepts an unsigned manifest.
- Rotation: publish a new build embedding the new public key, then switch the
  feed; never re-sign an existing version. Compromise: publish a higher version
  from a trusted machine; do not lower the feed pointer.

## Publication steps (operator)

1. Build both role installers for the version with the embedded config.
2. Hash each installer (size + SHA-512) and upload to the immutable asset host.
3. Optionally mirror the same bytes to the domestic mirror.
4. Sign each role manifest with the offline key; write `latest.json` per role.
5. Verify `latest.json` fetch, signature and hash from a clean machine.
6. Publish the metadata; keep the previous version's assets available.

Do not commit credentials, private keys or real hostnames to the repository.
GitHub release assets and the approved domestic mirror are the expected
distribution channels; Cloudflare Pages is suitable only for small metadata,
not the installers.

## Uninstall / upgrade behaviour

- Silent NSIS: `installer.exe /S --updated /D=<current install dir>`; `/D` is the
  last, unquoted parameter per NSIS. The updater's helper waits for the app to
  exit, runs the installer, checks the exit code and installed version, and only
  then relaunches the same role with the original user-data directory.
- Uninstall keeps user data (`deleteAppDataOnUninstall: false`). A failed install
  logs bounded diagnostics; there is no rollback engine, so an operator should
  reinstall the last known-good package if a post-handoff failure is observed.

## Remaining owner inputs

- Approved AppIds/account allocation, update host and mirror DNS, Ed25519 key
  provisioning, installer Authenticode decision, and vendor redistribution
  approval for native media (see `RUNTIME-MANIFEST.md`). None of these are
  invented in this repository.
