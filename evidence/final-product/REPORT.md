# Final product candidate composition — D1/D2 unified

- Branch: `integration/final-product-candidate`
- Parents: PR28 `58d08fa2984d9426249285796d851a2bf9b67167`;
  PR26 `39c5b2db640a86514c63203f6914e31eab50a678`
- Merge was a clean three-way merge; no textual conflict. D1 retained shared
  product/staging/role contract; D2 retained packaging, updater, signing/AtomGit
  checks and dedicated workflow. Manual D1 integration: packaged-entry lock
  ownership, actual updater menu item when `__uuuclassUpdates` exists, standalone
  informational fallback.
- No donor heads or main changed; no force push.

## Requirement → user action → runtime evidence

| Requirement | User action | Runtime evidence | Status |
|---|---|---|---|
| Teacher/student role launch and isolation | `teacher.cmd` / `student.cmd` | Actual Electron: teacher menu includes Settings; student excludes it; role userData isolated | Actual local proof |
| Ordinary role About | Help → About | Actual menu item opened teacher/student About with version | Actual local proof |
| Student local maintenance | About + hidden QUIVELD | Actual dialog; unprovisioned verifier reports unavailable; scrypt auth path exists | Actual local proof / external verifier |
| Teacher maintenance not exposed | ordinary teacher UI | No teacher maintenance button/menu/password | Actual local proof |
| Server profile import | Settings → 服务器配置 → choose file | Bounded main-owned chooser, preview, merge default, explicit replace, strict schema, no secrets/public refs | Source + unit tests |
| Selected profile bootstrap | select/restart | endpoint/port/route, relay config/TLS refs applied before transport; imported frpc executable is not auto-executed | Source + tests; live VPS external |
| Classroom create/join/local editor | normal teaching UI | Staged main/preload both roles pass; actual local GUI opens usable workbench | Actual local proof |
| Statistics/save/dirty close | end class/window close | Statistics prompt path retained; student dirty close dialog retained; update prepareQuit currently refuses/dirty prompt is not fully integrated | Partial local |
| Update check | Help → Check Updates | Standalone app truthful no-controller notice; packaged entry creates one D2 lifecycle and D1 menu uses it | Standalone actual; packaged fixture |
| Update reservation | manual packaged update | Held after successful prepare until terminal release; failed/cancel releases; teacher create/student join/import-join blocked | Unit tests |
| Signing/AtomGit/stream bounds | packaged update | D2 donor retained; 27 focused updater tests | Offline fixture |
| Live RTC/media | broadcast | Formal backend remains fail-closed; no provider adapter implemented | External/provider gate |

## Verification gate

- D1 focused `server-profiles + update-hooks + composition`: 12/12.
- D2 updater `update-lifecycle + update-gate + entry + integration`: 27/27.
- Actual staged both-role main/preload: 1/1.
- Python S5: 38 discovered, 36 passed, 2 platform skips.
- S6 policy: 4/4.
- JS grants/allowance: 24/24.
- Raw logs: `evidence/final-product/`.

## Conflicts / reservations

No merge conflict. Existing D2 evidence logs contain trailing whitespace and were
preserved verbatim rather than rewritten.

Remaining concrete defects/limits:
- Packaged update runtime was not executed; UI/helper/state transitions are
  fixture-tested only. No installer build/run or signed update.
- Dirty editor Save/Don't Save/Cancel is implemented for normal close, not fully
  integrated into update handoff; a dirty editor should block or be saved before
  update preparation.
- Student local maintenance verifier is not provisioned; no local mutation
  operations are granted.
- Formal live media adapter/provider issuance/removal, VPS endpoint/trust,
  AppId/provider pool, allowance and rights remain external.
- Imported `frpcPath` is stored/displayed as a protected reference but not
  auto-executed; operator must explicitly supply/verify the executable via CLI.


## §152.1 private trial readiness

