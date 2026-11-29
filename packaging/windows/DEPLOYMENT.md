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
UUUCLASS_UPDATE_VERSION_POINTER = https://quiveld.com/assets/updates/uuuclass/version.txt
UUUCLASS_UPDATE_MANIFEST_URLS = ["https://<cnb-namespace>/uuuclass/<version>/<role>/manifest.json","https://<atomgit-namespace>/uuuclass/<version>/<role>/manifest.json"]
UUUCLASS_UPDATE_PUBLIC_KEY  = <Ed25519 release public key PEM>
UUUCLASS_UPDATE_HOSTS       = quiveld.com,<cnb-asset-host>,<atomgit-asset-host>
UUUCLASS_VERSION            = <semver>            # build script -Version
```

Runtime environment overrides are accepted only in a gated loopback test build
(`UUUCLASS_TEST_UPDATE_HTTP=1` with a 127.0.0.1/localhost target and no embedded
production feed): `UUUCLASS_UPDATE_VERSION_POINTER`,
`UUUCLASS_UPDATE_MANIFEST_URLS`, `UUUCLASS_UPDATE_PUBLIC_KEY`,
`UUUCLASS_UPDATE_HOSTS`. A production build embeds its pointer/templates/key and
the environment cannot override them. Test flags are never shipped.

## QUIVELD pointer and signed CNB/AtomGit resolution

1. **QUIVELD TXT (agreed contract)**: one fixed, public, unauthenticated
   `GET https://quiveld.com/assets/updates/uuuclass/version.txt` returning
   `text/plain; charset=utf-8`, status 200, UTF-8 without BOM, ≤ 64 bytes, and
   exactly `MAJOR.MINOR.PATCH` (no leading zero, optional trailing LF/CRLF).
   `0.0.0` means "no version published": enter the app intact with a notice. A
   pointer at or below the installed version enters without downloading a
   manifest; newer-local (installed > pointer) is not downgraded. Malformed,
   oversized, redirected, wrong-content-type or unavailable pointers fail open.
   The pointer is only a version selector — never trust — and the request uses
   `Cache-Control: no-store, no-cache, must-revalidate, max-age=0` and
   `Pragma: no-cache`.
2. **Per-role signed manifest selection**: the pointer selects
   `<version>/<role>/manifest.json`; the configured ordered templates are tried
   in order (CNB primary, AtomGit fallback). Each candidate must come from an
   allowlisted host and is only accepted after Ed25519 verification, with
   `manifest.version` equal to the pointer, the correct role/arch, size and
   SHA-512. A CNB failure (unreachable, 4xx/5xx, bad signature) moves to AtomGit.
3. **Installer mirrors**: `manifest.mirrors` (for example the CNB asset host and
   the AtomGit asset host) are probed sequentially up to a bound; each URL must
   be allowlisted and the bytes must match size/SHA-512. All failures enter the
   intact app with a notice.
4. **No invented production hosts**: the templates and host allowlist above are
   placeholders supplied by the operator when the domestic platform handoff is
   available; this repository contains no real CNB/AtomGit namespace or key. The
   QUIVELD TXT host is the agreed public pointer; until it is actually deployed
   the gate fails open and the verification workflow uses a loopback fixture.
5. **Immutable trust**: the pinned Ed25519 key is embedded in the build;
   production never reads it from the environment. Test keys exist only in the
   disposable loopback job.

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

## Formal operator provisioning (owner-owned)

This is the planned production shape, not a provisioned environment. No host,
account, key or credential is included.

- **Provider and host**: owner-owned Volcengine account plus an owner-provisioned
  VPS (Ubuntu 24.04 x86-64) running the server-side components. Classroom media
  and relay services are operator infrastructure, never bundled credentials.
- **Independent classroom AppId pool and server key/allowance**: the owner
  provisions a Volcengine AppId pool independent from any other product, a
  server-side key held on the VPS, and the allowance/egress budget. The desktop
  client receives only the short-lived role-scoped grant the server issues; no
  AppId secret or provider token is embedded in the installer.
- **Classroom profile import and teacher-side selection**: the public classroom
  profile (relay endpoint, trust bundle, classroom identity) is imported by the
  teacher and selected per classroom. This is a separate artifact from the
  signed software update feed below; a profile update never changes installed
  binaries, and a software update never overwrites a selected classroom profile.
  D1 owns the profile schema and UI; packaging only preserves the role-scoped
  user data across upgrades. The selected teacher profile must persist across an
  in-place update: the updater relaunches with the same --user-data-dir and never
  overwrites profile files.
- **Experimental self-hosted relay mode**: if offered, it must be labelled
  "实验性功能：未经真实服务器测试，不保证实际可用性。" and never replaces the
  formal mode trust or update feed.
- **Native resources remain external**: Volcengine RTC SDK binaries, FFmpeg and
  frp are provisioned outside the installer until redistribution rights are
  cleared; the shipped build contains no native media SDK and no live-media
  readiness claim.

## Update feed vs classroom profile

| Artifact | Purpose | Trust |
|---|---|---|
| Signed latest.json + installer per role | public software update | Ed25519 pinned key, HTTPS host allowlist, size/SHA-512 |
| Classroom profile (D1) | relay endpoint, teacher trust bundle, classroom identity | teacher-provided, verified at join; imported/selected, never auto-replaced by an update |

## Remaining owner inputs

- Approved AppIds/account allocation, update host and mirror DNS, Ed25519 key
  provisioning, installer Authenticode decision, and vendor redistribution
  approval for native media (see `RUNTIME-MANIFEST.md`). None of these are
  invented in this repository.
