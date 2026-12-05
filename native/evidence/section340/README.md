# 1.1.2 Mini Bug candidate — Section 340 and owner cursor additions

Base: `5a41e1ce99568b8d3d35bd615fca1e919a22f936`.
Branch: `integration/native-windows-client`, Draft PR43. Candidate only.

Changes:
- Propagate capture/ingress faults into the classroom media lifecycle instead of silently losing the original source failure. Enable Media Foundation low-delay encoding for hardware as well as software.
- On ordinary stop, leave the controller alive briefly for receivers to confirm provider retirement and settle their existing reservations; renew only the existing scope during that bounded drain. No new admissions/grants or refunded uncertain liabilities. Distinguish provider departure from an unconfirmed allowance settlement.
- Enable the captured teacher cursor. A click-through, non-activating 40-pixel pale-yellow halo follows it during broadcast and closes on stop/exit. Fill opacity is approximately 19%; its outline is approximately 35%. Actual received WPF screen images show the cursor/halo.
- Remove the manual image-resource picker. Resolve authored relative image paths from the document directory or matching classroom materials. Preserve authored HTML/CSS; Save As establishes the initial directory before resolving files.
- Classroom-scoped SHA-256 upload claims coordinate simultaneous students, with expiring abandoned claims and retryable failures. Verified existing content transfers metadata only. Authorization to retrieve remains separate from declared content reuse. A successful draft/submission retains its resource bindings for later retrieval.

Focused verification: 12 tests pass (`focused-tests.log`), including source-fault handling, viewer settlement before worker teardown and simultaneous automatic image reuse. Instrumented production Classroom/Gateway calls counted 68 image bytes once for two students, zero duplicate image bytes, 43 bytes after replacing one local image and zero upload bytes during local Save As. These are actual application payload counts, not NIC measurements. Native teacher compilation succeeded with zero errors; existing warnings remain.

Actual desktop playback: corrected teacher WPF application (1.1.2) and existing installed student (1.1.1), isolated data directories, real DXGI screen capture, existing mTLS/STCP media ingress and provider RTC receiver. Student status and actual visible WPF playback were observed. First playing at 2026-12-03T14:31:20.263Z; stop began at 14:33:45.266Z: 145.003 seconds. Desktop content and pointer changed during the session. The intentional idle warning subsequently appeared and remained enforced. A later broadcast generation restarted successfully and reached actual playing again.

Final server receipt from that restart: `workerRetired graceful=true retirementUncertain=false`, `S5_FINAL accepted=561 wire_stop=1 protocol_failed=0 control_failed=0`, `controllerFinal ok=true nativeExit=0 workers=0`. No ledger reset or allowance bypass occurred.

Limits: the earlier failure was reproduced as ingress EOF without wire STOP; the original source failure was not observable before fault propagation was corrected. Do not claim that its sole underlying cause was conclusively established. The subsequent 145-second desktop run passed. No reliable end-to-end latency samples were captured, so no average/maximum is claimed. The owner explicitly ended further testing; no additional live cycle, stress campaign or CI was run. No installer/UAC tests were performed.

A diagnostic-only Linux supervisor binary was installed after confirming no active native media processes. Its SHA-256 is `8ec16f490aeaa0eaf2f49a6363d5a13419560458b7925501b9ec4e555792acda`; the original remains at `/opt/uuuclass/private/supervisor-before340`. Source changes only label TLS/header/payload failure points; existing TLS, limits and protocol checks remain intact. No provider credentials, CA, ports, STCP, AppIds, scheduler or usage policies were changed. The new allowance error wording in source has not been deployed to the VPS.

Reproduce the focused checks when needed (do not rerun merely for packaging):
`node --test integration/media/tests/session.test.mjs modules/local-screen-media/tests/adapter.test.mjs native/core/tests/automatic-resources.test.cjs`

Private raw observations and desktop images remain under `D:\UUUClass\.local\section340`; screenshots are excluded from the public PR.

## Final packages

Built once with `native/installer/build-production.ps1 -Version 1.1.2`, using the existing production Ed25519 key and unchanged authorized private runtime bundle. Packaged source is `927f18c4783dfa749f554b89db9f45c13dad62db`. Both role manifests/signatures, bootstrap hashes, component archive hashes and corrected source/assembly content match. Both complete private installers were opened as archives solely to confirm assembly version 1.1.2.0 and the unchanged receiver/SDK bundle bytes. No installer was executed.

Deliverables: `D:\UUUClass-Releases\1.1.2` and `C:\Users\rxy71\Desktop\UUUCLASS-1.1.2-Candidate`. Desktop root contains the two private offline installers; its `AtomGit-Upload` subdirectory contains the nine public assets, excluding restricted runtime bundles. Online installers require the not-yet-published v1.1.2 assets. Existing private teacher deployment configuration is reused. No tag, release, publication or merge.
