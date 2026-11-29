# Phase A corrections — roadmap section 21.1

Continues `phase-a/local-teaching` / draft PR #1 from the reviewed baseline
`021f0e2d69b41d6800cd02068f0dd4a0f8d96c12`. The worktree was clean before work.
Assignment: PROJECT_ROADMAP.md at `306d846973b521f423c55f8439feb61629bc66ee`,
sections 10 and 21.1. Existing implementation and reviewed historical evidence
are retained. The final committed head is recorded in PR #1 and the completion
report; this document belongs to that source revision.

This remains one teaching authority. No cloud/RTC service, P2P integration,
deployment, merge, tag or release is implemented here. The C.1 classroom
transport is integrated only on the stacked `integration/a-c1-transport` branch
described below; P2P branches and PRs #2/#4/#6 remain deferred under the
server-first release plan.

## C.1 integration branch delta

`integration/a-c1-transport` (stacked on this A candidate at `1442672`, targeting
this branch, not `main`) connects the same teaching authority to the existing
classroom transport module. It reuses the A domain/gateway and the C.1 donor
(`f1277e2`) without a second classroom, roster or store:

- `integration/authority.mjs` maps `Gateway.admit` / `Classroom.act` /
  `Gateway.studentView` and domain removal events onto the transport authority
  contract. The teacher process owns every seat, exercise, draft, submission and
  receipt; the student process has no local classroom.
- `integration/teacher-host.mjs` serves the transport on loopback HTTP for tests
  or HTTPS for the production direction; `integration/student-client.mjs`
  forwards the unchanged renderer IPC over the transport with file-backed
  credential and pending stores.
- The domain adds a monotonic `revision`, bounded durable mutation receipts
  written in the same atomic save as the mutation, change/removal observers, and
  a durable presence response. `Gateway.admit` is shared by local windows and
  the transport.
- One donor delta: `present` is an allowed student transport operation because
  the A authority owns full-room seat confirmation. No teacher operation is
  exposed.
- New evidence: `c1-integration.test.mjs` (11 loopback tests: privacy, teacher
  denial, resume, revocation, lost mutation ACK, lost join ACK, restart
  durability, 120 clients + 121st, classroom switch, concurrent admission, TLS)
  and `desktop-transport-smoke.cjs` (two real Electron processes). See
  `integration/README.md` for the architecture, commands and limitations.

### C.2 server-route join delta

`docs/C2-JOIN.md` records the C.2 join path added on the same branch:

- Teacher-generated join bundle (HTTPS relay endpoint, classroom, teacher
  certificate and pinned SHA-256 fingerprint); student import validates the
  fingerprint, endpoint, classroom and expiry and pins the certificate as the
  only trusted CA. No trust-on-first-use; normal joining needs no terminal.
- Smallest deployable outbound relay design documented with pinned frp v0.72.0
  (Apache-2.0); no binary downloaded, bundled or deployed. The local proof uses
  a fixture reverse-tunnel relay with the same topology, and the teacher listens
  only on loopback.
- Admission retry secrets are persistent, high-entropy and claim-bound; session
  ownership is socket-bound; receipts are deduplicated before the revision gate,
  atomically stored, per-identity/global bounded with an explicit horizon and
  fail closed; reconnects get a new epoch and resync cannot report ready on a
  stale connection; client stores are scoped, never silently evicted and preserve
  corrupt files; remote save hints ride the bounded state poll; TLS overrides are
  refused.
- New evidence: `c2-join.test.mjs` (join bundle pinning, relay join/TLS,
  interruption/reconnect, unregistered route and wrong identity refusal, claim
  conflicts, socket ownership, receipt retention/fail-closed, activity hints,
  scoped stores) and the relay-based two-process Electron smoke.

### C.2 correctness closure delta (roadmap section 52.1)

- Mutation identity is per logical intent (random per user action, persisted
  before send), not a payload hash; distinct same-payload actions stay distinct
  and retries reuse the stored envelope.
