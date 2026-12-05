> Current continuation: roadmap section 21.1 / F13–F20 and the subsequent owner-requested editing/interface changes are documented in [A_CORRECTIONS.md](A_CORRECTIONS.md), with current evidence under [evidence/a-stage-120](evidence/a-stage-120/). The report below describes the historical reviewed baseline; its 106-viewer observations are historical facts, not the current capacity limit.

# Phase A continuation engineering report

## Status and revisions

The existing Phase A branch and draft PR #1 are retained. Original repository baseline: `4bee7f51bdc142b611a7c9714a5b038719e68a78`. Continuation baseline: `1d0bbfb1a2af3baf71a3d6ed7095e850a1c986e7`. See Git history for the final revision containing this report. No main merge, tag, release, overall license selection, network transport or media implementation was performed. Independent acceptance is pending. This report does not declare full Phase A acceptance.

## Implemented behavior

Electron provides independently launchable teacher/student roles sharing a local authoritative process. Product interface labels and business errors are Simplified Chinese; engineering documents remain English. CodeMirror provides local HTML/CSS editing, syntax highlighting and line numbers. Browser preview uses an opaque sandbox, no Node integration and restrictive CSP. Malformed HTML is rendered with browser recovery, not automatically reported as failure.

Teacher workflows include creating/ending classrooms, importing digit-string rosters from TXT/CSV, appending BigInt-generated ranges, duplicate/invalid ID rejection, releasing sessions, multiple attendance rounds with closing and detailed attendance-versus-work results, reusable exercise selection/deletion, empty/example templates, publishing timed exercises, early closure, gallery review, correction copies and readable historical submission review.

Student workflows include student-ID/name entry, attendance, exercise/template reception, editing/preview, automatic and manual draft saving, early submission and authoritative deadline collection. Every student IPC operation returns the same explicit projection: own answers only, no roster, other confirmations, sessions, library or source provenance. Windows cannot rebind IDs. Window close releases identity; process restart clears transient presence while retaining classroom records and drafts. Rejoin restores acknowledged work. ID/name matches bind the known roster record; mismatches receive independent persisted unknown identities without blocking participation. Removing an ID with participation records is rejected.

Drafts use monotonically increasing versions. UI saves are serialized and edit generations plus acknowledged content determine whether pending edits may be cleared. Submitted snapshots are immutable; duplicate finalization returns existing data. Deadline collection includes acknowledged drafts only; students without acknowledged content remain missing. Correction publication copies code into a separate exercise and persists teacher-only source references.

Persistence uses JSON with flushed temporary-file writes and rename, one previous-version backup, corrupt-primary preservation/recovery, and in-memory rollback after failed mutation writes. Polling and unchanged deadline ticks perform no file writes. Historical state remains local. Data resides in Electron userData; no private student data is in this repository.

## Findings F01–F12

| Finding | Change and evidence |
|---|---|
| F01 | Unified student gateway projects responses from every permitted operation; negative test checks secret leakage. |
| F02 | Gateway rejects identity rebinding; close releases session; teacher can release conflicting presence. |
| F03 | Restart drops transient sessions; rejoining loads acknowledged drafts; restart test preserves records. |
| F04 | Serialized saves, edit-generation checks, exact-content acknowledgments, draft versions; desktop student controls execute saving and submission. Exhaustive delayed IPC scheduling is not tested. |
| F05 | No-write polling/ticks verified; persistence only on changed commands/deadlines. JSON still rewrites complete history on mutation. |
| F06 | Open/close attendance lifecycle, idempotent confirmations, readable participation results. |
| F07 | Gallery key includes complete exercise/roster state. |
| F08 | Persistent correction source is teacher-only and omitted from every student response. |
| F09 | Exercise selection and deletion controls added. |
| F10 | Range arithmetic uses BigInt; IDs remain strings. |
| F11 | Readable classroom/exercise/submission history controls added. |
| F12 | Actual PNG thumbnails rasterized serially in isolated Electron windows; cache bounded to 106; Windows desktop validates all 106 loaded images. |

## Reuse investigation

`research/ASSESSMENT.md`, license/source snapshots and JSON manifests record fixed revisions. teacher-workbench submission modules, LiveCodes core preview and Popcode PreviewFrame were inspected. Their default late/resubmission policies or script-enabled preview capabilities do not match this phase without substantial changes. Retaining the existing small domain and restrictive preview avoids embedding a second Python service or script-oriented runtime. CodeMirror, Electron and ExcelJS are actual reused components; licenses are preserved under notices. Playwright supplies desktop automation, Prettier source formatting. No project-wide license was assigned.

