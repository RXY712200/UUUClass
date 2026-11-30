# Windows runtime / redistribution manifest (D.2 candidate)

Derived from the canonical `build-demo.cjs` staging closure and the D5 release
inventory (`evidence/d5-release-inventory/REPORT.md` on branch
`prep/d5-release-inventory`, frozen PR17 family). This is preparation, not
legal clearance or publication authorization.

## Included in the staged application

| Component | Provenance | Notice evidence |
|---|---|---|
| Electron 45.5.0 runtime (exe, Chromium resources/DLLs, Chromium notices) | tooling `electron@45.5.0`, passed via `electronDist` | `notices/Electron-LICENSE.txt`; Chromium third-party notices in the Electron dist; builder must include them |
| Application JS dependencies (codemirror, exceljs, parse5, socket.io, socket.io-client, uuid override, transitive closure) | root `package-lock.json`, copied by `stageApplication` | `notices/DEPENDENCIES.json`, `notices/dependencies/*` |
| Application sources (main/preload/UI/domain/integration/media adapters/window policy/maintenance/statistics/local files) | composed product source | project-owned |
| `deployment/business-relay/frp-lifecycle.cjs` | PR10 helper source | `deployment/business-relay/THIRD_PARTY_NOTICES.md` (frp not bundled) |
| Media source adapters (`integration/media`, `modules/local-screen-media/src`) | PR7/PR16 source | project-owned adapters; no native SDK |
| `MEDIA-RUNTIME.txt` | packaging | states that native media/SDK assets are not shipped |
| Updater (`entry.cjs`, startup `update-window.cjs`/`.html`/preload, gate/actions/handoff/state) | PR9/D2 + round3 D3 | project-owned |
| `notices/` | repository | copied by `stage-app.cjs` |

## Excluded from the installer

- Native media runtime: Volcengine RTC SDK DLLs, FFmpeg binaries/DLLs,
  `surface.exe`, audio models — vendor redistribution unresolved (D5 inventory
  items 1–4). Media features remain unavailable; teaching works without them.
- frp `frpc.exe`/`frps` binaries — not bundled; provided externally by the
  operator when the relay is deployed.
- Packaging tooling (electron-builder 26.0.12, NSIS), Playwright, Prettier, test
  scripts, synthetic fixtures, test certificates and keys.
- Production update private key, credentials, real hostnames/channels.

## Staging behaviour

`stage-app.cjs` calls `build-demo.stageApplication()`; any module D1 adds to that
shared contract is staged automatically, including future PR23 grant/maintenance
dependencies. `staging-check.cjs` verifies the closure (app files, updater,
notices, integration modules, media adapters, deployment helper, dependencies,
role manifest, version marker, embedded update config).

## Notice/provenance gaps (unchanged from D5)

1. Volcengine SDK redistribution and H.264/patent terms unresolved → excluded.
2. Project-wide license/EULA and own native code licensing undecided.
3. FFmpeg LGPL compliance requires source/relink information if the media
   candidate is ever shipped (currently not shipped).
4. NSIS/electron-builder and Electron/Chromium notices must be confirmed inside
   the final composed installer; no installer was built for this candidate.
5. Update signing key, production host/DNS, mirrors and Authenticode decision are
   external owner inputs; the update gate refuses unsigned manifests.

## Final composition note

Once the final D1 donor is frozen, packaging stages it through the shared
contract automatically (including grant/maintenance modules added there). The
selected teacher classroom profile is stored under the role-scoped user data
(schema owned by D1); the updater relaunches with the same --user-data-dir, so
the profile persists across an in-place update. Native SDK/frp remain externally
provisioned until rights are cleared; no runtime redistribution claim is made.

Final runtime dependency manifest must supersede this inventory once the final
composed donor and the authorised installer trial exist.
