# Windows media runtime: assets, rights, payload and staging

Owner assignment: roadmap §208 (D3 independent Windows runtime/distribution
closure). This document records the actual local assets, the rights decision per
asset, the installed payload contract and the integration handoff. It is
preparation and evidence, not a release approval.

## 1. Actual assets found locally

Everything below was inspected on this machine; nothing was downloaded, bought or
activated for this task.

| Asset | Exact version / identity | Files | Rights status | Bundled by packaging |
|---|---|---|---|---|
| Owned FFmpeg build | FFmpeg 9.0.2, source commit `946fcce07b6dcd0331c8cc609192aeff5e1924f8`, profile `lgpl-mf` | `ffmpeg/bin/ffmpeg.exe` + 7 codec/mux DLLs + `libwinpthread-1.dll` | LGPL-2.1-or-later (`ffmpeg -L` actual), no GPL/nonfree/version3, corresponding source included | Yes (payload profile `local-media`) |
| Owned native presenter/capturer | `surface.exe`, built from `modules/local-screen-media/src/native.cpp` (sha256 `9528d958…b4de8`), MinGW static (`-static -static-libgcc -static-libstdc++`), only Windows system DLLs | `native/surface.exe` (2,916,672 B) | Project-owned; GCC runtime texts included for the static compiler support | Yes |
| Volcengine RTC receiver | `rtc-receiver.exe` 303,104 B, MSVC `/MT`, `/DELAYLOAD:VolcEngineRTC.dll`; SDK 3.60.107.2100 | vendor DLLs: `VolcEngineRTC.dll` (49.9 MB), `RTCFFmpeg.dll`, `bytertc_*_extension.dll` (4), `bdaudioeffect-mt.dll`, `effect.dll`, `libEGL.dll`, `libGLESv2.dll`, `openh264-4.dll`, `pthreadVC2.dll` | Vendor redistribution **not approved**; vendor terms not verified for embedding | **No** — vendor-gated |
| frp relay | frp v0.72.0 windows amd64 (`frpc.exe` 17,431,040 B, `frps.exe` 21,318,144 B), Apache-2.0 | operator tool directory | Apache-2.0; notices in `deployment/business-relay/THIRD_PARTY_NOTICES.md` | **No** — operator-supplied |
| System development FFmpeg | Gyan 9.0.2 full build, GPLv3+ (WinGet) | on `PATH` only | GPLv3+ — cannot be bundled in this product | **Never** |

Evidence for the owned build: `modules/local-screen-media/evidence/b47/`
(`runtime-manifest.json` with per-file sha256/size, `runtime-license.log`,
`runtime-encoders.log`, `runtime-imports.jsonl`, `runtime-build.log`,
`receiver-dependencies.log`, `sdk-provenance.json`) and
`modules/local-screen-media/docs/SHIPPING_RUNTIME.md`, `RTC_RECEIVER.md`,
`PACKAGING.md`.

The reviewed payload is the local tree
`.local/media-runtime-candidate` (and its 20,515,424-byte archive) produced by
`modules/local-screen-media/scripts/package-runtime.ps1`. It contains 22 files:
9 FFmpeg binaries, `surface.exe`, `runtime-manifest.json`, 5 notices and 5 source
/recipe files. Nothing in that tree is a vendor binary.

## 2. Rights determination

- **FFmpeg (LGPL-2.1-or-later):** bundling is lawful with the standard LGPL
  obligations, which this payload already satisfies by shipping the unmodified
  corresponding source archive, the configure log, the build recipe and the
  licence texts next to the binaries. The build disables GPL, nonfree and
  version3. See `runtime-notices/SOURCE-OFFER.md`.
- **`surface.exe`:** project-owned source is included in the payload
  (`source/native.cpp`, `source/build.ps1`); only Windows system libraries are
  imported. GCC runtime texts are retained because the MinGW runtime is linked
  statically.
- **`rtc-receiver.exe` and the Volcengine DLLs:** redistribution rights are not
  established. Packaging refuses them by default and only accepts them when a
  human-recorded `packaging/windows/vendor-approval.json` exists **and** the
  build explicitly passes `UUUCLASS_ALLOW_VENDOR_RECEIVER=1`. See
  `runtime-notices/EXCLUDED-VENDOR.md`.
- **frp:** Apache-2.0, but it stays an operator-supplied external tool; no frp
  binary is packaged.
- **Not decided here:** project-wide licence/EULA, codec patent questions and
  Authenticode signing. These remain owner decisions and no legal clearance is
  asserted by disabling GPL.

## 3. Installed payload contract

```
<install dir>/resources/media-runtime/
  ffmpeg/bin/*.exe,*.dll          owned LGPL build
  native/surface.exe              owned presenter/capturer
  notices/*                       FFmpeg LGPL, FFmpeg LICENSE, GCC runtime, libwinpthread
  source/*                        corresponding source archive, configure log, recipes, native.cpp
  runtime-manifest.json           profile/version/source revision/per-file sha256+size
  (native/rtc-receiver.exe)        only with recorded vendor approval; never in a public installer
```

- `resources/media-runtime` is produced by electron-builder `extraResources`
  from `packaging/windows/runtime/media-runtime` (always created by
  `stage-app.cjs`, with a placeholder README when no runtime is bundled, so the
  directory layout is stable).