- Operation-aware receipt retention: newest 16 draft receipts per identity with
  the draft version guard fencing older retries; 30-minute horizon and a
  64-receipt cap for immutable/idempotent submit/confirm/present; the 6000
  global bound fails closed instead of evicting unexpired receipts; duplicates
  report the historical commit revision.
- Pending operations carry an attempt time and a 30-minute horizon; every
  authenticated resume reconciles them with post-await epoch/session fencing,
  expires past-horizon entries into a visible unresolved list and records
  definite rejections instead of silently dropping work; stores are scoped by
  teacher fingerprint + classroom so a route refresh preserves recovery.
- Ownership: the transport's lost-socket cleanup passes the socket id and the
  authority fences release by owner; authenticated resume may replace a
  connected session, roster-claim joins cannot.
- Teacher-issued scoped join capabilities (classroom + route + expiry, hashed at
  rest, revoked on classroom end) are enforced for normal joins; resume is
  exempt. The join-bundle fingerprint is documented as internal consistency only;
  authenticity comes from the out-of-band channel and is stated in the UI.
- New evidence: `c2-closure.test.mjs` (6 tests, including the 120×25 autosave
  workload and capability enforcement).

### C.2 data-safety closure delta (roadmap section 60.1)

- Durable teacher-side `identityRef` (HMAC with a persisted classroom salt) binds
  pending/unresolved work to the authenticated student across sessions,
  restarts and route refreshes; another identity on the same device is quarantined
  and never replayed; legacy unbound entries are quarantined.
- Expired, rejected and quarantined operations are archived with their full
  immutable envelope in a bounded durable archive (fail-closed when full) and can
  be viewed, copied or explicitly dismissed in the student app; nothing is
  auto-replayed past the retry horizon or silently deleted.
- Network drafts/submits require a positive version so draft-receipt compaction is
  always fenced by the domain version guard; the local/legacy path is unchanged.
  Repeated submits of an immutable snapshot report `immutable: true` without
  fabricating a receipt; deduplication precedes the version/revision gates.
- Command/reconcile and proxy recovery are fenced by exact
  connection/socket/session/identity scope across awaits.
- New evidence: `c2-datasafety.test.mjs` (5 tests) plus the retained 3000-commit
  workload proof.

## Corrections

| Finding | Delivered behavior | Evidence |
| --- | --- | --- |
| F13 | 120 active known/unknown sessions share one capacity limit. History does not consume seats. Repeated joins are idempotent. Full admission can reclaim eligible unknown sessions, with current-session rechecks, protection for pending saves/submissions and atomic rollback if persistence fails. Known participants are never automatically evicted. | `sessions.test.cjs`: known/unknown/mixed capacity, excess rejection, presence response, protection, concurrent arrivals, replacement and failed-write rollback. |
| F14 | Every student command/view validates current classroom and session binding. Revoked windows lose private work access. Closing an old window cannot release a replacement. Released and pre-restart session tokens are fenced; rejoining rotates reused tokens. | `security.test.cjs`, `sessions.test.cjs`; actual desktop reload and restart. |
| F15 | Current roster, historical unknown records, active known/unknown sessions, total and remaining capacity are independent. Student management includes unknown records and supports generation-scoped manual release. Attendance rounds retain an explicit participant denominator. | Member dialog, current desktop screenshots and session tests. |
| F16 | Replacing a roster replaces its current name map. Participation identity snapshots preserve historical attribution. Text/long IDs and leading zeros remain strings; unsafe numeric XLSX IDs remain rejected. | Roster/history tests and actual portable XLSX import. |
| F17 | Blank/built-in/ordinary-new/classroom changes clear correction provenance; library loading restores its own source. The authority accepts only real immutable submission references, including protection against inherited-property fake keys. Student responses omit provenance. | Source validation tests and actual desktop reset workflow. |
| F18 | Immutable submission keys share an exact pending Promise. Rendering reuses one isolated window, clears its document afterward, and remains serial. Pending work is capped at 240, cache at 120, render time at 10 seconds. Timeout/failure clears pending work and destroys the failed renderer; shutdown destroys the reusable window. | Thumbnail tests and actual Electron 120-submission/120-thumbnail run. |
| F19 | Teacher state exposes backup recovery; the UI gives a persistent Chinese warning that recent records may be missing. Corrupt-primary evidence is retained. | Actual desktop corruption/relaunch test. |
| F20 | App-managed 256-bit opaque credentials recover unknown records across restart; only their hashes are stored in teaching state. Claims alone never select an old unknown record. Credentials are classroom scoped, duplicate active recovery is rejected even with the same supplied token, and revocation/full-room limits apply. | Credential tests, reload/crash tests and actual desktop recovery. |

