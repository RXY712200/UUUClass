# Windows media runtime: assets, rights, payload, modes and staging

Owner assignments: roadmap §208 (independent runtime/staging closure), §211
(lawful RTC runtime and packaging gate), corrected by §215 and §216. This
document records the actual local assets, the rights status, the installed
payload contract, the separation of generic software from operational runtime,
and the integration handoff. It is preparation and evidence, not a release
approval.

## 1. Actual assets found locally

Inspected on this machine; nothing was downloaded, bought or activated.

| Asset | Exact version / identity | Rights status | Public installer |
|---|---|---|---|
| Owned FFmpeg build | 9.0.2, source `946fcce07b6dcd0331c8cc609192aeff5e1924f8`, profile `lgpl-mf` | LGPL-2.1-or-later (`ffmpeg -L` actual), no GPL/nonfree, corresponding source included | Yes (`local-media`) |
| Owned presenter/capturer | `surface.exe` from `modules/local-screen-media/src/native.cpp`, MinGW static, Windows system DLLs only | Project-owned; GCC runtime texts retained | Yes |
| Volcengine RTC receiver | `rtc-receiver.exe` 303,104 B, MSVC x64 `/MT`, `/DELAYLOAD:VolcEngineRTC.dll` | SDK-linked; not granted for public redistribution | No — operator runtime only |
| Volcengine SDK runtime | SDK 3.60.107.2100, 12 DLLs from `VolcEngineRTC\bin\x64` incl. `VolcEngineRTC.dll` 49,897,800 B | Same; archive ships **no** LICENSE/NOTICE text | No — operator runtime only |
| frp relay | v0.72.0 windows amd64 (`frpc.exe` 17,431,040 B, `frps.exe` 21,318,144 B) | Apache-2.0; notices in `deployment/business-relay/THIRD_PARTY_NOTICES.md` | No — operator-supplied |
| System dev FFmpeg | Gyan 9.0.2 GPLv3+ on `PATH` | GPLv3+, never bundlable here | Never |

Reviewed LGPL payload: 23 files / 27,139,870 bytes, hashes match
`runtime-manifest.json`. Evidence: `modules/local-screen-media/evidence/b47/*`,
`modules/local-screen-media/docs/SHIPPING_RUNTIME.md`, `RTC_RECEIVER.md`,
`PACKAGING.md`, `modules/server-media/docs/RIGHTS.md`.

## 2. Rights status

- **FFmpeg LGPL**: bundlable with the shipped corresponding source, configure log,
  build recipe and licence texts (`runtime-notices/SOURCE-OFFER.md`).
- **`surface.exe`**: project-owned; source shipped in the payload.
- **Volcengine RTC runtime**: the public service terms grant a scoped,
  non-sublicensable install/use licence (§3.2) and the SDK archive carries no
  redistribution text. Public bundling is **unconfirmed** and is **not** a release
  gate for the generic software; private deployment is **conditional** on the
  operator's own agreement. Neither is asserted as legal clearance here. Details:
  `runtime-notices/RIGHTS-RTC.md`.
- **frp**: Apache-2.0, operator-supplied external tool; never staged.

## 3. Installed payload contract (generic)

```
<install dir>/resources/media-runtime/
  ffmpeg/bin/*.exe,*.dll          owned LGPL build
  native/surface.exe              owned presenter/capturer
  notices/*, source/*             LGPL notices + corresponding source
  runtime-manifest.json           profile/version/source revision/per-file sha256+size
  README.txt                      only when the build has no runtime payload
```

Operational (private operator pack) adds:

```
  native/rtc-receiver.exe         SDK-linked helper
  sdk/*.dll                       vendor runtime from the operator's own SDK
  runtime-rtc-manifest.json       distribution/operator/agreement + per-file hashes
  RTC-RUNTIME-NOTICE.txt          private-deployment marker
```

- `resources/media-runtime` comes from electron-builder `extraResources`
  (`packaging/windows/runtime/media-runtime`, always created by `stage-app.cjs`).
- `modules/local-screen-media/src/runtime.mjs` resolves it when
  `UUUB_RUNTIME_MODE=shipping` and validates `runtime-manifest.json`
  (`lgpl-mf`, `gpl=false`, `nonfree=false`, `h264_mf_software`).
  `UUUB_MEDIA_RUNTIME_ROOT` is a staging-test override; `UUUB_FFMPEG` is refused
  in shipping profile.
- The operator SDK directory is a **runtime input**, not payload:
  `GrantedReceiver` requires `sdkDirectory` and passes it to the helper
  (`--sdk-dir`), which loads vendor DLLs only from that explicit absolute path.
  `UUUB_RTC_SDK_DIR` is the documented environment input for the packaged host.
- A teacher `.uuuconfig` only carries server/join configuration; it can never
  supply a client runtime, and a runtime pack can never configure a server.

## 4. Build modes: generic software vs operational runtime

`UUUCLASS_BUILD_MODE` (default `candidate`) plus `UUUCLASS_FINAL_BUILD=1` drive
both `stage-app.cjs` and `runtime-preflight.cjs`. Generic software and the
operational runtime are separate scopes and separate claims.

| Mode | Scope | Payload | Required record | Claim |
|---|---|---|---|---|
| `candidate` | generic dev | LGPL only (vendor assets rejected) | none | `local-encode-decode` |
| `public` + final | generic product | lawful LGPL payload; vendor RTC **not required** | none | `local-encode-decode` |
| `public` + final with vendor assets | generic + optional bundle | LGPL + RTC pack | `public-approved` matching the pack | `complete-rtc` |
| `operator` | operational runtime | LGPL + RTC pack | `operator-private` matching the pack | `complete-rtc-operator` |

