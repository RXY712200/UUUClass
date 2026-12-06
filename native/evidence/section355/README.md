# Section 355 — eight scoped product corrections

Base: bb9e9fe535429a07b41e1aa0625c3a06e166cde2. Branch: integration/native-windows-client. PR43.

1. Local Save/Save As operations bypass the classroom business queue. Existing path selection, CSS overwrite confirmation, resource handling and real file writes remain. The native stdout UI-request handler already dispatches asynchronously.
2. Publication validates authored HTML only for custom templates. Resource preparation uses the effective blank/built-in template rather than unused editor HTML/images.
3. Administrator logical-operation IDs are separate from media grant retry IDs. Success/definitive refusal ends the administrator intent; uncertain outcomes retain its ID. Each durable administrator receipt stores its own audit outcome, so replay does not report an unrelated later correction. Persistence uncertainty remains COMMIT_UNCONFIRMED.
4. Member-window submission statistics use the authorized classroom's actual latest exercise and participant list, keeping actual work and corrected submission records separate.
5. Both native join entry points allow an empty student ID and reuse existing unknown identity admission.
6. Media demand/release/status and timely attendance/presence responses use the existing direct authenticated transport path, retaining server-side authorization, deadlines and durable mutation receipts. Existing homework backlog/archive is preserved.
7. Stale update pending state is reconciled using helper/installer processes, the existing component lock, Inno setup mutexes and MSI execution mutex. The handoff records the actual installer PID. An inactive interrupted attempt becomes failed/retryable; active installation remains pending. Startup of the preserved old version cannot mark the newer target successful or erase its failure suppression. Both update checks and the Install UI use this reconciliation. Signature/version verification and rollback remain intact.
8. Each newly loaded exercise immediately requests its local Save As location. Successful writes establish its path; the existing editing debounce writes subsequent HTML/CSS/resources there. Submission starts local persistence independently of the network submission and reports unsaved local content honestly. No chosen path, cancellation or disk failure blocks network collection. Existing Save/Save As buttons provide retry; local writes are serialized and late results cannot attach an old exercise's path to another exercise.

## Focused evidence

`native/core/node.exe --test section355.test.mjs` — **3 passed, 0 failed**, final log `focused-tests.log`:
- Actual HTTPS/TLS student proxy/teacher transport: administrator A→B→A; replay returns the original audit after an intervening correction; wrong-password/revocation/conflict checks; missing-ID independent unknown admission; a full homework backlog plus archive-full flag does not block media/attendance/check/presence, and the backlog remains intact.
- Actual native student core process over stdio and the same TLS authority: leave Save As and CSS overwrite UI requests unanswered, complete attendance/submission meanwhile, then answer the requests and verify actual HTML/CSS files and latest-content overwrite. UI answers are simulated; no interactive Windows dialog acceptance is claimed.
- Interrupted update state becomes retryable only after inactivity; active installer process/probe preserves pending. Blank/built-in resource publication uses the expected actual source.

`update-mutex-probe.log` — actual local PowerShell read-only named-mutex probe returns inactive for a non-installing fixture role. No installer launched.

`native-build.log` — Release student WPF/shared source compiled, **0 errors, 24 existing warnings**. `handoff-build.log` — existing .NET Framework update helper compiled successfully. No installer package built.

The assertions initially required fixture corrections (unknown IDs use null, valid presence needs a challenge, consecutive publications require ending the previous exercise); final focused log records the corrected practical checks. No full audit, full test suite, CI, live RTC/VPS changes, UAC tests, packaging, publication or merge. Existing stopped Section 352 records remain untouched. Interactive new-exercise/save dialogs and interrupted real-installation acceptance remain unperformed.