- Clean portable Windows x64 trial zip:
  `C:\Users\rxy71\.uuuclass\UUUCLASS-private-trial-x64.zip`
  (177,430,530 bytes), extracted folder
  `C:\Users\rxy71\.uuuclass\trial`.
- Launch without Node: `teacher.cmd` or `student.cmd`. Teacher's explicit
  “打开学生端” button is the local demo; a remote roommate launches
  `student.cmd` and imports the teacher-provided join file.
- Trial scan found no `.uuuconfig`, `.pem`, `.key`, `.env`, `.local` or
  `server-profiles.json` in the copied app. Private owner/operator files remain
  outside the trial.
- Actual Electron launched both trial roles successfully.
- Student update preparation now has a Save / Don't Save / Cancel dirty-editor
  dialog and waits for the renderer save handshake before closing the proxy.
  Save cancellation aborts update; no duplicate close prompt.
- Packaged fixed-role entry remains single-instance owner; main skips its
  duplicate lock under `UUUCLASS_PACKAGED_ENTRY`.
- Formal media/RTC remains disabled and absent from the trial; the private trial
  is a local business/classroom demonstration unless the owner separately
  provisions live media.


## §154.1 full-capacity status

- Teacher profile accepts up to the full 15-AppId pool and rejects overflow;
  provider pool/keys remain operator/server-side. No reduced 1–2-slot shortcut
  is encoded.
- Student dirty update handshake and packaged updater menu/lock integration from
  §152.1 are retained.
- Full formal live RTC remains blocked by the provider-facing code: existing
  Python server agent still hard-requires `mode=no-room`; there is no verified
  provider token issuer/removal adapter, credential map, normal-duration policy
  or receiver grant delivery. Flipping this guard without those would be fake.
- Exact missing production code: provider coordinator/agent live mode with
  official issuer/renewal/retirement, full-pool credential resolution and
  per-app ledger admission, student receiver grant delivery; official provider
  permissions/rights/keys and approved allowance policy are external.


## §156.2 formal media integration review

Actual D1/D2 interface inspection found the contract gap that prevents a real
formal path without fabricating one:

- `coordinator.mjs` assignments and `view()` remain hard-coded `mode:'no-room'`
  and carry no private receiver grant.
- `StudentMedia` can start `GrantedReceiver` only when supplied `privateLive`
  (port + bridge + sdkDirectory); `installRemoteStudentMedia` still has no
  authenticated grant-delivery channel and returns a no-room state.
- `server_agent.py` hard-requires `mode=no-room`; no provider issuer/retirement,
  credential-map resolver, normal-duration policy or full-pool live admission is
  implemented server-side.
- `app-main` rejects every non-no-room config before `TeacherServerLink`.
- `live-grants`/`privateGrantPort`/`GrantedReceiver` are real main-only
  interfaces, but there is no trusted transport that delivers per-student grants
  from the authenticated server to the teacher/student app.

Consequently I did not remove guards or claim encode/ingest/receiver success.
The exact missing production code is the D2-side provider/token/allowance
authority and the D1/D2 grant-delivery message contract; external gates are
provider rights/keys, full 15-slot credentials, approved normal-duration and
allowance policy, VPS/TLS/frp deployment and live authorization.

Local product defects completed: full 15-slot profile bound, explicit
merge/replace profile import, packaged updater menu/lock, held reservation,
student dirty Save/Don't Save/Cancel before proxy teardown, role-correct About,
student hidden maintenance verifier path. Actual local GUI verified teacher and
student role launch/About; full classroom automation was stopped when a native
dialog blocked the automation, so no false end-to-end claim is made.


## §157.1 final source pass

- Fixed packaged second-instance dispatch: packaged role is fixed; incoming argv
  cannot switch it; existing role window is focused, otherwise the fixed role is
  opened. Standalone incoming role is still honored.
- Fixed `build-demo` student launcher to pass `--role=student`, so ordinary
  student launch enters remote client/join-import mode instead of local demo.