Additional GitHub searches for attendance management and HTML/CSS playgrounds returned biometric/cloud applications, GPL applications and candidates without identified licenses. These were not copied. This is a bounded investigation, not a complete dependency-license audit of rejected projects. Production binary redistribution still needs Electron/Chromium bundled notices. The delivery includes source, test evidence and a portable development demonstration; the bundle retains runtime-provided license resources.

## Executed validation

Nineteen local domain/gateway/Excel tests pass. Coverage includes 106 logical sessions/submissions, repeated attendance, duplicate roster/session rejection, leading zeros, immutable duplicate submission, authoritative deadlines, restart, correction isolation, unauthorized roles and operations, student response secrecy, unchanged polling write counts, closed attendance rejection, stale drafts, malformed operations, corrupt-storage recovery and failed-write rollback. `TEST-RESULTS.txt` records the actual local run.

Windows CI runs npm ci, tests, syntax checks, dependency audit and an actual Electron/Playwright desktop test. A successful actual-runtime run is https://github.com/RXY712200/UUUClass/actions/runs/46159704310 at `44b0845`. It verified teacher/student operations, script nonexecution, absent native bridge in preview, 106 real loaded PNG thumbnails and application restart. Renderer offline mode is enabled after installation. A later successful run at `3281f0b` additionally uses Chinese student join/attendance/submit controls. CI artifacts and committed evidence include screenshots and process memory snapshots. No human-operated manual classroom session is claimed.

The earlier iframe-gallery run observed 106 items with six active preview documents and substantial memory use. It is preserved as adverse evidence. The raster-gallery run observed 106 loaded thumbnails, zero gallery iframe documents, and summed process working sets of 686188 KiB (about 670 MiB). Summed working sets include shared pages and are not unique physical memory. This is a single Windows runner snapshot after workload, not a guaranteed capacity or peak-memory bound. The later renderer queue allows at most one active raster job and caches at most 106 outputs. Latest-commit CI must be consulted separately from these fixed historical runs.

A previous CI desktop run failed on a detached element during gallery refresh; the test was repaired to wait for all 106 submissions before scrolling/capture. That failure is not hidden or represented as a product capacity pass.

## Reproduction

Windows with Node.js 24 and npm:

```
npm ci
npm test
npm run teacher
npm run student
node desktop-smoke.cjs
```

Open additional student windows from the teacher interface. Create a classroom, generate/import a roster, save it, initiate attendance and publish an exercise. Join with roster IDs, confirm attendance, edit and submit. Inspect gallery items, copy one as correction, end the current exercise and publish the correction. End the classroom and use the history browser. Keep userData to retain records. Desktop test uses temporary synthetic storage and removes it on exit. Setup downloads dependencies; runtime has no external classroom service. Production installers remain excluded.

## Remaining limitations

- UI is functional but basic, and still needs independent usability review. Not every requirement has a separate automated assertion.
- Rejected applications were inspected at selected relevant modules, not exhaustively audited across every transitive dependency. The separate Android attendance source inspection and rejection rationale are recorded in research/ASSESSMENT.md.
- JSON storage rewrites growing history on mutations; no large multi-semester performance test or retention/export UI is provided.
- Backup recovery restores the previous valid version; it cannot reconstruct writes never durably acknowledged. Power-loss behavior beyond fsync/rename is not independently fault-injected.
- Delayed IPC race permutations, forced renderer crashes, extremely pathological CSS/resource exhaustion and comprehensive preview escape testing remain unexecuted.
- Thumbnail diagnostics report rendering completion/failure, not HTML validity or grading. External resources and scripts are intentionally unavailable.
- Unsaved edits at an exercise transition are retained in per-window temporary storage and reported as not submitted; no pending-edit recovery browser is provided.
- Initial runtime/package download attempts stalled or produced incomplete package extraction. Legitimate Electron installation subsequently completed locally; Playwright extraction was repaired with npm registry tarballs. Actual local desktop and portable-executable tests subsequently passed, as well as Windows CI.
- No production installer, real cross-device communication, network capacity, campus investigation, media, audio, camera, screen capture, remote control or automatic grading is included.

This implementation and its test report require independent review; they are not independent acceptance and do not eliminate the remaining validation/research gaps.

## Product presentation and portable demonstration

Product UI is Simplified Chinese. The rendering status label is simply “网页缩略图已渲染”, without the HTML recovery qualifier. App window defaults to 1440×900 (16:10); preview and actual 320×180 thumbnails use 16:9 landscape. Desktop evidence uses viewport screenshots, not vertical full-page captures. Browser HTML recovery remains enabled internally.