Unknown admission uses configurable authority defaults: five minutes of inactivity
and a 15-second presence opportunity for a connected candidate. Liveness polling
is not meaningful activity. Editing, saving, submitting, attendance and explicit
presence responses are activity. Among eligible unknown sessions, stale/disconnected
seats precede never-active seats and other inactive seats, ordered by inactivity.
A waiting confirmation holds no transaction. The next admission revalidates state
before removal and replacement. Windows closing normally release their seat
immediately. These are local session semantics, not a physical-person identity
or network-presence guarantee.

`classroom.events` retains durable removal records with a unique event ID,
classroom ID, opaque media participant ID, session generation, reason and time.
`recordId` is private teaching bookkeeping; a future adapter must not forward it
as a media identity. A future transport/media adapter can consume the durable
records without becoming a second admission authority. Delivery/acknowledgment to
that adapter is deliberately not implemented in this A task.

## Requested teaching interface and editing behavior

- Native window menus and titles are Chinese. Excel import and format instructions
  live in the top Classroom menu / import dialog. There is no permanent Excel or
  names block in the left sidebar. A student-status dialog shows roster totals,
  active known/unknown sessions, ever-joined records, named attendance/submission
  rows and manual seat release.
- The supplied `#C9E4D0`, `#CEF7A0`, `#94B8CB` palette is used as small accents,
  not full-page color fills. Editor and preview remain white for readability.
- Students author complete HTML, including doctype/head/meta/body. Teachers choose
  blank, the supplied complete-document skeleton or their own editable template;
  custom templates can be saved in the existing library. Stored/submitted source
  is not normalized or rewritten by preview rendering.
- Internal CSS is the default single-editor view. Round radio options select
  internal CSS or an independent CSS file. Teachers can permit choice or lock
  either method. Locked policy is enforced in the authority using parse5, not
  merely by hiding controls. Forced modes reject conflicting style tags,
  inline style attributes or stylesheet links as appropriate.
- An independent CSS file must be named. The virtual file is loaded only when
  authored HTML contains a matching stylesheet reference. Missing/mismatched
  references do not implicitly load the CSS. No real filesystem or remote URL
  is exposed. Nonempty independent CSS cannot be hidden by switching back to
  internal mode; the contents and filename remain intact.
- Student preview starts collapsed and is controlled by a slider switch. Expanding
  restores code/preview side by side; collapsing frees the code area and pauses
  preview rendering. A fresh sandboxed iframe is mounted when reopening, avoiding
  the observed blank painted document after restoring a hidden preview. The
  desktop test checks actual native pixels after opening and after further edits,
  in addition to DOM state. Teacher preview remains available.
- Saves freeze classroom, identity, session, exercise, version, CSS mode and
  filename. Queued submissions cannot target a new exercise or replacement
  identity. Deadline collection uses acknowledged content only; unsynchronized
  work is explicitly identified and retained locally in the current window.

The student-uploaded screenshot proposal is not substituted for authoritative
rendering. A screenshot could differ from the submitted source. The existing
teacher renderer was optimized by removing per-thumbnail window startup; it
continues to render the immutable submitted code.

## Reuse and dependencies

Existing Electron, CodeMirror and ExcelJS paths remain. Shared `preview.js` uses
the browser's DOMParser for full-document preview and named virtual stylesheets.
`css-policy.cjs` uses **parse5 8.1.1 (MIT)** for authority-side HTML inspection;
its locked transitive dependency **entities 9.0.0 is BSD-2-Clause**. Package
versions/integrities are in `package-lock.json`; copyright/license texts and the
dependency inventory are retained under `notices/`. No project-wide license was
selected or changed. No second HTML parser or teaching authority was written.