- Legacy profile import now requires exact `uuuclass.server-profile/1`, bounded
  1–50 profiles, strict validation, and merges by default; replacement requires
  explicit `replace:true`.
- Dirty update “Don’t Save” now clears the ordinary dirty-close state, preventing
  a duplicate prompt; save still waits for renderer confirmation.
- Added `integration/media/formal-client-runtime.mjs` using the existing real
  `TeacherServerLink`, `GrantedReceiver`, `LiveGrantAuthority` boundaries:
  formal readiness, authenticated teacher link factory and receiver factory.
  Readiness is fail-closed until full 15 AppIds, endpoint/route, protected host
  capability, live ingress, transport, grant port and pinned SDK exist.
- Added focused fixture tests for formal readiness, authenticated teacher link
  construction and receiver grant claim/retire lifecycle.
- Actual local Electron flow verified against the private trial copy:
  teacher create classroom succeeded; explicit local demo student window opened;
  student joined with identity and teacher/class status. This is local desktop
  proof, not remote/live RTC proof.

Current focused evidence: D1 **16/16**, D2 updater **27/27**, staged both-role
**1/1**. Formal live remains gated by D2 server contract (real grant delivery,
provider issuance/retirement, full-pool server admission) and external provider
rights/keys/VPS; the desktop factories do not fake a live call.


## §159.1 source corrections (historical; GUI/formal status superseded by §161.1)

- Renamed D1 client factory to `integration/media/formal-client-runtime.mjs`
  and its test; build-demo now stages only this client file, never D2's
  server/provider runtime. D2 `formal-runtime.mjs` ownership is untouched.
- Sanitized server profile status and chooser preview through `publicProfile`;
  host capability, ingress and protected local refs no longer reach the
  renderer. Public export remains secret-free.
- Live ingress is now a bounded flat object (1–8 keys, scalar values, no
  secret-like keys, 2 KB max). Legacy import is byte-bounded (256 KB), exact
  schema, 1–50 profiles, merges by default and uses Chinese user-visible errors.
- Dirty update discard is deferred until shutdown is confirmed; cancelling the
  update restores the dirty state. Save remains bounded by renderer acknowledgement.
- Actual local Electron trial verified: teacher create, explicit demo student
  window, student join using the local authority. This is local proof; remote
  join/live media is not claimed.
- Owner GUI corrections are completed and evidenced in §161.1 below.


## §161.1 owner GUI corrections and formal desktop closure (current)

### Owner GUI — actual Electron evidence

- Student now has one clear **加入课堂** action. The dialog contains identity,
  teacher join-file import, current join status, join/recovery actions and no
  teacher/operator private server fields. The top toolbar no longer has permanent
  confirm-attendance/presence/import controls.
- Attendance is a context dialog opened from the current open round; “稍后” is
  available and a state-specific pending button remains only while the round is
  open. Presence challenges use a modal with “我仍在课堂”/“稍后”. Classroom checks
  use a ten-second deadline dialog with confirm/decline, delivery acknowledgement,
  deduplication and automatic deadline close.
- The teacher-screen media bar is now inserted after the status line with
  padding, a status label, a watch/start/stop affordance and a hidden canvas until
  playback; it does not sit at the bottom edge. Empty materials controls are
  hidden.
- The teacher list is a full-size responsive panel (`members-dialog`), with a
  scrollable wide table, non-wrapping column headers, readable state/identity
  columns, working window-policy selector/actions and a history toggle. Fresh
  classrooms and ended classes do not display archived unknown identities as
  current admissions; historical identities remain available without deletion.
  Rerendering pauses during interaction instead of resetting the table every
  second.
- Statistics prompt now requires actual student/attendance/exercise work, not
  merely a created classroom or roster. Fresh open/close does not prompt; a real
  joined/attempted classroom still prompts on end/exit.
