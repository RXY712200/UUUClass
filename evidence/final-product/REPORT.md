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