Legacy immutable submissions retain their previous CSS-rendering behavior;
new named-file submissions require the explicit authored reference.

## Continuation window corrections (roadmap sections 29.1/29.2)

This window continued PR #1 from `8622dcdcd74145a4a063ad1fa0a9aea11a290358`
in a separate checkout. Section 29.2 narrows the acceptance scope to functional
implementation, source review and automated functional tests; visual design,
screenshot assessment and page-appearance review are handed to the owner.

| Finding | Delivered behavior | Evidence |
| --- | --- | --- |
| A matched roster identity could fall through to a new unknown record | `gateway.cjs` binds a successful roster match (same ID and same roster name) to the roster identity even when the seat is already held. The authority then rejects the duplicate session instead of creating a second, unattached unknown record with a fresh number. Name mismatch and missing names still admit an independent unknown record. | `roster.test.cjs`: "a matched roster identity is never converted into an unknown record by a held seat" (duplicate rejected, no extra seat/record, mismatch still unknown, release then rejoin succeeds). |
| Teacher-only `student` IPC had no main-frame check | Opening a student window now requires the main frame of a teacher window, matching the existing `command`, `import-roster` and `thumbnail` handlers. | `main.cjs` IPC guard; renderer iframes never receive the preload bridge. |

The previously listed F13–F20 behavior is unchanged by this window.

## Section 32.2 — historical review, correction copy and review diagnostics

The remaining PROJECT_HANDOFF §3.4 gap was that historical review loaded only
HTML/CSS and had no correction copy, so arbitrary immutable submissions could
not be reviewed or reused with their named-CSS metadata.

| Finding | Delivered behavior | Evidence |
| --- | --- | --- |
| Historical review lost named-CSS metadata | Current and historical review share `reviewSubmission`: HTML, CSS, CSS filename, external/internal radio, legacy rendering flag, teacher CSS policy and the reviewed exercise title are all restored from the immutable snapshot. A stale correction source is cleared. | `desktop-review-smoke.cjs`; `review.test.cjs` |
| Historical submissions had no correction copy | The history browser offers 复制为纠错练习 for every historical submission next to 批阅. Copying sets `correctionSource` to the exact classroom/exercise/student reference, preserves HTML/CSS/filename and defaults the CSS policy to the submission's own mode (source policy for legacy snapshots). Existing publication, deadline and immutability rules are unchanged; the authority still validates that the source is a real immutable submission. | `desktop-review-smoke.cjs`; `review.test.cjs` |
| No review diagnostics for validation/render/load issues | A teacher-only `review` IPC handler calls `review.cjs`, which uses the existing parse5 parser and the preview's named-stylesheet rules to report: HTML parse recovery (warning, explicitly not a rendering failure), missing/unmatched named CSS references, remote stylesheet blocking, unused internal-mode CSS, legacy CSS injection (info) and unreadable snapshots (error). The review panel distinguishes 问题 (error), 提示 (warning) and 说明 (info). A preview `error` event is the only render/load failure signal. | `review.test.cjs`; `desktop-review-smoke.cjs` |
| Anonymity and provenance | Students never receive `source`, source classroom IDs or source names; teacher state retains the exact provenance. Source snapshots are immutable and are not modified by publication. | `review.test.cjs` |

Diagnostics deliberately do not execute student scripts, do not read the
sandboxed preview document (cross-origin), do not grade pages and do not invent
runtime errors. The panel states these limits. HTML parse warnings are never
reported as page failures.

## Deferred visual verification and CI gating

Section 29.2 defers the native-capture failure at
`desktop-editing-smoke.cjs:103` (`webContents.capturePage` → `UnknownVizError`) to
owner-side visual verification. The functional assertions were not removed or
weakened:

- `desktop-editing-smoke.cjs --functional-only` runs every editing, template,
  CSS-policy, naming and reference assertion, including the sandboxed preview
  DOM/computed-style checks, and prints `"visualCapture": "deferred"`.