- Actual Electron screenshots and behavioral assertions:
  `evidence/final-product/gui-owner/` (`teacher-fresh`, `teacher-members-empty`,
  `teacher-members-joined`, `teacher-members-1024`, `student-before-join`,
  `student-join-dialog`, `student-attendance-dialog`, `student-check-dialog`,
  `student-1024`) and `gui-owner-check.log`. The script also asserts the member
  panel dimensions, zero rows on a fresh class, upper media-bar position, dialog
  presence/actions, join/attendance/check flow and 1024×700 overflow bounds.
  Teacher-left sidebar grouping remains explicitly deferred by owner direction.

### Private configuration

- Ordinary profile save preserves `relayConfigPath`, `frpcPath`, `tlsCertPath`,
  `tlsKeyPath`, `hostCapability` and `liveIngress` unless explicit
  `clearProtected` is supplied. Public-only import/merge preserves them by id;
  explicit replacement changes the profile list, not hidden credentials.
- Save/import refresh the profile chooser immediately. Duplicate ids and merged
  totals are rejected; the UI explains that blank protected fields mean “keep”.
  Status/preview/export remain public-only; protected values never enter renderer
  state or logs.
- Update discard no longer clears the dirty flag before shutdown is committed.
  A terminal update cancellation releases the reservation and restores the
  pending-save state; confirmed save clears it. Packaged second-instance handling
  is owned by the packaged entry when `UUUCLASS_PACKAGED_ENTRY=1`.

### Formal desktop integration

- `app-main` now consumes the selected 15-slot profile, builds the authenticated
  `TeacherServerLink` only when profile/transport dependencies are present, and
  starts `ClassroomMedia` in `formal` mode. Readiness remains fail-closed.
- `coordinator` supports formal start/demand/status, private receiver bindings,
  grant issue/claim/renew/retire, normal-duration (up to one hour) receiver grants,
  break-before-make renewal and retention of the original binding through
  broadcast stop/retirement. `server-link` exposes the D2 v2 grant operations.
- Remote student transport has main-only `mediaGrantClaim`,
  `mediaGrantRenew` and `mediaGrantRetire` operations. Grants return only through
  the authenticated student transport to main; they are not placed in the
  classroom snapshot, renderer, logs or join bundle. `installRemoteStudentMedia`
  starts `StudentMedia` only when a real SDK/helper/private port is supplied and
  fails closed otherwise without breaking ordinary classroom work.
- Normal-duration native bridge bounds were widened from 60 s to one hour while
  keeping short experimental callers unchanged. The serialized fixture exercises
  actual Socket.IO host frames, authenticated teacher transport, student demand,
  private claim, receiver start, renewal and retirement.
- D2’s actual scheduler emits `mediaAssignment` with viewer/worker/generation
  but no `appId`; its worker id is the provisioned AppId. D1 now accepts the
  server-supplied worker as the AppId only when it is present in the selected
  profile’s verified AppId pool, and otherwise refuses the grant. D2 `status`
  publishes the active host scope; D1 now requires that returned
  classroom/broadcast/generation to match the local start lease before encoding
  begins. D2 still publishes no pre-start full-pool/provider-approval readiness
  object, so D1’s UI remains fail-closed on the profile/transport gate and the
  actual `start` response is the server-enforced approval point. The vendor SDK/
  native receiver helper is not shipped or available locally, so the real native
  playback path is not claimed.
- Receiver renderer lifecycle is now continuous: the student preload subscribes
  to main-owned receiver status, `installRemoteStudentMedia` merges status and
  sends `uuu-media-state-v1`, and the renderer accepts/ACKs the first valid frame
  even before the server view says “playing”. Late/invalid/stopped frames are
  ACKed but rejected for presentation. Actual evidence:
  `remote-renderer-first-frame.png` and `remote-renderer-frame.log`
  (test main + actual student preload + actual renderer), plus
  `remote-frame.test.mjs` for the actual main IPC merge/ACK path.

