# Round 3 — lawful Windows RTC runtime and final packaging gate (D3, §211)

| Item | Value |
|---|---|
| Branch | `round3/windows-final-runtime-gate` |
| Base (frozen PR37) | `3d1b7c6ffde574c9eccbdc5f5b7e07da5c2f5bd8` (`round3/windows-runtime-closure`) |
| Frozen ancestors | PR35 `1d3e8c0…` → PR37 `3d1b7c6…` (untouched) |
| Draft PR target | `round3/windows-runtime-closure` (stacked, not merge) |
| Report commit | this commit (branch head; `git log -1` / draft PR) |

Resolves the §210 blocker "the final gate only proves local-encode-decode and the
vendor branch would admit a receiver without the DLLs": the packaging now models
the **complete** RTC receive runtime, validates it offline, and refuses every
build that cannot lawfully and technically ship it.

## 1. Rights conclusion (primary sources)

Read in full: [视频云服务专用条款 — 实时音视频](https://docs.volcengine.com/docs/real-time-communication/video-cloud-service-terms?lang=zh)
(Volcengine, updated 2025-10-23) and the local SDK provenance
(`modules/local-screen-media/evidence/b47/sdk-provenance.json`,
`modules/server-media/docs/RIGHTS.md`, `evidence/windows-bin-layout.txt`).

- §3.2 grants a non-exclusive, **不可转让或再许可 (non-transferable/non-sublicensable)**,
  time-limited, revocable licence limited to installing and using the SDK
  **within the scope and quantity agreed with Volcengine** while holding a key for
  developing/building/deploying your product; §3.1 restricts use to products
  authorised by Volcengine.
- The Windows SDK archive 3.60.107.2100 ships **no LICENSE/COPYING/NOTICE or
  redistribution statement** (verified in the extracted archive).
- Conclusion: **no verified permission to redistribute the Volcengine runtime in
  a public installer.** The supported lawful path is a private operator
  deployment under the operator's own agreement; public bundling needs written
  permission. We do not invent approval. The exact clauses, the reasoning and a
  concise **prepared but unsent** Chinese vendor inquiry are in
  `packaging/windows/runtime-notices/RIGHTS-RTC.md`.
- Codec split: our FFmpeg remains the owned LGPL build (source shipped); H.264
  patent questions stay unresolved; the vendor's codec DLLs are never
  redistributed by us.

## 2. Two lawful delivery paths, one record

`packaging/windows/vendor-approval.json` (never committed) is the only switch:

| Mode | Vendor runtime | Record | Claim |
|---|---|---|---|
| `candidate` (default) | rejected if present | — | `local-encode-decode` |
| `public` + `UUUCLASS_FINAL_BUILD=1` | required | `public-approved` | `complete-rtc` |
| `operator` | required | `operator-private` (operator + agreement reference) | `complete-rtc-operator` |
| any final build missing RTC/approval | — | — | **gate fails** |

Path A (public) only exists after written permission. Path B (operator) is the
supported path today: the operator holds the Volcengine account, builds the
helper once from project source, runs `runtime-pack.cjs` once, and installs that
pack on its own machines — no per-student SDK setup, no teacher secret, no
downloader.

## 3. Implemented packaging mechanics

- `packaging/windows/pe-check.cjs` — offline PE reader: COFF machine type, normal
  import table and delay-load import table (used for the real
  `/DELAYLOAD:VolcEngineRTC.dll` helper), plus a Windows system-DLL set.
- `runtime-layout.json` v2 — modes, `local-media` and `rtc-runtime` profiles,
  the 12 required vendor DLLs under `sdk/`, approval record schema, frp block,
  role definitions and the vendor/private exclusion list.
- `runtime-preflight.cjs` v2 — profile-aware, mode-aware gate: LGPL manifest
  profile/flags/encoders/hashes; RTC receiver + every vendor DLL must be x64 PE
  files, the receiver must import `VolcEngineRTC.dll` (normal or delay-load), no
  non-system import may be missing from `sdk/`, every file must match
  `runtime-rtc-manifest.json` (sha256+size), the record must match the build mode
  (`public`→`public-approved`, `operator`→`operator-private`), vendor files are
  rejected in candidate builds, plus `--frpc` validation (x64, adjacent
  Apache-2.0 LICENSE, recorded hash) and the donor/integration contract checks.
- `runtime-pack.cjs` — builds the private operator pack from
  `--base <reviewed LGPL payload>`, `--sdk-dir`, `--receiver`; verifies the
  helper's imports against the SDK, copies the base payload + receiver + 12
  DLLs, writes `runtime-rtc-manifest.json` and `RTC-RUNTIME-NOTICE.txt`, then
  re-validates the result with the installer preflight.
- `stage-app.cjs` — `UUUCLASS_BUILD_MODE`/`UUUCLASS_FINAL_BUILD` aware; refuses
  an operator/final build without the payload and a payload with a mode/record
  mismatch; writes an honest `MEDIA-RUNTIME.txt` claim.
- `staging-check.cjs` — emits `claim`, `media` and `rtc` state; candidate builds
  cannot contain vendor assets; operator builds require the RTC payload; public
  final builds require RTC + `public-approved`.
- Notices: `runtime-notices/RIGHTS-RTC.md` (sources, conclusion, decision
  matrix, unsent vendor inquiry), rewritten `runtime-notices/EXCLUDED-VENDOR.md`
  (two lawful paths, record schema, pack commands), `RUNTIME.md` §4–§5 and
  `RUNTIME-MANIFEST.md` (claims/gates). frp stays operator-supplied.

## 4. Verification (raw logs in `raw/`)

`node --check` on all five modules: 0 failures. Harness
(`verify-runtime-gate.cjs`, 12/12 PASS, real local binaries, no execution,
vendors only in a temp dir):

| Check | Result |
|---|---|
| Real receiver / `VolcEngineRTC.dll` architecture + delay-load evidence | x64; imports `bcrypt/kernel32`, delay-load `volcenginertc.dll` |
| Candidate LGPL payload | ok, `local-encode-decode`, 23 files / 27,139,870 B |
| Missing payload | rejected |
| Operator pack built from real SDK + real receiver | 13 files, `operator-private`, base 23 files |
| Operator gate / public gate | operator passes (`complete-rtc`), public refused (`public-approved` required) |
| Operator pack in candidate mode | refused (`candidate build must not contain vendor RTC runtime assets`) |
| Recorded `public-approved` record | public gate passes, `complete-rtc` |
| Missing vendor DLL | rejected (`incomplete RTC runtime`) |
| Tampered vendor DLL | rejected (`rtc sha256 mismatch`) |
| Helper without the vendor import | pack refused (`does not reference VolcEngineRTC.dll`) |
| No approval record | pack refused |
| Preflight CLI | operator exit 0 (`complete-rtc-operator`), public final exit 1 |
| frp | x64 + Apache-2.0 recorded; missing LICENSE rejected |

Not executed: real SDK activation, room join, RTC playback, installer build/run,
electron-builder staging (needs `npm ci` + Electron). No vendor binary is
committed; the pack exists only in an OS temp directory.

## 5. Remaining external blockers

1. **Written vendor permission** for public RTC runtime distribution (inquiry
   prepared in `RIGHTS-RTC.md`, not sent). Until then only the private operator
   path is lawful.
2. Operator agreement reference/identity for the owner's own private pack.
3. Project licence/EULA decision, codec patent review, Authenticode/signing.
4. Unified fixed head + build/install authorization for the final artifacts and
   the real installed-runtime verification.

## 6. Integration handoff (unchanged owners, now precise)

- D1/D2 media host: `UUUB_RUNTIME_MODE=shipping` in packaged runs; leave
  `UUUB_FFMPEG` / `UUUB_MEDIA_RUNTIME_ROOT` unset.
- D2 adapter root: `discoverWindowsRuntime({ root: path.join(process.resourcesPath, "media-runtime") })`.
- D2 receiver path (needed native change, not edited here): `runtime.mjs` must
  check `native/rtc-receiver.exe` existence and report `media: unavailable`
  instead of returning a path; RTC start must fail visibly when the operator SDK
  directory is absent.
- D2 SDK input: pass `sdkDirectory` (operator configuration / `UUUB_RTC_SDK_DIR`)
  into `createFormalReceiver`; never a command-line secret.
- frp and the SDK directory remain outside the installer.