- `node desktop-editing-smoke.cjs` remains the unmodified full run with both
  native `capturePage` pixel assertions. CI executes it as a separate
  non-gating step ("Deferred native-pixel visual capture") and records its
  outcome in the job summary.
- The functional editing step is a blocking CI gate; packaging steps now run
  only after the functional suite passes.

Functional and visual results must be reported separately. No claim is made
that native-pixel rendering or the previous full CI gate passed.

## Section 105.1 — ordinary local source files and teacher statistics (D1 task)

- Student editor: explicit Open / Save / Save As for local HTML/CSS with
  Ctrl+S, ordinary dirty state, Save / Don't Save / Cancel when replacing or
  closing a dirty document, and separate HTML + sibling CSS files that follow
  the existing internal/external CSS modes. Preview stays in-memory; there is no
  autosave or recovery archive.
- Class end keeps the question and editor buffer available for local editing;
  submission to the ended exercise is rejected and the existing timed collection
  still records in-class work. The remote draft/submit buttons are disabled,
  while manual local save stays available.
- Teacher statistics files: readable JSON built from the unified member view
  (known/numbered-unknown identities, recorded status, attendance, exercise/
  submission, manual and automatic check counts). A temp snapshot is written
  every 10 minutes while a class is active; at most three are kept and the
  oldest is removed only after a fourth successful write. Manual saves are never
  rotated. End-class and teacher-window close offer an optional save; the "统计"
  menu can save manually or open a historical record read-only without creating a
  classroom or connecting any network.
- Tests: `local-source.test.cjs`, `statistics.test.cjs`, `end-class.test.cjs`
  (real temporary files, deterministic 10-minute rotation, offline historical
  read, end-class rejection). GUI window behavior is source-evidenced only in
  this environment (host Electron cannot start).
- §108.1 corrections: the shared `button` helper returns the created element (no
  student startup TypeError); the pure dirty-state helper lives in
  `local-document.cjs` and is used by the renderer, including never-saved
  documents, CSS mode/name changes, a fresh baseline and cleared save target on
  each genuine exercise, and standalone HTML/CSS opening without stale CSS; the
  editor stays editable after class end or identity loss while network
  draft/submit are recomputed every state update and a per-exercise optional
  save bar is offered; the 10-minute snapshot scheduler is wired into the
  existing 500 ms tick (retry bounded, no writes after end, errors throttled);
  statistics counts only participant exercise rounds and the history viewer shows
  Chinese status plus manual/automatic/total checks; the teacher close prompt
  honors Cancel; the exact desktop menu expectation now includes "统计".
- §111.2 corrections: internal-CSS documents save as a single HTML file (the
  CSS already lives in the HTML `<style>`), so reopening never invents or loses
  internal CSS; external documents keep a real sibling stylesheet linked from the
  HTML, and an unreferenced sibling file is not loaded on open. Teacher prompt
  bookkeeping is a small tested helper: Cancel, a cancelled save dialog or a
  failed save leave the prompt available for a later normal close, while a
  saved/skipped decision is remembered per classroom. The close guard no longer
  skips an ended class whose optional end save was cancelled or failed.
- §112.1 correction: the renderer converts its document state through the
  tested `localSavePayload` (cssMode/cssFilename) before calling
  saveLocalSource/SaveAs, so external saves actually write the linked sibling
  CSS; internal mode stays one HTML file.

## Validation and reproducibility

Current evidence is under `evidence/a-stage-120/`. Reviewed older evidence under
`evidence/final-local/` remains historical and is not renamed from 106 to 120.

- `npm test`: 42 tests passed; the current unit suite covers domain, roster, gateway privacy and roster matching, sessions,
  policy enforcement, credentials, persistence, bounded thumbnail work, review diagnostics and historical correction provenance.
- `node desktop-smoke.cjs`: real offline Electron teacher/student flow, headerless
  XLSX import, immutable work, preview isolation, correction publication, 120
  authoritative submissions and 120 actual 320x180 rendered thumbnails, restart.