### Verification

- Full Node suite: **278/278 pass**, `full-tests.log` (~45 s).
- GUI owner script: passed, `gui-owner-check.log`; actual Electron at 1440×900
  and 1024×700.
- Formal wire fixture: 2/2 in the full suite, including serialized host/grant
  lifecycle and app-main composition.
  Remote main IPC/status/ACK test: 1/1.
- Actual student preload/renderer first-frame and late-frame test: passed,
  `remote-renderer-frame.log`; screenshot `remote-renderer-first-frame.png`.
- Focused D1 source tests: profile preservation 8/8, update hooks, statistics,
  staging and both-role main/preload; all included in the 278.
- No live provider/VPS/RTC call, token minting, installer, signing, manual CI,
  merge/tag/release or new distribution zip. Existing generic app is refreshed;
  private trial zip is not regenerated. The owner’s private 15-slot pool is not
  complete (only three AppIds), so full 15-slot and 3–5-computer acceptance
  remain external. D2 formal server-runtime work remains the separate lane.


## Round1 unified client verification (PR33 base a70ec2de)

Branch `verify/complete-product-client`; isolated from frozen PR29. Direct ordinary
teacher and student launches were run separately from Playwright using isolated
synthetic userData. Both opened their real BrowserWindow titles (`UUU课堂 ·
教师端`, `UUU课堂 · 学生端`) and remained responsive. Local `npm ci` did not
postinstall the Electron binary in this checkout; the local binary was staged
from the existing installation for verification only. No product source change
was needed for startup.

Actual client flows exercised on this candidate:

- Teacher/student join, attendance, exercise publish/submit, gallery, correction
  and classroom end: passed (`client-round1/gui-owner.log`,
  `client-round1/desktop-smoke.log`).
- 120-card gallery with viewport lazy loading, representative first/last visible
  card scrolling and 1280×720 readable fallback images: passed.
- Distributed 1280×720 student thumbnail upload with automatic upload before any
  explicit probe; teacher gallery reported `uploaded`, 1280×720, ~66,766 bytes:
  `client-round1/thumbnail-auto.log`.
- Remote student over the authenticated relay: automatic thumbnail upload,
  receipt and no local authority; teacher revocation now shows the authoritative
  released-session outcome, not a transient reconnect, and remote thumbnail
  dimensions were 1280×720: `client-round1/transport.log`.
- Native sidebar with two large submissions/review/correction preserved its
  viewport height and resized from 782 to 594 px with the native window:
  `client-round1/sidebar.log`.
- Native maximize/restore and historical startup isolation:
  `client-round1/native.log`.
- Mandatory complete-document HTML validation, teacher/student preview toggle,
  manual refresh recovery and visible content:
  `client-round1/html.log`.
- Empty versus real classroom statistics prompts and persisted decisions:
  `client-round1/statistics.log`.
- Synthetic remote receiver first-frame status/ACK at both the main IPC boundary
  and the actual student preload/renderer:
  `client-round1/remote-frame.log`, `client-round1/renderer-frame.log`.

Concrete client corrections made in this round:

- Gallery thumbnails now use a viewport IntersectionObserver root instead of the
  gallery itself; the previous root made every card intersect immediately and
  defeated lazy loading, causing the 120-card high-resolution gallery to load all
  images at once and lose the page during the practical test.
- Remote media watchdog no longer calls `expireTeacherAuthority()`; media
  heartbeat expiry stops receivers but does not revoke healthy classroom
  business authority.
- A revoked student session now retains the authoritative released-session
  notice when the authority immediately disconnects the socket, instead of
  overwriting it with “正在重连”.
- Client GUI tests now select the intended student BrowserWindow rather than
  accidentally catching hidden thumbnail-renderer windows; the 120-card test
  verifies representative visible 1280×720 images and the teacher fallback
  instead of requiring every lazy image to decode.