- The product adapter `modules/local-screen-media/src/runtime.mjs` resolves this
  path itself when `UUUB_RUNTIME_MODE=shipping`: it validates
  `runtime-manifest.json` (`profile=lgpl-mf`, `gpl=false`, `nonfree=false`,
  `h264_mf_software`) and requires `ffmpeg/bin/ffmpeg.exe` and
  `native/surface.exe`. `UUUB_MEDIA_RUNTIME_ROOT` remains a staging-test
  override only. An external `UUUB_FFMPEG` override is refused in shipping
  profile, so a packaged install can never silently use the GPL development
  binary.
- No secret, token, AppKey, classroom profile or SDK path is passed on the
  command line in ordinary use for this payload.

## 4. Role staging

Both roles get the same `local-media` payload; the difference is which media
routes each role actually uses and what is still missing for them (see §6):

| Role | Payload | Encode/capture | Decode/present | RTC receive |
|---|---|---|---|---|
| teacher | `local-media` | yes (`ffmpeg` + `surface`) | yes | vendor-gated (absent) |
| student | `local-media` | n/a | yes (`ffmpeg` + `surface`) | vendor-gated (absent) |

`runtime-layout.json` is the single declarative contract (`roles`, `profiles`,
`required`, `excluded`, discovery paths); `runtime-preflight.cjs` enforces it.

## 5. Build and preflight commands (reproducible, both roles)

```powershell
npm ci
npm ci --prefix packaging/windows/tooling
node node_modules/electron/install.js
node packaging/windows/tooling/node_modules/electron/install.js

# reviewed local runtime tree (for example the b47 candidate directory)
$env:UUUCLASS_MEDIA_RUNTIME_SRC = 'C:\path\to\media-runtime-candidate'
node packaging/windows/runtime-preflight.cjs --source $env:UUUCLASS_MEDIA_RUNTIME_SRC --json

./packaging/windows/build-installer.ps1 -Role teacher -Version <version>
./packaging/windows/build-installer.ps1 -Role student -Version <version>

# final gate: refuses a build that cannot honestly ship the media payload or
# that is missing a required donor file
$env:UUUCLASS_FINAL_BUILD = '1'
node packaging/windows/runtime-preflight.cjs --final --json
```

Preflight exit code `0` means the staged payload and app closure are consistent;
`1` lists every concrete problem. Without `--final`/`UUUCLASS_FINAL_BUILD=1`, a
missing runtime is reported as `media.claim=none` and is allowed (teaching-only
development build). `stage-app.cjs` validates the runtime source with the same
code before copying it, and `staging-check.cjs` re-validates the staged result.

Honest media claim: the only claim this packaging can make is
`local-encode-decode` (owned codecs + presenter). RTC receive is never claimed
without the vendor approval file. A build without the payload must not be
advertised as media-ready; `--final` enforces that.

## 6. Integration handoff (D1 / D2)

`packaging/windows/staging-contract.json` is the agreed integration-time
mechanism: it lists donor files that must join the canonical staging closure once
their owner head is composed. `build-demo.stageApplication()` copies any entry
that exists, fails when a present file was not staged, and
`UUUCLASS_FINAL_BUILD=1` additionally requires every entry. No donor
implementation is copied into this branch.

| File | Owner | Staged destination | Consumer |
|---|---|---|---|
| `student-maintenance-ipc.cjs` | D1 | `student-maintenance-ipc.cjs` | `main.cjs` at D1 head `4462692` requires it |
| `integration/media/runtime-assets.mjs` | D2 | `integration/media/runtime-assets.mjs` | D2 runtime asset discovery adapter |
| `modules/server-media/runtime-assets.json` | D2 | `modules/server-media/runtime-assets.json` | read by `runtime-assets.mjs` at import time |

Exact consumer wiring packaging needs from the owners (no shared-file edits made
here):

1. **D1/D2 media host:** set `UUUB_RUNTIME_MODE=shipping` for packaged runs before
   importing `modules/local-screen-media/src/runtime.mjs`, and do not set
   `UUUB_FFMPEG`/`UUUB_MEDIA_RUNTIME_ROOT` in packaged mode.
2. **D2 adapter:** call
   `discoverWindowsRuntime({ root: path.join(process.resourcesPath, 'media-runtime') })`.
   The manifest's `windows.root` is `media-runtime`; the adapter's default
   relative root is resolved against `process.cwd()`, which is not the install
   directory in a packaged app.
3. **D2 receiver path:** `runtime.mjs` returns
   `<root>/native/rtc-receiver.exe` without checking existence. When the vendor
   asset is absent, RTC receive start must fail visibly ("media unavailable") and
   must not affect teaching. Packaging keeps the file absent; the check belongs
   in D2-owned source (reported, not edited here).
4. **D2 operator assets:** the SDK directory and frp binaries stay outside the
   installer at operator-configured absolute paths; nothing is bundled.

## 7. What this branch does not do

- No installer was built or run; no real RTC/token/service use.
- No production version/channel/signing change, no publication, no merge.
- No D1/D2 source edits and no access to owner private files.
- Final installers and the actual installed-runtime verification wait for the
  coordinator's unified fixed head and owner authorization.
