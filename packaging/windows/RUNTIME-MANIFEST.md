# Windows runtime / redistribution manifest

Supersedes the earlier D.2 inventory for the Windows media payload. Derived from
the canonical `build-demo.cjs` staging closure, `packaging/windows/runtime-layout.json`
and the actual local assets in `modules/local-screen-media/evidence/b47`
(§208 D3). This is preparation and rights gating, not legal clearance or
publication authorization.

## Shipped inside the installer

| Component | Provenance | Notices / obligations |
|---|---|---|
| Electron 45.5.0 runtime (exe, Chromium resources/DLLs) | tooling `electron@45.5.0`, `electronDist` | `notices/Electron-LICENSE.txt`; Chromium third-party notices must survive packaging |
| Application JS dependencies | root `package-lock.json` via `stageApplication` | `notices/DEPENDENCIES.json`, `notices/dependencies/*` |
| Application sources (main/preload/UI/domain/integration/media adapters/update, maintenance, statistics) | composed product source | project-owned |
| `deployment/business-relay/frp-lifecycle.cjs` | PR10 helper source | frp not bundled; `deployment/business-relay/THIRD_PARTY_NOTICES.md` |
| Media source adapters (`integration/media`, `modules/local-screen-media/src`) | composed product source | project-owned adapters |
| Updater (`entry.cjs`, `update-*.cjs`, window/preload/assets) | frozen PR35 `1d3e8c0` | project-owned |
| `notices/` | repository | copied by `stage-app.cjs` |
| **Native media payload** `resources/media-runtime` (`ffmpeg/bin/*`, `native/surface.exe`, `notices/*`, `source/*`, `runtime-manifest.json`) | owned LGPL FFmpeg 9.0.2 build (`946fcce…`) + owned `native.cpp` presenter | FFmpeg LGPL + corresponding source + configure log shipped in the payload; `packaging/windows/runtime-notices/SOURCE-OFFER.md` |
| `MEDIA-RUNTIME.txt` | packaging | states whether the payload was staged, and that RTC receive is not included |

The media payload is optional per build: `stage-app.cjs` stages it only when
`UUUCLASS_MEDIA_RUNTIME_SRC` points at a reviewed runtime tree, and always creates
the `resources/media-runtime` directory (placeholder README otherwise) so the
installed layout is stable.

## Excluded from the installer

- **Volcengine RTC SDK and `rtc-receiver.exe`** — vendor redistribution not
  approved; `packaging/windows/runtime-notices/EXCLUDED-VENDOR.md`,
  enforced by `runtime-layout.json` + `runtime-preflight.cjs`.
- **frp `frpc.exe`/`frps.exe`** — Apache-2.0, operator-supplied external tool;
  never bundled.
- **System/development FFmpeg (Gyan 9.0.2 GPLv3+)** — must never be packaged; the
  payload preflight rejects a tree without the pinned LGPL `runtime-manifest.json`
  and refuses external `UUUB_FFMPEG` overrides in shipping profile.
- Packaging tooling (electron-builder 26.0.12, NSIS), Playwright, Prettier, test
  scripts, fixtures, test certificates.
- Private classroom profiles (`.uuuconfig`), AppKeys, token references, update
  private keys, real hostnames/channels.
- Audio models, GPU drivers, NVENC/NV-codec headers (not part of this build).

## Staging behaviour

- `build-demo.stageApplication()` stages the shared application closure and then
  applies `packaging/windows/staging-contract.json` for donor files that arrive
  with D1/D2 composition; a present-but-unstaged donor file fails the build, and
  `UUUCLASS_FINAL_BUILD=1` requires every contract entry.
- `stage-app.cjs` adds the updater files, notices, role manifest, version marker,
  embedded update config and the optional media payload.
- `staging-check.cjs` verifies the app closure, the transitive local
  `require()` graph of the packaged entry, the integration contract, vendor/private
  exclusions and the staged media payload.
- `runtime-preflight.cjs` validates the payload itself (profile, per-file
  SHA-256/size, notice + source closure, exclusions) and the cross-check against
  D2's `modules/server-media/runtime-assets.json` when that donor file is present.

## Media claim

The strongest claim a build of this branch can make is
**`local-encode-decode`** (owned codecs + presenter/capturer). RTC receive
(`rtc-receiver.exe`) is never claimed. A build without the payload must not be
advertised as media-ready; `runtime-preflight.cjs --final` refuses that.

## Remaining external gates

1. Vendor redistribution approval for the Volcengine SDK / `rtc-receiver.exe`
   (owner + vendor terms) before any RTC-capable installer exists.
2. Project-wide licence/EULA decision and codec patent review.
3. Authenticode/code-signing decision and the production update trust key.
4. Final teacher/student x64 build from the coordinator's unified fixed head,
   plus the authorized isolated install/update/runtime verification. No installer
   was built or run from this branch.
