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
| `MEDIA-RUNTIME.txt` | packaging | states whether the payload was staged, the media claim and the RTC distribution mode |

The media payload is optional per build: `stage-app.cjs` stages it only when
`UUUCLASS_MEDIA_RUNTIME_SRC` points at a reviewed runtime tree, and always creates
the `resources/media-runtime` directory (placeholder README otherwise) so the
installed layout is stable.

## RTC runtime (recorded modes only)

`rtc-runtime` is a second payload profile: our SDK-linked `native/rtc-receiver.exe`
plus the 12 Volcengine DLLs copied into `sdk/` from an operator-held SDK, with
`runtime-rtc-manifest.json` (version, operator, agreement reference, per-file
SHA-256/size, distribution mode) and `RTC-RUNTIME-NOTICE.txt`.

- Public terms grant a non-sublicensable, scope-limited install/use licence and
  the SDK archive ships no redistribution text → **a public installer must not
  carry these files** without written approval (`runtime-notices/RIGHTS-RTC.md`).
- Supported path: a recorded private operator deployment built once with
  `packaging/windows/runtime-pack.cjs` (`operator-private` record) — no
  per-student SDK setup and no teacher secret.
- Built-in gate: x64 PE check of every binary, receiver imports must resolve from
  `sdk/`, hash/size verification, mode/record consistency. A `candidate` build
  that contains vendor assets is rejected; a public final build without a
  `public-approved` record is rejected.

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

## Readiness claims

Generic software and the operational runtime are separate scopes; claims are
derived from the payload and build mode, never asserted:

- `local-encode-decode` — owned codecs + presenter/capturer. This is the complete
  **generic** software claim: a public final build passes with this payload and
  does **not** require vendor RTC or public SDK redistribution approval.
- `complete-rtc-operator` — private operator pack with a matching recorded
  entitlement (operational runtime).
- `complete-rtc` — only if a later explicit owner decision bundles the vendor
  binaries under a recorded `public-approved` agreement; it is optional and not a
  release gate.
- The generic installer alone is never labelled ready for real RTC: RTC receive
  needs the separate operator-provisioned runtime. A `candidate` build can never
  be marked final.

## Remaining external gates

1. The operator's own Volcengine agreement and provider entitlement for the
   private runtime pack (conditional, not a generic-release gate). Written
   permission is needed only if a later owner decision chooses public bundling.
2. Project-wide licence/EULA decision and codec patent review.
3. Authenticode/code-signing decision and the production update trust key.
4. Final teacher/student x64 build from the coordinator's unified fixed head,
   plus the authorized isolated install/update/runtime verification. No installer
   was built or run from this branch.
