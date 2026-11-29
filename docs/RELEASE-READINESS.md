# Release and distribution readiness (AtomGit + QUIVELD)

Status: release-contract checklist for the frozen donors (PR26 packaging
`39c5b2d…`, PR30 server `79eae89…`). No signing key, upload, installer,
publication, merge, tag or release was performed or is authorized. This is not a
release approval.

## Distribution contract (fixed, public metadata only)

- **Single installer/manifest source:** AtomGit
  `https://atomgit.com/Phoenix3084/UUUClass`; tag `v{version}`; four immutable
  attachments:
  - `UUUCLASS-{version}-teacher-x64.exe`
  - `UUUCLASS-{version}-student-x64.exe`
  - `UUUCLASS-{version}-teacher-x64.manifest.json`
  - `UUUCLASS-{version}-student-x64.manifest.json`
- Anonymous download starts at
  `https://api.atomgit.com/api/v5/repos/Phoenix3084/UUUClass/releases/v{version}/attach_files/{filename}/download`;
  only the documented HTTPS redirect hosts `api.atomgit.com` and
  `file-cdn.gitcode.com` are accepted, with the bounded redirect policy in the
  frozen updater. No CNB or alternate source.
- **QUIVELD pointer:** `https://quiveld.com/assets/updates/uuuclass/version.txt`;
  plain UTF-8 `MAJOR.MINOR.PATCH`, one optional newline, `0.0.0` means no
  published version. It is the sole latest-version selector; never query AtomGit
  “latest release” for updates.
- Trust is the embedded Ed25519 release public key; manifest signature, role,
  arch, version, size and SHA-512 are checked before download. Installer URL must
  equal the stable role/version attachment. Do not weaken these checks.

## Release sequence (owner-authorized only)

1. Build both role installers from the frozen composed candidate with the
   approved public key and update configuration; no installer was built here.
2. Compute size/SHA-512; sign both role manifests with the protected private key
   outside the repository; keep the key offline.
3. Create tag `v{version}` and upload the four files to AtomGit; verify anonymous
   downloads, redirects, hashes and signatures for both roles.
4. Advance QUIVELD to the same version only after all four files verify; publish
   a higher version for fixes, never re-sign/replace an existing version.
5. Run the existing manual-only installer verification workflow on the final
   composed candidate (not this donor stand-alone) with separate owner
   authorization; verify role windows, version, data/profile preservation and
   diagnostics.

No real upload, account action, signing-key generation, paid service, manual CI
dispatch, merge, tag or release is part of this readiness work.

## Artifacts and rights

Frozen PR26 staging includes Electron/Chromium notices, application JS
dependencies, project sources, media source adapters, business relay helper and
the updater; it excludes native Volcengine SDK/FFmpeg binaries, `frpc`/`frps`,
test fixtures/keys, packaging tooling and production secrets. See
`RUNTIME-MANIFEST.md` (PR26 donor), `modules/server-media/docs/RIGHTS.md` and
`notices/`.

Unresolved before public distribution: vendor SDK redistribution and codec/patent
terms, project-wide license/EULA, FFmpeg LGPL source/relink obligations if ever
shipped, NSIS/Electron notices inside the final installer, Authenticode decision,
release key custody, actual host/DNS and account/allowance onboarding.

## Owner decisions still required

- Complete 15-slot provider pool (reported 3/15), AppKeys/issuer/credential refs,
  allowance conversion/expiry and rights.
- Authorized VPS/Linux SDK build/runtime and TLS/frp/security-group provisioning.
- Installer signing/Authenticode and actual AtomGit release/publication.
- One bounded installer update trial and the physical 3–5 computer acceptance on
  the frozen full product; no reduced product or trial configuration.
