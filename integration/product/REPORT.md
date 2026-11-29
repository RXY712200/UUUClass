# Unified D1 business/media composition — Section 118.1

This is the finite product-source composition, not a live RTC release or final D1
acceptance. D1 remains PARTIAL. No installer/update/maintenance work is imported.

## Frozen inputs and traceability

- Business parent PR18: `29964ef7391ec0d644c795f4b171051aabb3ce31`, branch
  `integration/d1-business-composition`.
- Media parent PR19: `cfb2197eebd18e3c9788374fc4afd140b5a250a7`, branch
  `integration/s6-server-media`.
- Verified common ancestor PR14: `7199902f998414cca42f2641c43a33a9b85b74d5`.
- Assignment read from latest remote main; full roadmap revision is recorded in
  `evidence/d1-product/manifest.json`.
- New branch: `integration/d1-product-composition`; draft target:
  `integration/d1-business-composition`.

An ordinary three-way composition with both frozen parents preserves source and
accepted evidence. This is a merge commit only on the new composition branch;
no existing PR, donor branch or main was merged/closed/rewritten. The two textual
conflicts were main.cjs and index.html. Their resolution preserves teacher/student
version injection, media role handling, and script order: local-document,
media-ui, then ui. Automatic merges of preload/ui/authority/student proxy were
reviewed. Existing version metadata, images/cache/viewer, explicit local files,
statistics scheduling/close cancellation, window policy and media controls remain.

All B/S module source and PR19 evidence blobs are unchanged from PR19. No native
rebuild, SDK experiment or standalone media study occurred. The imported S6
workflow is unchanged and does not target this new branch. Ordinary automatic
Windows CI may run; no manual job or polling was performed. Harness §117.1/117.2
maintenance/update scope remains independent.

## Concrete corrections

### Media host failure is not teacher business-authority loss

The coordinator no longer schedules teacherLost from a media-host disconnect.
Disconnect, renew failure and media-host lease-expired events fence/stop media
while leaving a healthy classroom usable. Stop clears/fences old host/prompt
timers. Genuine teacher heartbeat expiry or explicit teacher shutdown still ends
the classroom, including a classroom with no currently active broadcast. Starting
an explicitly new classroom resets the previous ended episode. The idle warning
answer is bound to its original broadcast/generation, so an old dialog cannot
control a later broadcast. None of these paths waits for a statistics/local-save
dialog to apply a hard end/stop.

### Revoked local view retains the question without retaining live rights

Teacher expiry, transport revocation and definite invalid-session responses retain
a cloned last-classroom projection as a non-authorizing ended view. It has no
identity/challenge/check, restrictions are off, media must stop, and network writes
are unavailable. The teacher's persisted classroom is not overwritten by this
client presentation. Current question/content and the client's own received work
remain available; local files, pending/credential/archive stores are not erased.
An authority epoch fences late recovery/send results after expiry. Explicit new
configuration starts a new scope; it does not silently resume historical rights.
The existing renderer/local-document helpers preserve the current buffer and use
identity/end state to gate network actions and release window restrictions.

### Portable source/import closure

build-demo.cjs now exposes the same actual application-staging function used by
the portable builder. Its existing dependency copy and business source list remain;
it additionally stages media-ui.js, the five Windows main/runtime media adapters
and all B runtime .mjs sources. The actual staged teacher and remote-student main
entrypoints and preload execute in isolated Node processes with an explicitly
labeled Electron API fixture. This exercises dynamic imports and registered
handlers, not a list of source symbols alone. Every referenced renderer script is
read and parsed from staging. Real temporary HTML/sibling CSS files are written
through the staged production IPC handlers; wrong-role operations are rejected.

The stage excludes native media/SDK binaries, caches, fixtures and Linux service
entrypoints; those are not approved Windows runtime assets. MEDIA-RUNTIME.txt
states the gate. A full portable executable/real Electron GUI was not built or
launched here. Existing Electron distribution copying remains the ordinary builder
path when its already-approved runtime is available; this assignment did not
install/troubleshoot a local Electron environment or claim native startup proof.

## Focused verification

