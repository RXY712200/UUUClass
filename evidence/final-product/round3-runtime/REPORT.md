# Round 3 — independent Windows runtime and distribution closure (D3, §208)

| Item | Value |
|---|---|
| Branch | `round3/windows-runtime-closure` |
| Base (frozen donor) | PR35 `1d3e8c0a24f404260cf5bd9ba7e5d40863a54d68` (`round3/windows-distribution`) |
| Draft PR target | `round3/windows-distribution` (stacked, not merge) |
| Read-only references | D1 `4462692c3c4191dbf404f2acaabaa46d3e12e0b5`, D2 `4162c5b624065e5552d9a1481163cda2ae15b762` |
| Updater | untouched (frozen PR35 donor; no updater edits or repeated updater suites) |
| Report commit | this commit (branch head; `git log -1` / draft PR) |

Scope completed: Windows runtime/staging/distribution preparation that would
otherwise block final installers — native asset inventory and rights, installer
payload contract, integration-time donor staging, honest media-ready gating,
notices/source offer, reproducible build/preflight commands. No installer was
built or run.

## 1. Actual local native assets (inspected, nothing downloaded/purchased)

| Asset | Version / identity | Size / hash | Rights | Bundled |
|---|---|---|---|---|
| Owned FFmpeg | 9.0.2, source `946fcce07b6dcd0331c8cc609192aeff5e1924f8`, profile `lgpl-mf` | `ffmpeg.exe` 473,088 B, sha256 `ce512fa0…98496ab`; 7 codec DLLs + `libwinpthread-1.dll` | LGPL-2.1-or-later (`ffmpeg -L` actual), GPL/nonfree/version3 disabled, corresponding source + config log included | **Yes** (`local-media`) |
| Owned presenter/capturer | `surface.exe` from `modules/local-screen-media/src/native.cpp` (`9528d958…`), MinGW static, Windows system DLLs only | 2,916,672 B, sha256 `b55f1e07…0763066` | project-owned; GCC runtime texts retained | **Yes** |
| Volcengine receiver | `rtc-receiver.exe` 303,104 B, MSVC `/MT`, `/DELAYLOAD:VolcEngineRTC.dll`; SDK 3.60.107.2100 | imports `bcrypt`/`kernel32` + delayed vendor DLL | vendor redistribution **not approved** | **No** (gated) |
| Volcengine SDK DLLs | `VolcEngineRTC.dll` (49.9 MB), `RTCFFmpeg.dll`, 4 × `bytertc_*_extension.dll`, `bdaudioeffect-mt.dll`, `effect.dll`, `libEGL.dll`, `libGLESv2.dll`, `openh264-4.dll`, `pthreadVC2.dll` | — | vendor terms unverified | **No** |
| frp | v0.72.0 windows amd64 (`frpc.exe` 17,431,040 B, `frps.exe` 21,318,144 B) | archive sha256 `5197C1B6…EDF9AE` | Apache-2.0; notices already in `deployment/business-relay/THIRD_PARTY_NOTICES.md` | **No** (operator-supplied) |
| System dev FFmpeg | Gyan 9.0.2 GPLv3+ on `PATH` | — | GPLv3+, cannot be bundled | **Never** |

Reviewed payload used for verification: the existing local tree
`.local/media-runtime-candidate` — **23 files, 27,139,870 bytes**, all 21 files
that carry a hash match `runtime-manifest.json` (the manifest does not list
itself or `README.txt`). Provenance/evidence: `modules/local-screen-media/evidence/b47/*`,
`docs/SHIPPING_RUNTIME.md`, `docs/RTC_RECEIVER.md`, `docs/PACKAGING.md`.

## 2. What was prepared

- `packaging/windows/runtime-layout.json` — single declarative payload contract:
  installed root `media-runtime`, discovery paths, per-profile required files,
  role membership, vendor/private exclusion names, approval gate.
- `packaging/windows/runtime-preflight.cjs` — reusable validator used by the
  build and by hand: required files, pinned manifest profile/flags/encoders,
  per-file SHA-256 + size, notice/source closure, exclusion of vendor SDK binaries
  and private files, D2 manifest cross-check and the staged app's relative
  `require()` closure. `--final` refuses a build that cannot ship the payload.
- `packaging/windows/staging-contract.json` + `build-demo.stageIntegration()` —
  the agreed integration-time mechanism for donor files: present files are staged
  automatically, a present-but-unstaged file is a hard error, and
  `UUUCLASS_FINAL_BUILD=1` requires every entry. No donor implementation was
  copied onto this branch.
- `packaging/windows/stage-app.cjs` — stages the reviewed payload only from an
  explicit local `UUUCLASS_MEDIA_RUNTIME_SRC` tree after validation, always
  creates the payload directory (placeholder README otherwise), writes an honest
  `MEDIA-RUNTIME.txt` and a notices pointer, and refuses a final build without a
  payload.
