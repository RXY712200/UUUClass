# Phase A engineering report — incomplete prototype

Starting revision: 4bee7f51bdc142b611a7c9714a5b038719e68a78.

This branch is a reviewable implementation prototype, not completed Phase A or independent acceptance.

## Reproduction
Windows: install Node.js 24 and npm, run `npm ci`, then `npm run teacher` or `npm run student`. Teacher can open student windows. Electron binaries must be downloaded during setup; classroom operation has no intended external service dependency. `npm test` runs the deterministic domain validation. Data is JSON in Electron's userData directory, written through a temporary file and rename. Keep this directory to preserve history. Production installers are not provided.

## Architecture and actual reuse
Electron hosts independent teacher/student entry points in a single authoritative process. Node domain logic is separate from renderer code. CodeMirror 5.65.21 supplies HTML/XML and CSS editing, syntax highlighting and line numbers from locally installed resources, unchanged. MIT notices are in notices/. Electron 45.5.0 supplies the desktop runtime. No overall project license has been selected. Dependency lockfile pins packages. Distribution must additionally preserve Chromium/Electron bundled third-party notices; this branch is source distribution only.

Classroom domain and UI orchestration were independently implemented because no compatible teaching module has yet been established through a complete source/license comparison. This is a gap against the mandatory reuse investigation, not evidence that reuse is impossible.

## Coverage
| Step | Implemented | Remaining |
|---|---|---|
| A.1 | Local CodeMirror license inspected; Electron dependency audit | Broad candidate/source/license/maintenance comparison incomplete |
| A.2 | Separate editors, embedded CSS, templates, live sandboxed srcdoc preview | Browser security and rendering behavior not executed |
| A.3 | Definitions, publish, drafts, early/deadline submission, immutable snapshots, early close, clock injection | Session restart UX, unsaved failure reporting and full UI validation |
| A.4 | Roster gallery, lazy actual iframe previews, source inspection, code copy for correction | Bounded thumbnail cache/renderer eviction, rendering status/errors and internal correction attribution |
| A.5 | String IDs, text/CSV import, appendable ranges, duplicate rejection, sessions, multiple attendance records, history JSON | Session management UI, attendance closing/detail UI, reconciliation view |
| A.6 | Teacher/student entry points and deterministic domain test | Full desktop/manual/security/offline/gallery validation and runnable artifact |

## Actual evidence
`TEST-RESULTS.txt`: one passing integration test exercises 106 logical sessions, 106 saved answers/submissions, two attendance checks, duplicate roster/session rejection, leading zeros, early submission, duplicate immutable submission, deadline collection, restart, correction source preservation and classroom history. It does not prove 106-device or gallery rendering capacity. The observed run took approximately 0.7 seconds; this is not a controlled performance benchmark. Syntax checks passed for ui.js and domain.cjs. `npm audit` after upgrading Electron to 45.5.0 reported zero vulnerabilities. No manual desktop workflow, screenshot, browser security test, resource benchmark or offline runtime test has been completed.

## Research evidence and limits
GitHub API identified teacher-workbench HEAD 85b48962a107ad54b75cca4d88766748b4188bdc and enumerated app/submission-system containing server.py, courseware.py, enhance.py and public assets. GitHub license classification returned NOASSERTION. The clone stalled; actual source/license inspection is incomplete and no code was copied from that project. CodeMirror's installed source and MIT license are available under node_modules/codemirror; the package supplies the actual editor used. Monaco, LiveCodes and further complete teaching applications still require source investigation. No claim of broad research completion is made.

## Security and persistence limitations
Preview iframe has an empty sandbox and CSP blocking scripts, external resources, forms and base URLs. Parent navigation/popups are denied. Electron uses context isolation, renderer sandbox and no Node integration. IPC denies subframe calls and teacher operations from student windows; student answer maps are filtered. These controls require adversarial browser testing. Student metadata privacy filtering is incomplete (roster/attendance remain visible). Malformed HTML is passed to browser recovery rather than classified as failure. Rendering status UI is missing. Intersection observers clear offscreen preview documents; retained iframe element count is at most the 106-item roster. Runtime memory behavior still requires measurement. JSON writes lack backup recovery/fsync and write on every poll. A restart preserves records but session-token recovery is incomplete. Rejected saves preserve the dirty flag; overlapping asynchronous save races still require validation. Correction copying lacks persisted attribution. Teacher content is plain text in management UI.

## Exclusions
No network transport, media, screen capture, microphone, camera, remote control, grading, cloud integration, discovery, NAT or real-device capacity investigation was implemented. Local student windows share a process and are explicitly labeled as demonstration. No release or main merge is authorized or performed.

This report records substantial remaining work and does not satisfy final Phase A acceptance.


## Continuation checkpoint

Security gateway now projects every student operation through the same whitelist view, omitting other answers, roster, teacher library, session secrets and correction provenance. It rejects unknown roles and identity rebinding. Startup clears transient session presence. Added tests cover these behaviors, unchanged polling/tick write counts and attendance idempotency/closure. Six domain/gateway tests pass locally. Serialized UI saves use edit-generation checks before clearing dirty state; this is not yet desktop race-test evidence. Range generation now uses BigInt. Added selection of saved exercises, attendance/participation details, session release and readable history controls. Correction publishing carries persistent teacher-only source metadata. Windows CI workflow added; execution remains to be inspected. Full Phase A remains incomplete; prior limitations should be read with these repairs applied.

Additional continuation validation: nine local tests pass, including stale draft rejection, unknown-operation nonmutation and backup recovery with preserved corrupt-file evidence. Persistence now flushes temporary-file data before rename and keeps the preceding primary as backup. Failed mutation persistence does not yet roll back in-memory state; this remains a known limitation. Window close releases its local identity. Actual Electron smoke test is now in Windows CI; inspect its result before claiming desktop execution. The earlier Windows domain-only run succeeded: https://github.com/RXY712200/UUUClass/actions/runs/46158733509 .
