# D3 Private Preview 0.9.0 — unified classroom source + standard NSIS installers

Draft PR: #42 `integration/d3-first-release-candidate` (base `integration/complete-product-candidate`).
Source: merge `4693f36` of D2 `668b8f5eb5b7390f55b646373a78c63f99674c57` (latest classroom
functionality: countdowns, image retrieval fix, copy/paste join) with D3
`6d92d2aee30a56b7c56899f9c09b24fa967f14e4` (standard electron-builder NSIS default, updater fixes).

## Installers (real standard NSIS, electron-builder 26 + Electron 45.5.0)

| Role | File | Bytes | SHA-256 | SHA-512 |
|---|---|---|---|---|
| teacher | `UUUClass-d3rc/dist/windows/UUUCLASS-0.9.0-teacher-x64.exe` | 127118607 | `e8dac41fa2cceb066c6789c5bd6b17e14295211a449eec1f8a450fe49c169aed` | `31221b1f6669c9b8cd964e2fff1f58b0db18fe0010387f0f67c12db54ec68e5df7466db07f51b34fcaebb8f5d60a1a9331616abc4b7e12dc1e1c6f98d8e5df63` |
| student | `UUUClass-d3rc/dist/windows/UUUCLASS-0.9.0-student-x64.exe` | 127118908 | `8da7d1ed01d303ce95e865385de190d67c43ef7c005e542f7e913e26736ab730` | `d9ab65f8f762a41befd5e0ea34606802b073b8fc55b545296fca11587e72e75473f3e64dabf8ffc933e6b86160f53fe0e8b850beda16dc2bf6feea303f576e97` |

Install: run the role installer on Windows x64, accept the per-user install, launch from the
Start-menu/desktop shortcut. Both are self-contained (Electron runtime + app.asar + LGPL media
payload); no separate Electron/Node installation.

## Build status / runtime status

- Build: PASS (both roles, standard electron-builder `--win nsis --x64`, no wrapper used for these
  artifacts).
- Secure startup on *this* host: NOT VERIFIED — official sandboxed Electron aborts pre-JS
  (`0x80000003`) on this machine; that host limitation is unchanged and no sandbox weakening is
  included. Runtime verification must be done on a normal Windows 11 machine.
- Feature completeness: NOT feature-complete (Preview only). Not Stable, not a public release.

## Live update channel — read-only verification (2026-11-30)

`GET https://quiveld.com/assets/updates/uuuclass/version.txt` → **HTTP 404**, `content-type:
text/html; charset=utf-8`, HTML 404 page. The client's strict pointer check (200 + text/plain +
semver) therefore cannot pass, so automatic updates cannot currently trigger against the live
pointer. This is an owner-side deployment item; nothing was modified.

`GET https://api.atomgit.com/api/v5/repos/Phoenix3084/UUUClass/releases` → **200 application/json**,
one prerelease `channel-test-001` with anonymous attachments
`uuuclass-channel-probe.json` (51 B, sha256 `7396e33f…ac4a`) and `uuuclass-channel-probe.txt`
(38 B, sha256 `5207081b…543c`), downloaded anonymously (200, hashes match the API digests).
There are **no per-role `.manifest.json` or `.exe` attachments** in the public release, so the
signed full-package update contract is not deployed on the public channel.

## Feature matrix (source / UI / observed)

| Requirement | Source | UI | Observed |
|---|---|---|---|
| Teacher/student roles, join (file + paste), roster/unknown/replacement, 120 capacity | implemented | yes | join/paste/file join observed (same-host, 2 students) |
| Excel roster import (A/B, leading zeros, duplicates) | implemented | yes | not re-run this turn |
| Attendance, manual/automatic check, configurable countdown | implemented | yes | countdown + confirm observed |
| Screen broadcast + RTC playback | implemented (local-screen-media/formal runtime) | yes | EXTERNAL BLOCKED (RTC runtime/credentials/VPS); not observed |
| Image send (local/clipboard), student auto-download/view/retry | implemented | yes | send → download → in-app view observed; clipboard image path not observed |
| HTML/CSS edit, preview, save/Save As, submit/review/thumbnail/stats/ZIP/history | implemented | yes | edit/submit/review thumbnail observed; save/SaveAs/ZIP not re-run |
| Fullscreen/topmost + per-student follow/enable/exempt | implemented + unit tests | yes | real desktop not verified |
| Teacher maintenance (record revision/audit/simulated attendance) | implemented | yes | not re-run |
| Student super-admin/maintenance | partial: local maintenance auth/revoke/log export only | partial | not verified; narrower than owner's full super-admin intent |
| Server profile switching / VPS transport | implemented source | yes | real VPS not verified |
| Auto update (Quiveld→signed AtomGit→in-place→relaunch) | implemented + unit tests | yes | BLOCKED live (pointer 404, no signed public artifacts); no real update run |