- `packaging/windows/electron-builder.yml` — `extraResources` maps
  `packaging/windows/runtime/media-runtime` → `<install>/resources/media-runtime`,
  the path `modules/local-screen-media/src/runtime.mjs` already resolves.
- `packaging/windows/staging-check.cjs` — additionally verifies the transitive
  local require graph of the packaged entry, the donor contract, vendor/private
  exclusions and the staged payload.
- `packaging/windows/RUNTIME.md`, `runtime-notices/SOURCE-OFFER.md`,
  `runtime-notices/EXCLUDED-VENDOR.md`, rewritten `RUNTIME-MANIFEST.md`,
  README build/preflight section — rights matrix, installed layout, discovery
  contract, obligations, operator path for the vendor receiver, exact commands.

Rights conclusion: the owned LGPL FFmpeg build + owned presenter may be bundled
with the shipped corresponding source/notices (payload already contains them);
the SDK-linked receiver and vendor DLLs may not; frp stays external; the GPL
development FFmpeg must never be packaged.

## 3. Verification (raw logs in `raw/`)

| Check | Result |
|---|---|
| `node --check` on build-demo, stage-app, staging-check, runtime-preflight, entry, update-actions | 6/6 OK |
| `runtime-preflight --source <candidate>` | exit 0, `claim=local-encode-decode`, 23 files, 27,139,870 B, 0 problems, 0 warnings (`raw/candidate-preflight.json`) |
| Negative: payload missing `ffmpeg.exe` | exit 1, `missing runtime file` + `manifest file missing` (`raw/negative-missing-binary.json`) |
| Negative: unapproved `rtc-receiver.exe` in payload | exit 1, `excluded vendor/private file` (`raw/negative-vendor-receiver.json`) |
| `--final` without a staged payload | exit 1, requires payload and refuses the media claim (`raw/final-gate.json`) |
| Staging/integration mechanisms | 9/9 steps PASS: donor staged, final refuses missing donor, present-but-unstaged detected, missing app module detected, D2 adapter↔manifest pairing, D2 layout cross-check consistent, conflicting D2 root rejected, complete staged app accepted/incomplete rejected, canonical stageApplication retained (`raw/integration-mechanisms.json`) |
| Payload load compatibility, no service | `ffmpeg -version` exit 0 (9.0.2, gcc 16.2.0), `ffmpeg -L` exit 0 with LGPL text, encoders `h264_mf`/`h264_mf_software` (`raw/payload-load-check.txt`, `raw/runtime-closure-verification.txt`) |

Reproduce: `verify-runtime.cjs` (committed next to this report) takes the repo
root and runs the staging checks; the preflight CLI commands are in `RUNTIME.md`.

Not executed: full `stage-app`/`staging-check` (needs `npm ci` + Electron
download of the shared app closure), installer build, installed runtime launch,
real RTC/SDK/room use.

## 4. Unresolved external rights and inputs

1. **Volcengine RTC SDK / `rtc-receiver.exe` redistribution approval** — vendor
   terms plus owner decision; required before any RTC-capable installer exists.
   Until then RTC receive is never claimed.
2. **Project-wide licence/EULA and codec patent review** — owner decision.
3. **Authenticode/code-signing decision and production update trust key/channel.**
4. **Unified fixed head + install authorization** for the final build and the real
   installed-runtime verification.

## 5. Exact integration handoff

Staging (enforced by `staging-contract.json`; nothing copied here):

| File | Owner | Staged destination |
|---|---|---|
| `student-maintenance-ipc.cjs` | D1 | `student-maintenance-ipc.cjs` (`main.cjs` requires it) |
| `integration/media/runtime-assets.mjs` | D2 | `integration/media/runtime-assets.mjs` |
| `modules/server-media/runtime-assets.json` | D2 | `modules/server-media/runtime-assets.json` (read at import time) |

Consumer wiring packaging needs from the owners (no shared-file edits made here):

1. D1/D2 media host: set `UUUB_RUNTIME_MODE=shipping` for packaged runs before
   importing `modules/local-screen-media/src/runtime.mjs`; leave `UUUB_FFMPEG`
   and `UUUB_MEDIA_RUNTIME_ROOT` unset in packaged mode.
2. D2 adapter: `discoverWindowsRuntime({ root: path.join(process.resourcesPath, "media-runtime") })`
   — its default relative root is resolved against `process.cwd()`, not the
   install directory.
3. D2 receiver path: `runtime.mjs` builds `<root>/native/rtc-receiver.exe` without
   an existence check; absent vendor asset must surface as "media unavailable"
   in D2-owned source (concrete fix reported, not edited here).
4. D2 operator assets (SDK directory, frp binaries) stay outside the installer at
   operator-configured absolute paths; the preflight refuses vendor binaries in a
   payload without a recorded approval file.
