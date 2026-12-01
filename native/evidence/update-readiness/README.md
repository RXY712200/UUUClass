# Two-version / two-role AtomGit–Quiveld update readiness (private verification)

## Built artifacts (private trial, not published)

| Role | Baseline 0.2.0 (SHA-256 / bytes) | Target 1.0.0 (SHA-256 / bytes) |
|---|---|---|
| Teacher | `7115af3f9b89298f88d8ebc0ce1be696e6c9bedc8e5160d2e266c8fe7f6db421` / 159,928,451 | `35f374ab6f6417cd4c0df6bf9a3741e085764b33dccca22c6e553d263431f4ca` / 159,926,696 |
| Student | `5a0cea926157b2a0ffcc77cf30e09a0250ebd445bf45217ff792cd590e90789c` / 159,986,729 | `1b549b4263f49a006ea80dcb5855768cf772a02e660d9a31c4ca84ea36561c84` / 159,974,803 |

Baseline packages are archived on the Desktop under `UUUClass-Installer-Test\private-trial-baseline-0.2.0`;
the 1.0.0 packages are in `UUUClass-Installer-Test\private-trial` with `SHA256SUMS.txt`.

## Signed metadata

`teacher-1.0.0.json` and `student-1.0.0.json` follow the existing signed-manifest schema
(`version`, `publishedAt`, `manifest{version,role,arch,url,size,sha512}`, Ed25519 `signature` over the
canonical manifest JSON). They were generated with `packaging/windows/make-test-manifest.cjs` and a
**disposable test key**; `update-public.pem` is that test public key. It is not the owner release key.

The URLs in the manifests use the §138 AtomGit release path pattern and an `OWNER` placeholder:
`https://atomgit.com/OWNER/UUUClass/releases/download/1.0.0/{teacher,student}-setup-1.0.0.exe`.
Replace `OWNER` and upload the two 1.0.0 assets there before any real verification.

## Channel configuration (release builds only)

`native/core/update-defaults.json` currently ships empty and honest ("no public channel"). For the real
channel the owner fills:

- `feedUrl`: signed manifest URL for the role (or one manifest per role, depending on the site layout)
- `versionPointerUrl`: the Quiveld `version.txt` URL (fixed pointer)
- `publicKeyPem`: the owner release public key (never the test key above)
- `allowedHosts`: `["atomgit.com"]` plus the Quiveld host
- `atomgitApiBase`: the AtomGit API base if the client uses it for redirects

No pointer or public feed is changed by this preparation.

## Verification steps (to run once the owner authorizes the channel and signing key)

1. On a clean Windows host install the 0.2.0 teacher package (elevated); start it, create a classroom and
   leave a local document so user-data preservation is observable. Repeat with the student package.
2. Upload both 1.0.0 Setup files to the AtomGit release, publish the matching signed manifests, and set the
   Quiveld `version.txt` to `1.0.0` in a **private** verification channel (or use a controlled feed URL).
3. Start the installed 0.2.0 app: the startup update gate must detect 1.0.0, download over HTTPS, verify
   the signature and SHA-512, hand the verified Setup to the update helper, and relaunch the 1.0.0 app.
4. Confirm the installed version is 1.0.0 and the role is correct, the window title/shortcut role is
   unchanged, and the teacher/student user files and settings survived.
5. Repeat for the student role; then test a failed download/cancel and confirm the old version still starts
   (fail-open) and the update state records the outcome.
6. Only then change the public Quiveld pointer under explicit owner authorization.

## Status and gates

- Packages and signed metadata: ready (test key). The update check, download, signature/SHA-512
  verification and installer handoff are covered by `native/core/tests/update-check.mjs` and the existing
  update tests.
- Not executed end-to-end: the real AtomGit upload, the owner release key signing, the Quiveld pointer
  change and the elevated install/upgrade need owner authorization/credentials and interactive UAC.
  These are external gates, not code gaps.