One focused pass, no direct correction cycle required: **35/35 passed**.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
node --test integration/product/tests/authority-loss.test.mjs integration/product/tests/staging.test.mjs composition.test.cjs local-source.test.cjs end-class.test.cjs statistics.test.cjs classroom-version-metadata.test.cjs classroom-window-policy.test.cjs integration/media/tests/session.test.mjs
```

`evidence/d1-product/focused-pass1.log` records:

- Real loopback TLS teacher/student proxy join, version metadata, draft handling,
  forced local teacher-authority expiry, retained question/ended view, rejected
  submission, off window policy and unchanged local files/stores. The retained
  projection never marks the still-running teacher's business record ended.
- Small injected-clock/media-host regressions: host disconnect, renew failure,
  media control-lease event, genuine teacher-authority expiry, and old-timer
  behavior across explicit new broadcasts. No RTC engine is simulated as live.
- Actual staged main/preload execution for both roles under the Electron API
  fixture; dynamic import closure, unique handlers, version/local-file/media IPC,
  wrong-role rejection, parsed renderer scripts and media/statistics scheduling.
  A cancelled statistics close keeps the class/window; a hard end completes while
  the statistics dialog promise remains unresolved.
- Existing narrow business/media cases for manual local HTML/CSS, immutable/end
  guards, statistics retention/scheduling/cancel, version exchange, ordinary window
  policy, explicit broadcast authorization, idle and check/migration ordering.

The staging fixture is not an actual Electron process, renderer DOM, OS dialog,
fullscreen/topmost observation or native portable executable trial. The actual
Socket.IO/TLS proxy test is real, separately identified from that fixture.

Exact PR19 Linux run46239919575 (209 sent/118 worker ACKs/STOPPED exit0) and its
Windows15-AU/13-decoded BGRA sink evidence are inherited unchanged. They are not
re-executed or relabeled as proof of this new unified main/renderer. All changed
runtime/test source hashes and both parents are in the new manifest. No broad
load/draft/capacity/endurance or native media rerun was performed.

## Minimal live provisioning inputs and remaining code gates

Based on the pinned interfaces, an authorized live integration would need:

1. Owner-approved existing provider AppId slots, per-app approved allowance,
   billing/rounding/observation policy and valid role/room-scoped credentials.
   A verified issuer/rotation/revocation/settlement mechanism is required; no
   undocumented token-generation API or immediate zero-billing claim is supplied.
2. Protected host capability/configuration and persisted server fence path, a
   trusted teacher TLS route, and an actual cross-machine authenticated ingress
   route. The existing no-room fixture uses loopback/ephemeral native ingress.
3. S worker protected fields APP_ID, ROOM_ID, PUBLISHER_USER_ID, PUBLISHER_TOKEN,
   MAX_SECONDS and BUDGET_PARTICIPANT_MINUTES. The approved reference must match
   the selected accounting AppId/room/UID. The native worker's existing explicit
   live gates and conservative allowance protections must remain.
4. B main-only receiver fields appId, roomId, userId, token, streamId and
   maxSeconds, using WindowsRTCBridge.start({mode:'sdk', allowRoomJoin:true,
   sdkDirectory, sessionConfig}) only after actual authorization. No AppKey/token
   belongs in student renderer/preload. Native SDK/helper assets and compatible
   codec runtime must have approved redistribution/provisioning and package-relative
   placement. Existing experimental <=60-second limits are not class-length renewal.

These inputs alone do not enable playback in this source: app-main/Linux agent
still refuse live mode, StudentMedia.update still has no live-grant binding and
refuses a real receiver start, and no approved role-scoped issuer/renewal/revocation/
provider settlement adapter or cross-machine routing composition exists. These are
actual remaining code/deployment gates, not a request to enter credentials into an
otherwise finished product. They must be addressed only in a later owner-authorized
finite assignment. No allowance guard is weakened to bypass them.

D1 therefore remains PARTIAL. Real Electron desktop/portable behavior, live remote
capture/playback, provider cutoff/settlement and SDK rights remain unverified.
Final admin/update composition follows separately accepted reports; nothing here
starts D2/D3, merges existing PRs, deploys, releases or requests a new live test.