- A public final build **passes without** vendor RTC and without public SDK
  redistribution approval. It fails only when the lawful local media payload, the
  application/donor closure, the private-exclusion rules or the documented
  operator-provision/discovery contract are missing.
- An `operator` build is the private operational runtime: complete receiver +
  DLLs under a matching recorded entitlement.
- Offline payload checks: x64 PE of every binary, receiver imports satisfied by
  `sdk/`, per-file SHA-256/size against the pack manifest, and record/manifest
  identity (distribution, operator, agreement reference). A private pack cannot be
  presented as public by attaching an unrelated record.
- `candidate` can never be marked final.

## 5. Build and preflight commands

```powershell
npm ci
npm ci --prefix packaging/windows/tooling
node node_modules/electron/install.js
node packaging/windows/tooling/node_modules/electron/install.js

# generic public product (no vendor runtime, no approval needed)
$env:UUUCLASS_BUILD_MODE = 'public'
$env:UUUCLASS_MEDIA_RUNTIME_SRC = '<reviewed LGPL payload>'
$env:UUUCLASS_FINAL_BUILD = '1'
node packaging/windows/runtime-preflight.cjs --final --mode public --json
./packaging/windows/build-installer.ps1 -Role teacher -Version <version>

# private operational runtime (operator-owned, never published)
node packaging/windows/runtime-pack.cjs --base <reviewed LGPL payload> `
  --sdk-dir <sdk bin x64> --receiver <built helper> --sdk-version 3.60.107.2100 `
  --operator "<operator>" --agreement "<agreement reference>" --out <private dir>
$env:UUUCLASS_BUILD_MODE = 'operator'
$env:UUUCLASS_MEDIA_RUNTIME_SRC = '<private dir>'
node packaging/windows/runtime-preflight.cjs --mode operator --final --json
./packaging/windows/build-installer.ps1 -Role student -Version <private version>
```

Preflight exit `0` means the payload and app closure are consistent; `1` lists
every concrete problem. Reproduce the packaging verification with
`evidence/final-product/round3-runtime-gate/verify-runtime-gate.cjs`.

## 6. Role staging

Both roles take the same payload; the operational runtime is role-independent and
only present in a recorded private build.

| Role | Generic payload | Encode/capture | Decode/present | RTC receive |
|---|---|---|---|---|
| teacher | `local-media` | yes | yes | only with an operator-provisioned runtime |
| student | `local-media` | n/a | yes | only with an operator-provisioned runtime |

## 7. Integration handoff (D1 / D2)

`packaging/windows/staging-contract.json` is the agreed integration-time
mechanism: donor files that exist in the tree are staged automatically, a
present-but-unstaged file is a hard error, and `UUUCLASS_FINAL_BUILD=1` requires
every entry.

| File | Owner | Staged destination | Consumer |
|---|---|---|---|
| `student-maintenance-ipc.cjs` | D1 | `student-maintenance-ipc.cjs` | `main.cjs` at D1 head |
| `integration/media/runtime-assets.mjs` | D2 | `integration/media/runtime-assets.mjs` | D2 runtime asset discovery adapter |
| `modules/server-media/runtime-assets.json` | D2 | `modules/server-media/runtime-assets.json` | read by `runtime-assets.mjs` at import |

Wiring packaging needs from the owners (no shared-file edits made here):

1. **D1/D2 media host:** set `UUUB_RUNTIME_MODE=shipping` for packaged runs before
   importing `modules/local-screen-media/src/runtime.mjs`; leave `UUUB_FFMPEG` and
   `UUUB_MEDIA_RUNTIME_ROOT` unset in packaged mode.
2. **D2 adapter:** `discoverWindowsRuntime({ root: path.join(process.resourcesPath, "media-runtime") })`
   — the adapter's default relative root resolves against `process.cwd()`.
3. **D2 receiver path (needed native change):** `runtime.mjs` returns
   `<root>/native/rtc-receiver.exe` without an existence check. It must report
   `media: unavailable` with a clear reason when the receiver or SDK directory is
   absent instead of handing a non-existent helper to the bridge. Reported here,
   not edited (D2-owned).
4. **D2 SDK input:** pass `sdkDirectory` from the operator configuration
   (`UUUB_RTC_SDK_DIR` or the profile field) into `createFormalReceiver`; never a
   command-line secret.
5. **D2 provider compliance:** the vendor's developer compliance guidance requires
   end-user privacy disclosure/consent before SDK initialisation; that belongs to
   the product/owner integration review, not packaging.
6. **Operator assets:** SDK directory and frp binaries stay outside the installer
   at operator-configured absolute paths.

## 8. frp provisioning

frp stays Apache-2.0 operator tooling. `runtime-preflight.cjs --frpc <path>`
checks the binary is x64, that the adjacent `LICENSE` is Apache-2.0, and records
its hash/version; it never stages frp and never writes its configuration.

## 9. What this branch does not do

- No installer built or run, no real RTC/SDK activation/room join, no vendor
  contact, no publication, no merge.
- No D1/D2 source edits and no access to owner private files.
- The generic installer is not labelled as already ready for real RTC: RTC
  receive requires the separate operator-provisioned runtime and the operator's
  own agreement.