Actual owner generic application at
`C:\Users\rxy71\.uuuclass\UUUCLASS-generic` was inspected read-only: both
`teacher.cmd` and `student.cmd` are present, but the generic `ui.js`, `main.cjs`,
`preview.js` and `thumbnails.cjs` hashes differ from this candidate. It was not
refreshed because the assignment explicitly defers shared generic refresh until
candidate composition is settled.

Remaining limits: D2 server runtime/provider/SDK/VPS/RTC and full 15-slot owner
provisioning remain external; no physical 3–5 computer trial; no installer,
signing, deployment, manual CI, merge/tag/release, or new distribution zip. The
shared generic application remains stale until the coordinator's single refresh.


## Round1 — combined product completion (PR33)

Existing candidate branch `integration/complete-product-candidate` was taken from
frozen server head `f844e9ebaa2daeadf7899bad1d293913eda0130a`. Accepted client
donor PR34 at `77965da345afb348acfd3c41445d20b5406daf1c` was incorporated once by
a normal two-parent merge commit
`4b0c3ef31acc70a2291ee084591584b984d109b1` (parents f844e9e and 77965da). No
donor PR was merged or closed through GitHub, no history was rewritten, and no
server-owned donor files beyond the accepted composition were edited.

### Teacher-authority loss correction

The PR34 client watchdog had removed `expireTeacherAuthority()` entirely to avoid
media-only failures revoking a healthy classroom. That left no bounded retirement
for a genuinely unreachable teacher. The combined client restores a bounded
business-authority retirement in `integration/media/app-main.mjs`:

- media heartbeat expiry alone only stops receivers and leaves business usable;
- successful authenticated business commands keep the business connection live;
- a sustained loss (`authorityAge > 30 s`, the existing reconnect grace) with a
  non-ready proxy retires the classroom/session, stops receivers and preserves
  local drafts/history through the existing revoked-view path;
- a ready proxy at the media-only expiry is never retired.

Focused verification: `round1-combined/authority-loss.log` (media-only loss and
renewal failure do not end the classroom) and
`round1-combined/remote-frame-watchdog.log` (media expiry with ready business
does not revoke; sustained non-ready authority loss does).

### Combined practical verification

- Ordinary local teacher/student flow, attendance, publish, submit, gallery,
  correction and end: passed (`round1-combined/desktop-smoke.log`).
- Remote authenticated relay: join, submission, automatic 1280×720 student
  thumbnail upload, no student local authority, wrong-identity refusal and actual
  revocation: passed (`round1-combined/transport.log`).
- Existing accepted client evidence remains in
  `evidence/final-product/client-round1/` and
  `evidence/final-product/gui-owner/`.

### Generic application refresh

The existing owner generic application at
`C:\Users\rxy71\.uuuclass\UUUCLASS-generic` was refreshed once from this combined
candidate with `stageApplication`. Its `teacher.cmd` and `student.cmd` are present
and were launched with isolated `UUUCLASS_TEST_USER_DATA`; both opened the actual
refreshed `UUU课堂 · 教师端` and `UUU课堂 · 学生端` BrowserWindows. Current source
hashes match the combined candidate for `ui.js`, `main.cjs`, `preview.js` and
`thumbnails.cjs`; details are in
`round1-combined/generic-launchers.txt`. Owner private configuration and user
data were not copied, replaced or deleted, and no synthetic acceptance data was
written to owner storage.

### Remaining gates

Real provider/SDK/VPS/RTC credentials, full 15-slot owner provisioning, provider
allowance/rights and physical 3–5-computer acceptance remain external. Round2
joint media demand/stop/loss/capacity proof, installer/signing, deployment,
manual CI, merge/tag/release and public Stable release remain outside this round.


## Round1 watchdog evidence reconciliation

The committed `round1-combined/remote-frame-watchdog.log` is preserved exactly
as the original failed evidence: 1 pass, 1 fail, with
`sustained business authority loss retires the session` reporting 0 instead of
1. The failure was real in the state exercised by that test, not a documentation
typo.