- `node desktop-recovery-smoke.cjs`: Chinese native menus/title, import/member
  dialogs, unknown resume, same-window reload, delayed draft/queued submission
  across exercise change, read-only access to retained unsent code, correction reset and corrupt-file recovery warning.
- `node desktop-review-smoke.cjs`: historical review of current and past
  submissions with named CSS/filename/legacy metadata, review diagnostics for a
  missing named reference, legacy CSS rendering, historical correction copy with
  exact provenance, publication of the copied snapshot, and student anonymity.
- `node desktop-editing-smoke.cjs --functional-only`: complete/blank/custom starting
  content, default single editor, collapsed preview switch, live sandboxed preview
  updates (computed style), round CSS choices, naming/reference behavior, nonempty
  CSS protection, teacher-enforced styles and unchanged submitted source.
- `node desktop-editing-smoke.cjs`: the same functional run plus the deferred native
  painted-pixel capture of the student preview.
- `node build-demo.cjs` and `node portable-smoke.cjs`: Windows portable build,
  bundled Chinese UI launch and XLSX import without a separately installed Node.
- `npm audit --audit-level=high`: dependency audit; result is in `audit.log`.

Exact-head CI for `efea30e5d8784401156a8db6e2f33aae27bf61ae`: Windows validation run
[46213412341](https://github.com/RXY712200/UUUClass/actions/runs/46213412341),
job `validate` success in 1m56s. `npm ci`, `npm test`, syntax checks, `npm audit`,
the 120-session desktop flow, the recovery/session-fencing flow, the functional
editing gate, packaging and the portable smoke all passed. The deferred visual
step still fails with `UnknownVizError` at the native `capturePage` call; its
outcome is recorded as `failure` in the job summary and is not counted as a pass.
Local evidence for this window (unit/audit logs, environment, CI record) is under
`evidence/a-stage-29/`.

Exact-head CI for `44316dedd25682ed6d2cf8c0fe05d3c7cdf74e8b` (section 32.2
functional closure): Windows validation run
[46215031218](https://github.com/RXY712200/UUUClass/actions/runs/46215031218),
job `validate` success. `npm ci`, 42 unit tests, syntax checks (including
`review.cjs`), `npm audit`, the 120-session desktop flow, recovery/fencing, the
historical-review smoke, the functional editing gate, packaging and the portable
smoke all passed. The deferred visual step again failed with `UnknownVizError`
and is recorded as such. Evidence for this window is under
`evidence/a-stage-32/`.

CI status must be read from the exact pushed commit's run; local results or the
old reviewed run are not a claim that a new CI run passed.

## Limits and acceptance boundary

The 120-session tests are logical local sessions; the desktop gallery injects
120 submissions through the authorized teacher API. This is not 120 independent
networked computers. There is no server-media, RTC, cross-device classroom
transport or cloud deployment in this branch. The portable build is a local
demonstration, not the final installer or a stable server-mode release.

Resume credentials represent possession on the local app profile, not exam-grade
identity. Unsynchronized work retained in sessionStorage belongs to the current
window and does not become an acknowledged submission or a promise of crash
recovery. JSON persistence still rewrites the classroom history on mutations;
no-write polling and the tested 120-session workload do not prove arbitrary
history size or power-loss durability. Student-provided scripts remain disabled
in preview. The virtual external CSS feature currently represents one named
CSS file per answer, not an unrestricted filesystem.

The A correction candidate still requires independent review and owner
acceptance. Draft PR #1 is left unmerged. Deferred P2P candidates and their
success/failure evidence are unchanged.

Section 29.2 acceptance boundary for this continuation: automated functional
gates pass on the recorded head, and native-pixel/visual verification is deferred
to the owner. The Electron GUI could not be started in this implementation
window at all (a minimal Electron app crashes with 0xc0000005 before
`app.whenReady`, independently of this repository), so the three desktop flows
were executed by Windows CI rather than locally; see `evidence/a-stage-29/`. The
teacher history browser lists past submissions for review and correction copying
only for the current exercise; copying an arbitrary historical submission into a
new correction exercise is not implemented. Student HTML has no separate
error-report surface; the sandboxed preview is the render result.