Windows CI builds a bundled-runtime portable demonstration (`UUUCLASS-Windows-local-demo` artifact). It includes teacher.cmd/student.cmd launchers, application source, local CodeMirror and runtime license resources. No compiler, npm or Node installation is needed to run that downloaded bundle. A separate portable-smoke.cjs launches the bundled executable to verify it independently of the development entry point; check its exact CI result. This artifact is a demonstration, not a production installer or release.

Latest continuation repairs include queued explicit submission while autosave is active, rejection of obsolete polling responses, and protection against a revoked old window disconnecting a replacement session. The new old-window replacement regression test passes locally. The redesigned UI uses independently authored desktop.css; source references are documented in research/VISUAL-DIRECTION.md. Windows validation at 5b49440 succeeded, including desktop execution, 106 raster thumbnails, restart and portable-executable launch: https://github.com/RXY712200/UUUClass/actions/runs/46161064009 .

## Owner update: Excel names and unmatched identities

The latest owner requirement replaces the earlier ID-only/deny-unlisted policy. Teacher imports a headerless .xlsx: column A is the student-ID string and column B the corresponding name, starting at row 1. ExcelJS 4.4.0 (MIT) is reused for parsing. Leading zeros stored as text or zero-number formatting are preserved. Unsafe numeric IDs are rejected rather than guessed; formulas are not evaluated. Missing cells remain explicit null values and teacher labels show unknown ID/name. Empty rows are skipped. First worksheet is used. Legacy .xls requires conversion to .xlsx.

Student entry supplies ID and name for matching, not password authentication. Exact matches bind known records. Missing/unmatched information creates a stable independent “未知1号”, “未知2号” record with claimed ID/name and creation timestamp. Such students can confirm attendance, edit and submit normally. Their work is kept under their unknown record, never silently attributed to a known student. Unmatched identities remain separate from the imported roster, persist through restart, and are visible in the teacher gallery/history. No password system or examination-grade identity verification is included. A new unmatched entrant receives a fresh record; self-reported claims alone never grant access to an older unknown record. Teacher reconciliation/merging remains a future operation; existing records are preserved.

ExcelJS's UUID dependency is overridden to 11.1.1: the used v4 API is compatible, and this removes the reported UUID buffer-bounds advisory. Read/write/import regression tests and npm audit passed with this override. Dependency notices/inventory were expanded. Portable packaging includes Excel parsing dependencies and verifies import in the bundled executable.

Final owner-policy clarification: name/ID matching is record association, not an entry gate. Missing or mismatched claims are admitted as numbered unknowns. No unknown submission is discarded or silently moved to a known student's record. These unknown records retain claimed information, timestamps, attendance and submissions for later teacher reconciliation. Current tests include independent unknown allocation even when window tokens collide. The original handoff file remains unchanged; this dated owner clarification supersedes conflicting older policy statements.

## A.1–A.6 coverage status

| Step | Implemented deliverable | Evidence and limits |
|---|---|---|
| A.1 | Pinned source/license comparison of four applications; Electron, CodeMirror and ExcelJS integration; dependency notices | research/ASSESSMENT.md, notices/DEPENDENCIES.json; bounded comparison, no license assigned to UUUCLASS |
| A.2 | Local separate editors, templates, HTML/CSS preview with sandbox/CSP | Actual desktop preview tests; adversarial script/native-bridge assertions; pathological-resource testing remains limited |
| A.3 | Library, publication, authoritative deadline/early closure, versioned drafts, immutable submission | Domain tests plus actual teacher/student control workflow, save/edit race and restart |
| A.4 | Real 16:9 PNG thumbnails, serialized rendering, source/full preview, correction provenance | 106 loaded-image desktop assertion and resource snapshots; no grading |
| A.5 | Headerless ID/name Excel import, unknown participants, attendance, sessions, persistence and readable history | Excel and identity regression tests; later manual unknown-record reconciliation/merging is deferred |
| A.6 | Chinese local teacher/student interfaces, Windows CI, bundled-runtime portable demo | Desktop and portable launch/import tests, screenshots, recorded limitations; no network/device-capacity claim or independent acceptance |

Latest local execution against 692fb74 and portable import verification with 970e793 both passed; evidence/final-local records scope and stdout. The named and unmatched workflows were exercised in actual windows, not only domain simulations. The latest dependency audit reports zero vulnerabilities with the pinned UUID override. The teacher roster preview has a bounded scrolling height so a 106-name import does not push teaching controls out of reach.