Root cause: the timer used one `expired` flag for two different meanings. At
`authorityAge > 6000` it set `expired` even while the business proxy was still
ready and merely paused media receivers. That same flag then prevented the later
sustained-loss branch (`authorityAge > 30000 && phase !== "ready"`) from ever
retiring the business session. The implementation therefore did not satisfy the
intended distinction despite the earlier report.

The combined client correction splits the states explicitly:

- `receiversPaused` stops receivers once for media-only expiry and resets when
  the proxy is ready with fresh authenticated contact;
- `authorityExpired` is a separate terminal state for sustained non-ready
  authority loss and calls `expireTeacherAuthority()` once;
- repeated timer ticks no longer churn receiver stop calls.

Corrected evidence is preserved separately:
`round1-combined/remote-frame-watchdog-corrected.log` records 2/2 passing,
including media-only readiness versus sustained authority loss. The original
failed log remains in the repository unchanged.

A focused combined relay run after the correction produced
`{"ok":true,...,"teacherRevocationFencesStudent":true,
"remoteThumbnailUploaded":true,"remoteThumbnailWidth":1280,
"remoteThumbnailHeight":720}` in
`round1-combined/transport-watchdog-fix.log`. The test process required manual
termination after printing its successful result during local cleanup; the
assertion result itself is complete and is reported separately from that local
process-cleanup limitation.

The affected generic file `integration/media/app-main.mjs` was copied to the
existing generic application after the correction; its SHA-256 matches the
combined candidate. No wholesale generic rebuild or repeated GUI campaign was
performed.


## Round 2 — complete product verification (PR33)

Started from accepted Round1 head
`81e2a137d43a624debd2c8cb86a6e9613fca0dfc`. Existing accepted GUI, relay,
thumbnail, native, preview, statistics and media-fixture evidence was reused;
no historical full-suite or standalone S5/C6 campaign was repeated.

### Server path causal closure

`integration/media/readiness-tests/complete-product-server.test.mjs` previously
pre-created the scheduler assignment, replayed worker readiness manually and
returned synthetic stop/finishStop results. It now starts the production
ClassroomMedia/TeacherServerLink/FormalMediaAgent/FormalPoolRuntime chain and
sends a real demand after start. The Python fixture runs the actual Scheduler and
SQLite ledger in deferred mode, emits the actual demand, worker readiness,
assignment and stop events, and the JS client waits for the real assignment
before issuing and renewing grants.

Verified:

- start with authenticated classroom/broadcast scope;
- actual demand creates a scheduler viewer and real worker/AppId assignment;
- grant issue and renewal through the existing allowance adapter;
- actual scheduler/SQLite charge creation;
- stop/finishStop leaves zero workers and zero viewers;
- grant lifetime remains bounded by the actual scheduler deadline.

Evidence: `evidence/final-product/round2/complete-server-causal.log`.
The provider `issue`/`retire` implementation and the native worker/publisher
stream remain synthetic boundaries; no real vendor identity, SDK, RTC,
allowance or playback is claimed.

### Client authority-loss lifecycle

`integration/media/app-main.mjs` now:

- distinguishes media receiver pause from business authority retirement;
- retires business authority after 30 seconds without a successful authenticated
  business command, without trusting a stale transport `ready` phase;
- preserves media-only failures with a live business proxy;
- resets both watchdog states when a new authenticated broadcast scope appears,
  so a previous teacher-loss retirement cannot disable liveness for a new
  classroom/session.

`integration/media/tests/remote-frame.test.mjs` verifies media-only preservation,
sustained loss retirement, and re-arming on a new broadcast. Evidence:
`evidence/final-product/round2/watchdog-reset.log`.

### Ordinary combined verification and reuse

- Combined ordinary teacher/student flow, join, submit, gallery and end:
  `evidence/final-product/round2/desktop-smoke.log`.
