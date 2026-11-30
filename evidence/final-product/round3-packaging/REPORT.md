# Round 3 — Windows installation and update delivery (D3)

Owner assignment: roadmap §202 / "DeepSeek3 — complete Windows installation and
update delivery", implementing §§136–140, 196, 198–199, 201 within Round 3.
This report covers one branch and stops for independent acceptance.

| Item | Value |
|---|---|
| Branch | `round3/windows-distribution` |
| Baseline (verified) | PR33 `c8b167aa7f713894f56d19c30d4802777ebc605f` (`integration/complete-product-candidate`) |
| Implementation commit | `6aef491` — startup update window, mandatory verified install, failure state |
| Helper fix commit | `d25c113` — valid PowerShell timestamp, pre-handoff failure guard, parser test |
| Report/evidence commit | this commit (branch head; see `git log -1`, PR #35) |
| Draft PR target | `integration/complete-product-candidate` (no merge, no main change) |
| Framework | none added; existing signed AtomGit/QUIVELD full-package updater, existing NSIS/staging, single controller preserved |

## 1. What was implemented

### 1.1 Independent startup update window (§199)

`packaging/windows/update-window.cjs` + `update-window.html` +
`update-window-preload.cjs`; created by `entry.cjs` in `whenReady` before
`main.original.cjs` is required, so it always precedes the teacher/student
classroom UI and any join/create-class action.

States pushed to the window: `checking` (spinner) → `downloading` (real byte
progress from the streamed download; indeterminate bar when the total length is
unknown) → `verified` → `installing` (spinner, "安全关闭并安装"), or a `notice`
state for bounded failure handling.

- Window is a local `file://` page with `contextIsolation`, `nodeIntegration:false`,
  `sandbox:true`, `devTools:false`, denied window-open and blocked navigation; one
  narrow preload channel for state and the "立即进入" click.
- Window closing is refused while checking/downloading/verified/installing. Only
  the real quit sequence (`app.once("before-quit")` → `allowClose()`) or the
  failure-notice state may close it, so an ordinary window close cannot bypass a
  verified install.
- If Electron cannot create the window (headless/failure), the flow degrades to
  the previous bounded dialog path and still enters the app.

### 1.2 Mandatory install after successful verification (§198/§199)

A full package that passes role/version/arch/size/SHA-512/Ed25519 checks and is
handed to the installer has no skip, later or "close window" path: the lifecycle
reports `installing`, prepares the helper, quits through the normal shutdown
(`will-quit` commit), and the helper installs and relaunches. No second update
controller was added; startup and the manual menu entry still share one
single-flight lifecycle.

### 1.3 Fail-open entry (§198/§199)

Current version, newer local build, `0.0.0` pointer, unconfigured build, and any
pointer/manifest/download/verification failure enter the intact application. A
failure shows one bounded notice inside the same window (default 6 s,
`UUUCLASS_UPDATE_NOTICE_MS`, also dismissible by closing the window), then the
product loads. No infinite wait: the gate keeps its existing bounded pointer
(5 s), metadata (8 s) and transfer (120/240 s) deadlines.

### 1.4 No in-class update (unchanged contract, preserved)

Startup runs before the product exists. Manual checks still require
`__uuuclassCanUpdate` and `__uuuclassReserveUpdate` from D1 and fail closed when
the classroom is active or unknown; packaging edits no shared product source.

### 1.5 Failure recovery instead of a dead app (§198)

`update-handoff.cjs` now records a post-handoff failure
(`installer-timeout`, `installer-exit`, `version-mismatch`, `handoff-error` after
commit) into `<userData>/update-state.json`, relaunches the installed app in a
clean environment, and never exits silently with the app closed. Startup reads
that record (`update-state.cjs`) and does not retry the same failed package
automatically; the manual idle check remains the explicit retry path. A record
that equals the running version is cleared as a success.

### 1.6 Staging, generic-artifact and secret hygiene

`stage-app.cjs`, `staging-check.cjs` and the packaging test copy lists now cover
the new modules. `staging-check.cjs` additionally rejects operator profile and
provider secret files (`*.uuuconfig`, `appkey-*`,
`token-issuer-references.json`, `operator.uuuconfig`, existing entries). No owner
configuration, secret, SDK binary or native asset was bundled.

### 1.7 Baseline updater defect found and fixed

The inherited handoff helper used `(Get-Date()).ToString("o")` in
`Write-HandoffLog`. `Get-Date()` is not valid Windows PowerShell, so the whole
helper script failed to parse, the helper could never reach its ready state, and
**no verified update could ever be installed** — the gate would fail open on
every attempt. This was latent in the baseline because the packaged-install
workflow was never executed. Fixed to `(Get-Date)`, and the failure path was
verified by real execution (see §2): the script now parses with zero errors and
its post-handoff failure path actually records `update-state.json` and attempts
the relaunch.

## 2. Verification (raw logs in `raw/`)

- `raw/updater-unit-tests.txt` — exact `node --test` command from
  `.github/workflows/windows-packaging-verify.yml` ("Updater unit tests"):
  **57 pass / 0 fail** (12 files).
- `raw/all-packaging-tests.txt` — every `packaging/windows/*.test.cjs` file run
  individually, additionally covering `atomgit-resolver` and `integration`:
  **65 pass / 0 fail** (14 files).
- `raw/handoff-real-failure-run.txt` — real execution of the handoff helper under
  Windows PowerShell 5.1.26100.9818 with a harmless stand-in installer (`where.exe`,
  exit 2) and a deliberately missing app executable: helper reached `ready`,
  installer exit was observed, `update-state.json` was written as valid UTF-8
  without BOM (`failedVersion 9.9.9`, `failures 1`, `lastError "installer-exit 2"`),
  the failure was logged, the relaunch was attempted and its error was logged,
  exit code 21.
- Environment: Windows, `node v24.21.0`, Windows PowerShell 5.1.26100.9818.

New/changed coverage relevant to this assignment:

- `update-window.test.cjs` (7): window options/preload/buffered state, determinate
  and indeterminate progress, close refused in checking/downloading/verified/
  installing, `allowClose` for the real quit, bounded notice + close-to-enter,
  enter action/timeout release, headless degradation, no remote resource in the
  document.
- `entry-window.test.cjs` (2): the window exists before the check; a clean result
  enters once with the window gone; a failure notice enters the intact app once
  and the window shows that notice.
- `entry-update.test.cjs` (1, end-to-end): real `entry.cjs` + real lifecycle +
  real gate against a loopback QUIVELD-style pointer and a real Ed25519-signed
  AtomGit-contract manifest; asserts the product is never entered, the verified
  package is committed for install, states end at `installing`, real download
  progress reaches the full size and no notice appears. The PowerShell helper is
  stubbed and labelled as such.
- `update-gate.test.cjs` (+2): a previously failed package is not downloaded
  again; a newer version than the failed one still installs.
- `update-handoff.test.cjs` (+2): failure recording, relaunch on every failure
  path, no silent failure exit, `stateFile` in the attempt config; the generated
  script must parse under real Windows PowerShell (skipped on non-Windows hosts).
- `staging-files.test.cjs` (2): every module required by the packaged entry is
  staged and verified; the window assets ship.

## 3. Reuse and boundaries respected

- Only `packaging/windows/**`, `build-demo.cjs` (unchanged, shared contract
  reused), `update-hooks.cjs` (unchanged), the packaging-owned workflow and this
  evidence directory were touched. No `main.cjs`, `preload.cjs`, `ui.js`,
  `index.html`, server, media-runtime or D1/D2 source edit.
- No secrets read or printed; no `.uuuconfig` or `appkey-*` content inspected.
- No merge, tag, release, AtomGit upload, QUIVELD change, manual CI dispatch or
  install execution.

## 4. Not done here (owner/coordinator gates, not code gaps)

1. **Installer build and real install/update run.** §202 requires final private
   teacher/student x64 artifacts from the coordinator-supplied unified fixed
   head, not from this isolated branch, and actual installer execution needs
   explicit owner authorization. Not built here; `npm ci` +
   `npm ci --prefix packaging/windows/tooling` + `node
   packaging/windows/tooling/node_modules/electron/install.js` +
   `./packaging/windows/build-installer.ps1 -Role teacher|student -Version <v>`
   are prepared and unchanged.
2. **PowerShell helper execution.** The helper protocol is verified by
   string/structure and simulated tests only. Real NSIS `/S --updated /D=…`,
   exit-code observation, installed-version check, failure recording and
   relaunch are unproven on a real installation.
3. **Production trust/channel.** No production Ed25519 signing key, no real
   AtomGit v-tag/release upload, no QUIVELD pointer change; all were out of
   scope and are unverified.
4. **Native media runtime assets.** Still excluded from staging (SDK/FFmpeg/frp
   rights are D2/owner scope). Installed media runtime discovery therefore still
   depends on the D2 asset decision; teaching without media is unaffected.
5. **Manual CI workflow dispatch** (`windows-packaging-verify.yml`) needs a
   separate owner approval.

## 5. Required from the coordinator/owner to finish Round 3

- Accept this branch head, then supply the unified fixed integrated head and
  authorize the final teacher/student x64 build from that exact source.
- Approve one real isolated install + full-package update run (disposable test
  version pair, isolated install/user-data directories) using the workflow or
  local tooling, plus the production update trust key/channel values when the
  release itself is authorized.
