# D.2 packaging candidate — acceptance matrix and evidence

Frozen base: PR22 `f90f7a888b96eabae1b10c58d34c3b35e3f354e0`
Imported packaging donor: PR9 `ca407a913b123a6d6c100fda715ba335d0e7f814`
(only `packaging/windows`, the dedicated workflow and evidence; no shared
product source was taken from the provisional PR9 branch).

## Feasible D.2 scope

| Item | Status | Evidence |
|---|---|---|
| Canonical staging via `build-demo.stageApplication` (no second app list) | done | `stage-app.cjs`; `staging-teacher.log`, `staging-student.log` (35 entries, closure ok) |
| Role identities: appId, product/exe, role manifest, explicit student role | done | `stage-app.cjs`, `entry.cjs` (`UUUCLASS_ROLE` before main), `build-installer.ps1` |
| Separate user data + install location, in-place upgrade | done (source) | distinct product names; NSIS per-user `/D=<current dir>` |
| Startup + manual signed full-package update, fail-open, mirrors | done (source) | `update-gate.cjs`, `update-actions.cjs`, `update-handoff.cjs`, `entry.cjs` manual menu |
| Per-attempt handoff isolation, committed-attempt retention, bounded cleanup | done | `update-handoff.cjs`; focused 20/20 |
| Deployable operator configuration, feed/manifest/mirror/key contract | done (template) | `DEPLOYMENT.md` |
| Runtime/notice manifest reusing D5/PR17 inventory | done | `RUNTIME-MANIFEST.md` |
| Teacher AND student installer/update verification workflow, manual only | prepared, not run | `.github/workflows/windows-packaging-verify.yml` (YAML validated, dispatch only) |
| Role/version diagnostics + role marker verification, failure/success log collection | prepared | workflow steps |
| Staging closure check | done | `staging-check.cjs` |
| Packaged entry startup fixture (Electron double): role pinning, argv/env override refusal, role-scoped user data before lock, marker | done | `entry.test.cjs` |
| Manual update lifecycle: single-flight, busy refusal, truthful notice/error, menu item | done | `update-lifecycle.test.cjs`, `D1-HOOKS.md` |
| Same-machine role isolation job prepared | done (not run) | workflow job `role-isolation` |
| QUIVELD TXT pointer: byte-bounded strict decode, BOM/extra-newline/MIME/redirect rejection, 0.0.0/current/newer | done | `version-pointer.test.cjs` |
| AtomGit-only contract: exact naming/URLs, bounded per-hop redirects, redaction, retry/progress, signed manifest installer-URL match, role/arch/key checks, pre-handoff refusal | done | `atomgit-resolver.test.cjs`, `pointer-mode.test.cjs` |
| Single update controller: startup + manual single-flight, unknown/active classroom fail-closed, recheck before handoff | done | `update-lifecycle.test.cjs`, `D1-HOOKS.md` |
| Generic artifact: no `.uuuconfig`/private deployment file staged; public pointer/AtomGit/key only | done | `staging-check.cjs` |
| Focused tests | 48/48 pass | `focused.log`

## Actual vs simulated

- Staging and closure checks actually ran for both roles in this checkout.
- Updater and entry tests are simulated process/file doubles plus a real loopback
  signed feed; the PowerShell helper, Electron and NSIS installer were **not**
  executed. Entry tests run the real packaged entry against a labeled Electron
  double; no GUI result is claimed. The AtomGit namespace/QUIVELD deployment remain operator-owned; the fixture
  uses a loopback AtomGit-shaped base only.
- The verification workflow was not run; no installer was built for this
  candidate.

## Remaining gates

1. Final D1 composed donor must be frozen; packaging then stages it through the
   shared contract (including PR23 grant/maintenance modules when present).
2. One separately authorized installer trial (teacher and student): silent
   install, role window, signed feed update, distinct relaunch, version/data
   preservation, failure diagnostics.
3. Owner inputs: Authenticode decision, production feed host/mirror DNS, Ed25519
   key custody, vendor redistribution for native media (currently excluded).
4. D1 hook (optional): a first-class product menu item for manual update; the
   packaged layer currently appends a Help item after the product menu loads.

No native NSIS, relaunch or data-preservation result is claimed.

- §143.2: total-transfer deadline across redirects and body streaming to disk, bounded manifest stream, stalled/oversize abort with partial removal, non-443 host rejection, private `*.uuuconfig` staging guard, and the two-phase commit handshake (go only on will-quit after reservation prepareQuit; cancel watchdog; helper cancel-after-exit) are covered by the focused suite.

- §146.2: commit/cancel callbacks now survive the real gate result; the lifecycle holds the attempt until commit/cancel, commits synchronously in will-quit, releases on every refusal/cancel/error, and rechecks reservation.valid() (not the reservation-blind canUpdate) before handoff. A real loopback AtomGit fixture drives gate→actions→handoff→lifecycle with a labeled helper process double (commit at will-quit, prepareQuit refusal cancels, active reservation refuses before handoff).

- §147.1: terminal outcome now distinguishes committed vs cancelled/prevented/timeout/commit-failed/missing-handoff; restart/updated is returned only after a `true` commit marker in a non-prevented will-quit. Cancellation cancels the helper, releases the reservation, removes the will-quit listener and watchdog, and startup fallback returns `enter` so the intact app loads exactly once; manual cancellations show a dismissible notice. A later unrelated exit cannot commit because the listener and attempt are cancelled. Helper marker write failure and app.quit exceptions are handled explicitly.

- §149.1: CI fixture race removed (functional EventEmitter app double + bounded waits, no fixed sleeps); early manual refusals, prepareQuit refusal and terminal cancellation show exactly one notice; missing commit/cancel callbacks are rejected before quitting and release the reservation; failed commit calls preventDefault when supported so the process does not knowingly exit without a committed helper; listener/watchdog cleanup is idempotent; startup cancellation enters the intact app once via the packaged entry test. Real signed-loopback prevented-quit cancellation covered.