- Restart/reload/rejoin/local-draft/shutdown recovery:
  `evidence/final-product/round2/recovery.log`.
- Actual S5 allowance/renewal/15-slot demand->ready->assignment->grant->stop:
  `evidence/final-product/round2/s5-allowance.log` (5/5).
- Existing authority-loss media-only and revoked-view tests:
  `evidence/final-product/round2/authority-loss.log` (2/2).

### Remaining limitations

- Provider identity, real SDK/RTC/VPS credentials, actual worker publisher stream,
  real playback, provider allowance/rights and full 15-slot provisioning remain
  external and are not inferred from fixtures.
- Physical 3–5 computer acceptance, installer/signing, deployment, manual CI,
  merge/tag/release and public Stable release remain outside Round2.
- The relay harness previously showed a local process-cleanup hang after success;
  normal combined desktop shutdown/recovery passed, but no claim is made that
  every Playwright cleanup path exits promptly.
- No full historical Node/Python suite was rerun; previously accepted evidence is
  reused as scoped evidence, not a new whole-product PASS.


## Round3 client closure (DeepSeek1)

Started from accepted PR33 head
`c8b167aa7f713894f56d19c30d4802777ebc605f` on isolated branch
`round3/client-closure`.

### Ordinary client corrections

- Teacher sidebar controls are grouped into four practical sections: classroom
  and roster, exercise and templates, attendance/check/images, and classroom
  history/other. Existing controls and behavior are preserved; no aesthetic
  redesign was introduced.
- The gallery update key is computed once from the same state tuple used for
  storage, including the thumbnail revision. Ordinary polling no longer rebuilds
  an unchanged gallery card; actual thumbnail-revision changes still rebuild it.
- Review and copy-as-correction now explicitly expand the preview when needed,
  refresh both editors, render the current snapshot and scroll the visible work
  surface into view. Source, CSS filename/mode and provenance remain the
  submitted values; publish still uses the existing definition path.
- Student file entry points accept dropped files as well as native pickers:
  join information, local HTML/CSS source and local images. Dropped source paths
  use Electron `webUtils.getPathForFile` and main-side extension, regular-file and
  size validation; browser fallback keeps explicit Save/Save As semantics.
  Existing picker, validation and local-path behavior remain.
- Student local maintenance is now an explicit 15-minute local-owner session:
  authenticate, status, revoke and bounded diagnostic-log export. It never edits
  teacher/classroom records and does not escalate to remote authority. Teacher
  maintenance remains the existing separate password-gated classroom-correction
  flow.

### Verification

- `desktop-smoke`: ordinary join, attendance, publish, submit, gallery,
  correction and end passed.
- `desktop-review-smoke`: review metadata/source, copy-as-correction,
  provenance, legacy rendering and rendered preview passed.
- `desktop-sidebar-layout`: grouped sidebar remained 782 px at normal size and
  594 px at native 1000x650.
- `desktop-thumbnail-upload`: automatic student 1280x720 upload still passed.
- `desktop-client-round3`: four-group layout, records placement, source drop,
  image drop, local maintenance authenticate/revoke, gallery card/key stability
  passed with actual Electron.

Evidence:
`evidence/final-product/round3-client/desktop-smoke.log`,
`review.log`, `sidebar.log`, `thumbnail.log`, `client-round3.log`.

### Remaining limitations

- Join-information drop is wired through the remote import path; the focused
  local harness did not separately exercise a real remote join-file drop.
- Server-profile readiness remains D2-owned; the UI displays its returned
  readiness rather than inventing success.
- Startup update/idle reservation hooks remain D3-owned; no packaging/update
  source was changed here.
- Known/unknown filtering, material history/reconnect and manual/automatic
  prompt labeling were source-reviewed; no concrete additional mismatch was
  found in this pass.
- No full historical campaign, screenshot sweep, generic refresh, live
  provider/RTC action or deployment was performed.
