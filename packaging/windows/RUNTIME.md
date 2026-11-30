# Windows media runtime: assets, rights, payload, modes and staging

Owner assignments: roadmap 搂208 (independent runtime/staging closure) and 搂211
(lawful Windows RTC runtime and final packaging gate). This document records the
actual local assets, the rights decision per asset, the installed payload
contract, the build modes/claims and the integration handoff. It is preparation
and evidence, not a release approval.

## 1. Actual assets found locally

Inspected on this machine; nothing was downloaded, bought or activated.

| Asset | Exact version / identity | Rights status | Public installer |
|---|---|---|---|
| Owned FFmpeg build | 9.0.2, source `946fcce07b6dcd0331c8cc609192aeff5e1924f8`, profile `lgpl-mf` | LGPL-2.1-or-later (`ffmpeg -L` actual), no GPL/nonfree, corresponding source included | Yes (`local-media`) |
| Owned presenter/capturer | `surface.exe` from `modules/local-screen-media/src/native.cpp`, MinGW static, Windows system DLLs only | Project-owned; GCC runtime texts retained | Yes |
| Volcengine RTC receiver | `rtc-receiver.exe` 303,104 B, MSVC x64 `/MT`, `/DELAYLOAD:VolcEngineRTC.dll` | SDK-linked; redistribution not granted (see `runtime-notices/RIGHTS-RTC.md`) | No 鈥?recorded path only |
| Volcengine SDK runtime | SDK 3.60.107.2100, 12 DLLs from `VolcEngineRTC\bin\x64` incl. `VolcEngineRTC.dll` 49,897,800 B | Same; archive ships **no** LICENSE/NOTICE text | No 鈥?recorded path only |
| frp relay | v0.72.0 windows amd64 (`frpc.exe` 17,431,040 B, `frps.exe` 21,318,144 B) | Apache-2.0; notices in `deployment/business-relay/THIRD_PARTY_NOTICES.md` | No 鈥?operator-supplied |
| System dev FFmpeg | Gyan 9.0.2 GPLv3+ on `PATH` | GPLv3+, never bundlable here | Never |

Reviewed LGPL payload: 23 files / 27,139,870 bytes, hashes match
`runtime-manifest.json`. Evidence: `modules/local-screen-media/evidence/b47/*`,
`modules/local-screen-media/docs/SHIPPING_RUNTIME.md`, `RTC_RECEIVER.md`,
`PACKAGING.md`, `modules/server-media/docs/RIGHTS.md`.

## 2. Rights determination

- **FFmpeg LGPL**: bundlable with the shipped corresponding source, configure log,
  build recipe and licence texts (`runtime-notices/SOURCE-OFFER.md`).
- **`surface.exe`**: project-owned; source shipped in the payload.
- **Volcengine RTC runtime**: the public service terms grant a non-exclusive,
  **non-sublicensable**, scope- and quantity-limited install/use licence and the
  SDK archive contains no redistribution text. Public bundling is therefore not
  permitted without written approval; a **private operator deployment** under the
  operator's own agreement is the supported path. Full analysis, quoted clauses
  and the prepared (unsent) vendor inquiry: `runtime-notices/RIGHTS-RTC.md`.
- **frp**: Apache-2.0, operator-supplied external tool; never staged.
- **Not decided here**: project licence/EULA, H.264 patent questions, code signing.

## 3. Installed payload contract

```
<install dir>/resources/media-runtime/
  ffmpeg/bin/*.exe,*.dll          owned LGPL build
  native/surface.exe              owned presenter/capturer
  notices/*, source/*             LGPL notices + corresponding source
  runtime-manifest.json           profile/version/source revision/per-file sha256+size
  native/rtc-receiver.exe         only in a recorded operator/approved build
  sdk/*.dll                       only in a recorded operator/approved build
  runtime-rtc-manifest.json       RTC pack provenance + per-file hashes
  RTC-RUNTIME-NOTICE.txt          private-deployment marker inside the pack
```

- `resources/media-runtime` is produced by electron-builder `extraResources` from
  `packaging/windows/runtime/media-runtime` (always created by `stage-app.cjs`;
  a placeholder README when no runtime is bundled).
- `modules/local-screen-media/src/runtime.mjs` resolves this path when
  `UUUB_RUNTIME_MODE=shipping` and validates `runtime-manifest.json`
  (`lgpl-mf`, `gpl=false`, `nonfree=false`, `h264_mf_software`).
  `UUUB_MEDIA_RUNTIME_ROOT` stays a staging-test override; `UUUB_FFMPEG` is
  refused in shipping profile.
- The operator-supplied SDK directory is a **runtime input**, not payload:
  `live-receiver.GrantedReceiver` requires `sdkDirectory` and passes it to the
  native helper (`--sdk-dir`), which loads the vendor DLLs from that explicit
  absolute directory. `UUUB_RTC_SDK_DIR` is the documented environment input for
  the packaged host.

## 4. Build modes and claims

`UUUCLASS_BUILD_MODE` (default `candidate`) plus `UUUCLASS_FINAL_BUILD=1` drive
both `stage-app.cjs` and `runtime-preflight.cjs`:

| Mode | Payload | Required record | Claim |
|---|---|---|---|
| `candidate` | LGPL only (vendor assets rejected) | 鈥?| `local-encode-decode` |
| `public` | LGPL + RTC runtime | `public-approved` | `complete-rtc` |
| `operator` | LGPL + RTC runtime | `operator-private` (operator + agreement reference) | `complete-rtc-operator` |

`--final` in `public` mode **fails** without the complete RTC runtime and a
public approval; a `candidate` build can never be marked final. The payload is
validated offline: x64 PE of every binary, receiver imports satisfied by `sdk/`,
per-file SHA-256/size against the pack manifest, mode/record consistency, and
vendor/private exclusion in every other build.

## 5. Build and preflight commands

```powershell
npm ci
npm ci --prefix packaging/windows/tooling
node node_modules/electron/install.js
node packaging/windows/tooling/node_modules/electron/install.js

# candidate build (teaching-only, no RTC)
$env:UUUCLASS_MEDIA_RUNTIME_SRC = '<reviewed LGPL payload dir>'
node packaging/windows/runtime-preflight.cjs --source $env:UUUCLASS_MEDIA_RUNTIME_SRC --json
./packaging/windows/build-installer.ps1 -Role teacher -Version <version>

# private operator build (see runtime-notices/EXCLUDED-VENDOR.md path B)
node packaging/windows/runtime-pack.cjs --base <reviewed LGPL payload> --sdk-dir <sdk bin x64> --receiver <built helper> `
  --sdk-version 3.60.107.2100 --operator "<school>" --agreement "<ref>" --out <private dir>
$env:UUUCLASS_BUILD_MODE = 'operator'
$env:UUUCLASS_MEDIA_RUNTIME_SRC = '<private dir>'
node packaging/windows/runtime-preflight.cjs --mode operator --final --json
./packaging/windows/build-installer.ps1 -Role student -Version <private version>
```

Preflight exit `0` means the payload and app closure are consistent; `1` lists
every concrete problem. Reproduce the packaging verification with
`evidence/final-product/round3-runtime-gate/verify-runtime-gate.cjs`.

## 6. Role staging

Both roles take the LGPL payload; the RTC runtime is role-independent and only
present in a recorded build. Roles declare the same runtime inputs:

| Role | Payload | Encode/capture | Decode/present | RTC receive |
|---|---|---|---|---|
| teacher | `local-media` (+`rtc-runtime` when recorded) | yes | yes | via operator SDK path |
| student | `local-media` (+`rtc-runtime` when recorded) | n/a | yes | via operator SDK path |

## 7. Integration handoff (D1 / D2)

`packaging/windows/staging-contract.json` is the agreed integration-time
mechanism: donor files that exist in the tree are staged automatically, a
present-but-unstaged file is a hard error, and `UUUCLASS_FINAL_BUILD=1` requires
every entry.

| File | Owner | Staged destination | Consumer |
|---|---|---|---|
| `student-maintenance-ipc.cjs` | D1 | `student-maintenance-ipc.cjs` | `main.cjs` at D1 head `4462692` |
| `integration/media/runtime-assets.mjs` | D2 | `integration/media/runtime-assets.mjs` | D2 runtime asset discovery adapter |
| `modules/server-media/runtime-assets.json` | D2 | `modules/server-media/runtime-assets.json` | read by `runtime-assets.mjs` at import |

Wiring packaging needs from the owners (no shared-file edits made here):

1. **D1/D2 media host:** set `UUUB_RUNTIME_MODE=shipping` for packaged runs before
   importing `modules/local-screen-media/src/runtime.mjs`; leave `UUUB_FFMPEG` and
   `UUUB_MEDIA_RUNTIME_ROOT` unset in packaged mode.
2. **D2 adapter:** `discoverWindowsRuntime({ root: path.join(process.resourcesPath, "media-runtime") })`
   鈥?the adapter's default relative root resolves against `process.cwd()`.
3. **D2 receiver path (needed native change):** `runtime.mjs` returns
   `<root>/native/rtc-receiver.exe` without an existence check. It must report
   `media: unavailable` with a clear reason when the receiver or SDK directory is
   absent, instead of handing a non-existent helper to the bridge. Reported here,
   not edited (D2-owned).
4. **D2 SDK input:** pass `sdkDirectory` from the operator configuration
   (`UUUB_RTC_SDK_DIR` or the profile field) into `createFormalReceiver`; never a
   command-line secret.
5. **D2 operator assets:** SDK directory and frp binaries stay outside the
   installer at operator-configured absolute paths.

## 8. frp provisioning

frp stays Apache-2.0 operator tooling. `runtime-preflight.cjs --frpc <path>`
checks the binary is x64, that the adjacent `LICENSE` is Apache-2.0, and records
its hash/version; it never stages frp and never writes its configuration.

## 9. What this branch does not do

- No installer built or run, no real RTC/SDK activation/room join, no vendor
  contact, no publication, no merge.
- No D1/D2 source edits and no access to owner private files.
- A public RTC-capable installer still requires written vendor permission; the
  private operator pack is the supported path in the meantime.
