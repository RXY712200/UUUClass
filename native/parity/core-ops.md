# Core operation surface — native parity reference

Sources: `main.cjs`, `preload.cjs`, `ui.js`, `gateway.cjs`, `domain.cjs`,
`integration/authority.mjs`, `integration/teacher-host.mjs`,
`integration/student-client.mjs`, `integration/join-bundle.mjs`,
`modules/classroom-transport/src/transport.mjs`, plus the helper modules each
channel delegates to (`thumbnails.cjs`, `review.cjs`, `local-source.cjs`,
`local-document.cjs`, `roster-import.cjs`, `material-cache.cjs`,
`statistics.cjs`, `maintenance*.cjs`, `server-profile*.cjs`,
`integration/media/app-main.mjs`).

Conventions: `f:line` = file:line at this commit. "mainFrame" means the handler
rejects unless `event.senderFrame === event.sender.mainFrame`. "role" means
`roles.get(event.sender.id)` (window→role map populated in `open()`,
main.cjs:427). Everything below is the *actual* surface; where the brief's
assumed name does not exist in source it is called out explicitly.

Two process shapes exist and they register different channel sets:

- **Teacher host** (`main.cjs:765-1076`): owns authoritative `Classroom`
  (`domain.cjs`), `Gateway`, `createClassroomAuthority`, `startTeacherTransport`,
  thumbnails, statistics, maintenance, server profiles, media.
- **Remote student** (`main.cjs:639-763`): no `Classroom`, no persistence of
  classroom state; `createStudentTransportProxy` over the transport; media
  receiver; local source files; student maintenance.

---

## 1. IPC channels

### 1.1 Classroom core

| Ch | Dir | Site | Guard | Args | Returns | Electron side effects |
|---|---|---|---|---|---|---|
| `command` | invoke | main.cjs:859 (teacher host), main.cjs:690 (remote student) | mainFrame; role from `roles`; op must not start with `admin` (main.cjs:864, gateway.cjs:139); `create` refused while update reserved (main.cjs:866) | `(op: string, args: object = {})` | teacher → §3.1 document (+`media` snapshot, main.cjs:892); local student window → §3.2 document +`sessionToken`; remote student → §3.2 document; `activity`/`heartbeat` → `{ok:true}`; revoked → `revokedView()` (student-client.mjs:252) | injects `teacherVersion` on `create` (app.getVersion, :869), `appVersion` on every student op (:870); routes student `mediaDemand`/`mediaRelease`/`mediaStatus` to `mediaMain.before` (:871); `statisticsEligible` bookkeeping (:874); diagnostics log line (:876); on `end`: `maintenance.clear()`, `stopOwnedRelay()`, statistics save prompt (:882-887); on `create`: `maintenance.clear()`, `startOwnedRelay()` (:888); `mediaMain.after` appends per-role `media` view |
| `submit-thumbnail` | invoke | main.cjs:896 (host), :676 (remote) | mainFrame + role `student` | `{exercise:string, version:int, html:string, css:string, cssMode?, cssFilename?}` | `{ok:true}` or `{ok:false, reason:"invalid"\|"image-bound"\|<message>}` | validates HTML (`validateHtmlDocument`), renders 1280×720 PNG/JPEG offscreen (`Thumbnails`, BrowserWindow+capturePage), ≤180 KiB string, then `thumbnailUpload` command |
| `thumbnail` | invoke | main.cjs:967 (host); remote-only stub `teacherOnly` (:735) | mainFrame + role `teacher` | `{classroom, exercise, student}` | `{image:string, width, height, status:"uploaded"\|"rendered"}`; rejects `Submission unavailable` | `Thumbnails.get` — reuses student-uploaded image when `version` matches (domain.cjs:98-104), else serialized offscreen BrowserWindow render + `capturePage` |
| `review` | invoke | main.cjs:975 (host); remote stub (:736) | mainFrame + role `teacher` | `{classroom, exercise, student}` | `{classroom, exercise, student, ok, cssMode:"external"\|"internal"\|"legacy", cssFilename, diagnostics:[{level:"error"\|"warning"\|"info", code, message}]}` | none (parse5 only, no code execution) |
| `send-image` | invoke | main.cjs:914 | mainFrame + role `teacher` | `{name?, dataUrl:"data:image/(png\|jpeg\|webp\|bmp\|gif);base64,…"}` | teacher §3.1 document (from `addMaterial`) | `nativeImage.createFromBuffer`; rejects >25 MiB or empty; downscales to ≤1600×1200 then iteratively ×0.85 until base64 ≤900000; re-encodes PNG; then `gateway.command("teacher",…,"addMaterial")` |
| `retrieve-material` | invoke | main.cjs:587 | mainFrame + role `student` | `{id:string, type?}` (`type` must be one of png/jpeg/webp/bmp/gif if given) | `{ok:true, path, dataUrl, cached?:true}` | `nativeImage` decode of base64 payload (≤700000 B), PNG re-encode, cache file `userData/materials/<id>.<ext>` (`material-cache.cjs`); in remote mode the bytes come from `studentProxy.command("student",…,"getMaterial")` (:602) |
| `transport` | invoke | main.cjs:988; remote stub (:739) | mainFrame + role `teacher` | none | `{enabled:true, endpoint, classroomId:string\|null, tls:boolean, relay:{requested,ready,error,endpoint,route}}` or `{enabled:false}` | none |
| `app-version` | invoke | main.cjs:621 | mainFrame only (no role) | none | `app.getVersion()` string | `app.getVersion()` |
| `is-remote-student` | invoke | main.cjs:625 | mainFrame + role `student` | none | boolean (`remoteStudent`) | none |
| `apply-window-policy` | invoke | main.cjs:630 | mainFrame + role `student` | `{active:boolean, onTop:boolean}` | `true` (or `false` if window gone) | `win.setFullScreen(active)`, `win.setAlwaysOnTop(onTop)` |
| `student` | invoke | main.cjs:1044; remote stub (:737) | mainFrame + role `teacher` | none | `undefined` | opens a second BrowserWindow with role `student` (`open("student")`) |

### 1.2 Join / transport (student side)

| Ch | Dir | Site | Guard | Args | Returns | Electron side effects |
|---|---|---|---|---|---|---|
| `import-join` | invoke | main.cjs:717 — **remote student process only**; not registered in the teacher host (invoke would reject with no-handler) | mainFrame only (no role check); refused while update reserved | `string` (bundle JSON or compact text), ≤64 KiB | `status()` (§1.2 note) | parses/pins certificate, (re)creates credential+pending stores on disk, opens socket; writes `transport-credential-*`/`transport-pending-*` |
| `join-status` | invoke | main.cjs:711 (remote); main.cjs:185 (teacher host stub, registered only when `!remoteStudent`) | remote: mainFrame only. host: mainFrame + role `student` | none | remote: `{enabled, phase:"unconfigured"\|"connecting"\|"ready"\|"revoked"\|"error"\|"identity-mismatch"\|"disconnected", message, endpoint, classroomId, fingerprintSha256, hasJoinCapability, unresolved:{expired,rejected,quarantined}, archived, archiveFull}`. host stub: `{enabled:false, phase:"local", message:"本地演示课堂：不涉及跨设备连接", unresolved:{expired:0,rejected:0,quarantined:0}}` | remote handler calls `maintenance.clearLocal()` when phase is `revoked`/`unconfigured` (:714) |
| `pending-archive` | invoke | main.cjs:726 (remote only) | mainFrame only | none | `[{id, reason:"unconfirmed"\|"expired"\|"rejected"\|"quarantined-identity"\|string, at, error, entry:{envelope:{version,requestId,operationId,operation,args}, status, at, classroomId, identityRef}}]`, filtered to current `identityRef`+`classroomId` (`filterOwnedArchive`, student-client.mjs:59) | reads `transport-pending-<scope>.json.archive.json` |
| `dismiss-pending` | invoke | main.cjs:730 (remote only) | mainFrame only | `id:string` | boolean | rewrites archive file |
| `join-bundle` | invoke | main.cjs:1005; remote stub (:738) | mainFrame + role `teacher` | none | §4.3 bundle `{version:1, endpoint, classroomId, certificatePem, fingerprintSha256, route, joinCapability, expiresAt, createdAt}` | requires TLS identity + active classroom; issues a fresh join capability (8 h, main.cjs:548-555) |
| `copy-join-text` | invoke | main.cjs:1015 | mainFrame + role `teacher` | none | `{ok:true, length:number, copied:boolean}` | `clipboard.writeText(JSON.stringify(bundle))`, then `clipboard.readText()` read-back compare |
| `export-join` | invoke | main.cjs:1028; remote stub (:739) | mainFrame + role `teacher` | none | `{saved:false}` or `{saved:true, path}` | `dialog.showSaveDialog` (default `uuuclass-join.json`), `fs.writeFileSync(…, null, 2)` |

### 1.3 Local source editor (student role, both processes; registered by `registerLocalSourceIpc`, main.cjs:178-292, called at :761 / :1075)

| Ch | Dir | Site | Guard | Args | Returns | Electron side effects |
|---|---|---|---|---|---|---|
| `local-open` | invoke | main.cjs:202 | mainFrame + role `student` | `droppedPath?: string` (`.html/.htm/.css`, ≤5 MiB, absolute, ≤4096 chars) or nothing | `{path, name, kind:"html", content, css, cssFilename, cssMode}` / `{path,name,kind:"css",content}` / `null` on cancel | `dialog.showOpenDialog` when no path; `readSourceFile` reads sibling `<link rel=stylesheet>` referenced CSS |
| `local-save` | invoke | main.cjs:233 | same | `{filePath:string, html, css, cssMode, cssFilename}` | `{path, cssPath}` | `writeSourceFile`: writes HTML (path gets `.html` if no html/htm ext), writes sibling CSS when `cssMode==="external" && css` |
| `local-save-as` | invoke | main.cjs:238 | same | `{suggestedName?, html, css, cssMode, cssFilename}` | `{path, cssPath}` or `null` (cancel) | `dialog.showSaveDialog` (`.html` filter) |
| `local-discard` | invoke | main.cjs:248 | same | none | `"save"` \| `"discard"` \| `"cancel"` | `dialog.showMessageBox` 3-button question |
| `local-dirty` | **send** | main.cjs:260 | mainFrame (silently ignored otherwise) | `dirty:boolean` | — | sets `win.__localDirty`, which gates the window-close prompt |
| `local-save-and-close` | **on** (main→renderer) | main.cjs:139 (update flow), main.cjs:443 (close flow) | — | — | — | asks renderer to save; 60 000 ms timeout resolves `false` |
| `local-save-done` | **send** | main.cjs:265 | mainFrame | — | — | clears `__localDirty`, resolves update-save promise `true`, completes pending close |
| `local-save-cancelled` | **send** | main.cjs:280 | mainFrame | — | — | clears pending close, resolves update-save promise `false` |
| `read-local-image` | invoke | main.cjs:219 | mainFrame + role `student` | `droppedPath?` (png/jpg/jpeg/webp/bmp/gif, ≤40 MiB) or nothing | `{name, dataUrl:"data:image/png;base64,…"}` or `null` | `dialog.showOpenDialog` or stat check; `nativeImage.createFromPath` → `toPNG()` |

### 1.4 Maintenance / statistics / server profiles

| Ch | Dir | Site | Guard | Args | Returns |
|---|---|---|---|---|---|
| `maintenance-status` | invoke | maintenance-ipc.cjs:13 | mainFrame + role `teacher` | none | `{provisioned, active, classroomId, localActive, localClassroomId, audit:[{at,action,studentId,before,after}] (last 50)}` |
| `maintenance-toggle` | invoke | maintenance-ipc.cjs:19 | mainFrame + teacher **and** active classroom (`请先创建课堂`) | `(password:string, enable:boolean)` | `maintenance.status()`; throws `Maintenance is not provisioned by the host owner` / `Maintenance authentication failed` / `Too many maintenance attempts` (5 per 60 s) |
| `maintenance-correct` | invoke | maintenance-ipc.cjs:26 | mainFrame + teacher + active classroom + `maintenance.requireActive(currentClassroomId)` | `(action:"window"\|"connection"\|"attendance"\|"check", payload)` (payload built by `maintenance-payload.js`) | `{ok:true, action, result:<full §3.1 document>, audit:{at,action,studentId,before,after,reason}}` |
| `student-maintenance-status` | invoke | student-maintenance-ipc.cjs:10 | mainFrame + role `student` | none | `maintenance.status()` |
| `student-maintenance-authenticate` | invoke | :14 | mainFrame + student | `password:string` | `{ok:true, scope:"local-host-owner", classroomId:null, …status()}` |
| `student-maintenance-revoke` | invoke | :20 | mainFrame + student | `password:string` | `{ok:true, …status()}` |
| `student-maintenance-export-diagnostics` | invoke | :26 | mainFrame + student + `requireLocalActive()` | none | `{ok:true, path}` or `{ok:false, canceled:true}` (dialog+`diagnostics.exportTo`) |
| `server-profiles-status` | invoke | server-profile-ipc.cjs:69 | mainFrame + role `teacher` | none | `{schema:"uuuclass.server-profile/1", profiles:[publicProfile], selectedId, selected, startupSelectedId, restartRequired, readiness}` |
| `server-profiles-save` | invoke | :70 | teacher; refuses while a classroom is active and profile is selected | profile object (+`clearProtected[]`) | status() |
| `server-profiles-select` | invoke | :91 | teacher; no active classroom | `id` | status() |
| `server-profiles-delete` | invoke | :99 | teacher; no active classroom | `id` | status() |
| `server-profiles-check` | invoke | :110 | teacher | none | `status().readiness` |
| `server-profiles-export` | invoke | :111 | teacher | none | pretty JSON string (`publicExport`) |
| `server-profiles-choose` | invoke | :112 | teacher; no active classroom; needs `dialog.showOpenDialog` | none | `{profiles:[publicProfile], selectedId, bytes}` or `null` |
| `server-profiles-confirm` | invoke | :133 | teacher; no active classroom | `replace:boolean` | status() |
| `server-profiles-cancel` | invoke | :132 | teacher | none | `true` |
| `server-profiles-import` | invoke | :153 | teacher; no active classroom; `confirmed===true` | `(value:string ≤256 KiB, confirmed:boolean, replace?:boolean, clearProtected?:string[])` | status() |

**Statistics channels: none exist.** Statistics are menu-driven and scheduler-driven only: `统计 → 保存统计文件…` / `打开统计文件（只读）…` (main.cjs:369-401), `promptStatisticsSave` on close/end/update-quit, and a background snapshot writer `statistics-temp/statistics-temp-YYYYMMDD-HHMMSS.json` (max 3, `statistics.cjs:175-192`) plus `statistics-prompted.json` bookkeeping (main.cjs:572-584). A native host must expose these as UI actions, not IPC.

### 1.5 Media

| Ch | Dir | Site | Guard | Args | Returns |
|---|---|---|---|---|---|
| `media-control` | invoke | app-main.mjs:30 (teacher host), :92 (remote student) | mainFrame; teacher host requires `roles.has`; host: `state` any role, `sources`/`start`/`stop`/`continue` teacher only. Remote: role `student` and **only** `state` | `(op:"state"\|"sources"\|"start"\|"stop"\|"continue", args?)`; `start` takes `{sourceToken}` | host `state` → full media snapshot; `sources` → `[{token,label}]`; start/stop/continue → `ClassroomMedia` snapshot. remote → `{state, mode, reason, …}` public view |
| `media-frame-ack` | invoke | app-main.mjs:29 / :91 | mainFrame + role `student` | `key:string` (`"<generation>:<decodedOrdinal>"`) | `undefined`; resolves the pending present promise (900 ms deadline, app-main.mjs:26/:81) |
| `uuu-media-state-v1` | **on** | app-main.mjs:41 (host: broadcast to all windows), :72 (remote: to sender) | — | `state` object (`{state, mode, reason, classroom, broadcast, broadcastGeneration, assignment{worker,generation,workerGeneration,appId,noRoom}, mustStop, framePresented?, receiverStatus?}`) | consumed by `media-ui.js:107,133` |
| `uuu-media-frame-v1` | **on** | app-main.mjs:27 / :80 | — | `{generation, decodedOrdinal, width:1920, height:1080, bgra:Uint8Array(1920*1080*4), key}` | `media-ui.js:134-164` paints BGRA→RGBA then ACKs |

### 1.6 Main→renderer UI events

| Ch | Dir | Site | Payload | Consumer |
|---|---|---|---|---|
| `show-panel` | on | main.cjs:305 (`open()` menu clicks) | `name` filtered in preload to `import`\|`members`\|`server-profile`\|`about` | `ui.js:815` `dispatchPanel` |
| `local-save-and-close` | on | main.cjs:139, :443 | — | `ui.js:435` (save then `saveAndCloseDone`/`Cancelled`) |

---

## 2. `command` operations

All ops enter `Gateway.command(role, client, op, args)` (gateway.cjs:136). Every op first runs `domain.tick()` (`domain.cjs:492,569`); `args` must be a plain object (`Invalid arguments`); unknown name → `Unknown operation`. Teacher results are post-processed by `Gateway.teacherState` (gateway.cjs:30-40): `recoveryWarning`, per-class `capacity`, `materials[].data` stripped, `thumbnails` deleted. Local student results are `Gateway.studentView` (gateway.cjs:41-106) plus `sessionToken`/`resumeCredential`.

### 2.1 Teacher operations (`role === "teacher"`)

| op | Args (`*` required) | Validation / preconditions | Effect |
|---|---|---|---|
| `state` | none | — | read-only snapshot (§3.1) |
| `create` | `title*` | non-empty string ≤10000; no un-ended last class (`End current classroom first`); `teacherVersion` injected by IPC | pushes class `{id, title, roster:[], sessions:{}, attendance:[], checks:[], materials:[], windowPolicy:{global:false,onTop:false,overrides:{}}, checkDurationSeconds:10, teacherVersion, studentVersions:{}, maintenanceAudit:[], adminConnection:{}, adminWindow:{}, exercises:[]}`; clears `gateway.bindings` |
| `prepare` | `title*`, `minutes*`, `html*`, `css*` (+`cssPolicy?`, `cssFilename?`, `startMode?`, `source?`) | title ≤10000; minutes 0<m≤240; html+css ≤200000; cssPolicy ∈ choice/internal/external; `source` must reference an existing submission | append `{...args, id}` to `library` |
| `deleteDefinition` | `definition*` | — | remove library entry |
| `roster` | `text*` | split on `[\s,;]+`; every id `/^\d{1,32}$/`; unique; ≤120 | replaces `roster` and `students` (`{studentId, name:null}`) |
| `importRoster` | `records*: [{id:string\|null, name:string\|null}]` | ≤120; id `/^\d{1,32}$/`; unique; name ≤200; missing id → `"unknown:"+uuid` key | replaces `roster` and `students` |
| `publish` | `title*`, `minutes*`, `html*`, `css*` (+`cssPolicy?`, `cssFilename?`, `startMode?`, `source?`) | as `prepare`; no open exercise (`End active exercise first`) | pushes exercise `{id,title,html,css,source,startMode,cssPolicy,cssFilename,deadline:now+minutes*60000,drafts:{},participants:roster∪sessions,submissions:{},closed:false}` |
| `stop` | `exercise*` | exercise exists | close exercise; every draft without submission becomes `{...draft, at, automatic:true}` |
| `end` | none | active class | close exercises + attendance rounds, `recordRemoval` for every session, reset `windowPolicy`, revoke join capabilities, `ended = now` |
| `attendance` | none | active class | closes any open round, pushes `{id, started, until:now+checkDurationSeconds*1000, confirmations:{}, participants:roster∪sessions}` |
| `closeAttendance` | `check*` | round exists | `closed = now` |
| `setCheckDuration` | `seconds*` | int 1…86400 | `checkDurationSeconds` |
| `check` | `trigger:"manual"\|"automatic"` (+`participants?:string[]`) | no other non-finalized check with `until > now`; `automatic` requires explicit `participants`; targets must be current | pushes `{id,started,until,trigger,participants,delivered:{},confirmed:{},declined:{},lastJoinAt:{sessionIds:now},lastDisconnectAt:{}}` |
| `windowPolicy` | `{global?,onTop?}` **or** `{studentId*, mode:"follow"\|"enable"\|"exempt"}` | mode whitelist | class-wide flags or per-student override (mode `follow` deletes the override) |
| `disconnect` | `id*`, `token?`, `reason?`, `revoke?` | if `token` given it must equal `sessions[id]` | `recordRemoval` → retires session, deletes presence/challenge, appends `events[]` entry, revokes resume credentials unless `revoke===false` |
| `setVersion` | `version*`, `studentId?` | truncated to 40 | `teacherVersion` or `studentVersions[studentId]`; internal (no-op when unchanged) |
| `addMaterial` | `name?`, `type*`, `size?`, `data*` (base64, no data-URL prefix) | type ∈ png/jpeg/webp/bmp/gif; data ≤900000 chars | pushes `{id,name,type,size,created,data}`; keeps last 30 |
| `getMaterial` | `material*` | material exists | returns the raw material object (with `data`) — **not** a snapshot |
| `confirm` / `checkAck` / `checkRespond` / `draft` / `submit` / `thumbnailUpload` / `activity` / `heartbeat` / `present` / `join` / `resume` | see §2.2 | domain session checks apply to the passed `args.id/token` | these are the same domain paths; a teacher call only works when it supplies a live student id+token, so they are effectively student-only |

### 2.2 Student operations — local gateway (allowed set, gateway.cjs:1-14 + `getMaterial`)

| op | Args | Behaviour |
|---|---|---|
| `join` | `id*`, `name?`, `token*` | admission via `Gateway.admit` (gateway.cjs:109): exact roster name match → `join`; else `joinUnknown` yields an `unmatched:<uuid>` identity + `resumeCredential`. Binds `client`; `markCheckPresence(id,"join")`; throws `Attendance confirmation pending` when the seat challenge fired. Returns view + `sessionToken` + `resumeCredential` |
| `resume` | `credential*` (64 hex), `classroom*`, `token*` | `domain.act("resume")`; rebinds; refused if credential revoked or another connection owns it (`Identity already active`) |
| `state` | `appVersion?` | records `studentVersions[id]`, `heartbeat`, returns student view (§3.2); if the session was invalidated it returns the view with `notice` instead of throwing (gateway.cjs:147-153) |
| `activity` | `id*`, `token*`, `pendingSave?`, `submitting?` | presence hints for seat reclamation only; never counts as attendance |
| `heartbeat` | `id*`, `token*` | `lastSeen` only |
| `present` | `id*`, `token*`, `challenge*` | answers a seat challenge; clears `challenges[id]`; persisted immediately |
| `confirm` | `id*`, `token*`, `check?` | attendance confirmation for the open round (default: latest); `Attendance check expired` past `until` |
| `checkAck` | `id*`, `token*`, `check?` | marks `delivered[id]` |
| `checkRespond` | `id*`, `token*`, `check?`, `decision*:"confirm"\|"decline"` | marks `confirmed[id]`/`declined[id]` (first write wins) |
| `draft` | `id*`, `token*`, `exercise*`, `html*`, `css*`, `version?`, `cssMode?`, `cssFilename?` | writes `drafts[id]`; cssMode inferred when absent (gateway.cjs:224-235); `version` must be a strictly increasing int if supplied (`Stale draft version`) |
| `submit` | as `draft` | writes draft then immutable `submissions[id]` `{...draft, at, automatic:false}`; a second submit of a closed exercise returns the immutable snapshot (`immutable-submission`) |
| `thumbnailUpload` | `id`/`token` implied by binding, `exercise*`, `version*`, `image*`, `width*`, `height*` | requires an existing submission with equal `version`; image `data:image/(png\|jpeg);base64,…` ≤180 KiB; raster header must match declared type and `width/height`; dimensions must be 1280×720 or 960×540 |
| `getMaterial` | `material*` | returned as `{ok:true, material}` (not a view); allowed to any bound student |

### 2.3 Student operations — remote transport

`studentProxy.command` (student-client.mjs:548) intercepts `join`, `resume`, `state`, `activity`, `heartbeat` locally; everything else goes to the transport client and then `createClassroomAuthority.command` (authority.mjs:429).

Authority-permitted set (authority.mjs:523): `draft`, `submit`, `confirm`, `present`, `checkAck`, `checkRespond`, `getMaterial`, `thumbnailUpload`, plus special-cased `state`, `mediaDemand`, `mediaRelease`, `mediaStatus`, `mediaGrantClaim`, `mediaGrantRenew`, `mediaGrantRetire`. Anything else → `UNKNOWN_OPERATION` (`operation is not permitted`).

| Operation | Extra network-only requirements | Result envelope |
|---|---|---|
| `state` | `args.activity {pendingSave,submitting}` and `args.appVersion` are applied as side effects (authority.mjs:491-517) | `{ok:true, readOnly:true, durableCommit:false, result:<view>, revision}` |
| `draft` / `submit` | `version` must be a positive safe integer (`MALFORMED_REQUEST`); `expectedRevision` optional and must equal current revision (`STALE_REVISION`); `operationId` dedupe against receipts (`OPERATION_CONFLICT`, `duplicate:true`) | `{ok:true, readOnly:false, durableCommit:true, duplicate, immutable, result:<view>, revision}` |
| `getMaterial` | — | `{ok:true, result:{material}}` |
| media ops | require `media` provisioned | `{ok:true, readOnly:true, result:{grant}\|{...view, media}}` |
| all | authority failure mapping (authority.mjs:10-25) to `OPERATION_CONFLICT`, `STALE_REVISION`, `SESSION_REVOKED`, `CLASSROOM_FULL`, `ADMISSION_FAILED`, `EXPIRED`, `COMMIT_UNCONFIRMED`, `AUTHORITY_ERROR` | `{ok:false, error:{code,message}, revision}` |

### 2.4 Maintenance/admin guard

`adminConnection`, `adminAttendance`, `adminCheck`, `adminWindow` are **domain operations but not command operations**:

1. main.cjs:864 rejects any `command` op starting with `admin` before role lookup.
2. gateway.cjs:139 rejects them again on the teacher path.
3. The only reachable path is `maintenance-correct` → `maintenance.correct` → `Classroom.act("admin…")` (maintenance.cjs:131-141), gated by `requireActive(currentClassroomId)` which re-reads `userData/maintenance.json` on every call.
4. Domain validation (domain.cjs:838-897): `reason` required (≤300), `studentId` must be a known identity, audit entry appended to `maintenanceAudit` (last 200). `adminCheck` only for already-finalized checks; `adminWindow` modes `follow|enable|exempt`; `adminConnection` statuses `connected|disconnected|clear`; `adminAttendance` flips `check.confirmations[studentId]`.

---

## 3. Authoritative `state` document

### 3.1 Teacher view (the render schema)

`Classroom.stateSnapshot()` = `structuredClone(this.s)` with each class's `thumbnails` deleted (domain.cjs:335-339). `Gateway.teacherState` then adds/removes fields (gateway.cjs:30-40).

Top level:

| Field | Type | Notes |
|---|---|---|
| `classes` | `Class[]` | append-only history; live class = `classes.at(-1)` when `!ended` |
| `library` | `Definition[]` | question bank: `{id, title, minutes, html, css, cssPolicy, cssFilename, startMode, source?}` |
| `revision` | number | incremented on every durable save |
| `receipts` | `{[key]: {digest, operation, at, revision, classroomId, identityKey}}` | idempotency ledger; pruned (see §5) |
| `joinCapabilities` | `{[sha256(token)]: {classroomId, route, createdAt, expiresAt, revoked?}}` | teacher-issued join grants |
| `identitySalt` | hex string | HMAC salt for `identityRef` |
| `recoveryWarning` | boolean | **added by gateway** — `domain.recovered` (classroom.json was corrupt and .bak restored) |
| `media` | object | **added by main.cjs** `mediaMain.after` (`ClassroomMedia.snapshot`): `{state, mode, reason, classroom?, broadcast?, broadcastGeneration?, assignment?, mustStop?}` |

`Class`:

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `title` | string | |
| `ended` | number \| undefined | epoch ms when ended |
| `roster` | string[] | student ids in import order (≤120) |
| `students` | `{[id]: {studentId:string\|null, name:string\|null}}` | |
| `unmatched` | `{[key]: {label:"未知N号", claimedId, claimedName, created}}` | `key` = `"unmatched:<uuid>"` |
| `identityArchive` | `{[id]: {studentId, name}}` | frozen copy of former identity records |
| `sessions` | `{[identityId]: token}` | live seat → opaque session token (teacher UI passes this to `disconnect`) |
| `retiredSessions` | `{[sha256(token)]: true}` | replay fence |
| `resume` | `{[sha256(credential)]: {id, revoked:boolean}}` | |
| `presence` | `{[id]: {participantId, joined, lastSeen, lastActivity, meaningful?, pendingSave?, submitting?}}` | |
| `challenges` | `{[id]: {token, until, id}}` | seat-confirmation challenge; `id` is what students answer |
| `events` | `[{id, type:"participant-removal", classroomId, participantId, recordId, sessionGeneration, reason, at}]` | removal audit; UI shows last 5 |
| `attendance` | `AttendanceRound[]` | |
| `checks` | `Check[]` | classroom spot-checks (distinct from attendance) |
| `exercises` | `Exercise[]` | |
| `materials` | `Material[]` | |
| `windowPolicy` | `{global:boolean, onTop:boolean, overrides:{[id]:"enable"\|"exempt"}}` | |
| `checkDurationSeconds` | number | default 10, 1…86400 |
| `teacherVersion` | string | teacher app version |
| `studentVersions` | `{[id]: string}` | reported per student |
| `maintenanceAudit` | `[{at, action, studentId, before, after, reason}]` | last 200 |
| `adminConnection` | `{[id]: {status:"connected"\|"disconnected", at}}` | maintenance overlay |
| `adminWindow` | `{[id]: {mode, at}}` | maintenance overlay |
| `thumbnailRevision` | number | bumped on every accepted `thumbnailUpload` |
| `capacity` | `{roster, historicalUnknown, activeKnown, activeUnknown, total, remaining, limit:120}` | **added by gateway** |
| `thumbnails` | `{[exerciseId]: {[id]: {version,image,width,height,at}}}` | **deleted by gateway** — never in the document |

`AttendanceRound`: `{id, started, until, confirmations:{[id]:timestamp}, participants:string[], closed:number|false}`.

`Check`: `{id, started, until, trigger:"manual"|"automatic", participants:string[], delivered:{[id]:ts}, confirmed:{[id]:ts}, declined:{[id]:ts}, lastJoinAt:{[id]:ts}, lastDisconnectAt:{[id]:ts}, outcomes:{[id]:"confirmed"|"declined"|"missed"|"unknown"}, finalized:number|undefined}`.

`Exercise`: `{id, title, html, css, source?:{classroom,exercise,student}, startMode:"custom"|"blank"|"builtin", cssPolicy:"choice"|"internal"|"external", cssFilename, deadline, participants:string[], drafts:{[id]:Answer}, submissions:{[id]:Answer}, closed:boolean}`.

`Answer` (draft): `{html, css, cssMode:"internal"|"external"|"legacy", cssFilename, saved, version}`; submission adds `{at, automatic:boolean}` (`automatic:true` = auto-collected at close).

`Material`: `{id, name, type:"image/png"|"image/jpeg"|"image/webp"|"image/bmp"|"image/gif", size, created}` — `data` is **always stripped** in this document (fetch via `retrieve-material`/`getMaterial`).

Not present in the document (common mis-assumptions): `notices` (student view has `notice` string), `started` on the class, `deadline`/`responses` on attendance rounds (use `until`/`confirmations`), `deadline`/`responses` on checks (use `until`/`delivered`+`confirmed`+`declined`+`outcomes`), `online`/`status` on presence entries (derived by the UI: `online = sessions[id] && now - presence[id].lastSeen < 30000`, plus an `adminConnection` overlay, ui.js:944-952), and any per-class `thumbnails`.

### 3.2 Student view (`Gateway.studentView`, gateway.cjs:41-106)

| Field | Type | Notes |
|---|---|---|
| `notice` | string | release/expiry notice (`会话已释放或课堂已结束…`) |
| `check` | `{id, until, trigger}` \| null | latest check addressed to this identity, `until > now`, not answered |
| `challenge` | string \| null | seat-confirmation challenge id |
| `identity` | `{id, classroom, label}` \| null | `label` from `unmatched[id].label`, else null |
| `teacherVersion` | string | |
| `windowPolicy` | `{active, onTop, mode:"follow"\|"enable"\|"exempt"}` | derived: `active = mode==="enable" \|\| (mode==="follow" && global)`, `onTop` likewise; `exempt` → both false |
| `classes` | `[ClassView]` (exactly one, the last class) | |
| `library` | `[]` | always empty for students |
| `sessionToken` | string | added by `gateway.command` for local students (and persisted in `sessionStorage`) |
| `resumeCredential` | string | added on `join`/`resume` (also `localStorage.lastResume`) |
| `authorityRevoked` | `true` | only in `revokedView()` (student-client.mjs:252) |
| `media` | object | `{state, mustStop, assignment, reason}` from the media layer; `{state:"stopped",mustStop:true,assignment:null,reason:"teacher-authority-expired"}` when revoked |

`ClassView`: `{materials:[Material without data], id, title, ended, attendance:[{id,started,until,closed,confirmed}], exercises:[{id,title,html,css,cssPolicy,cssFilename,deadline,closed,drafts:{[me]:Answer},submissions:{[me]:Answer}}]}`.

Deliberately absent from the student view: `roster`, `students`, `sessions`, `presence`, `checks[]`, `capacity`, `events`, `identityArchive`, `retiredSessions`, `resume`, `receipts`, `joinCapabilities`, `identitySalt`, other students' drafts/submissions, `maintenanceAudit`.

### 3.3 UI consumption map (ui.js `update()`, :2064-2384)

| Document part | Consumer |
|---|---|
| `classes.at(-1)`, `.ended` | `c` selection; ended class is history, not live (:2076) |
| `capacity.*`, `roster.length` | status line (:2174-2182), members summary (:870) |
| `attendance.at(-1)` | status "签到 x/y" (:2187-2199); student confirm dialog (:1527) |
| `exercises.at(-1)`, `.closed`, `.deadline`, `.submissions` | countdown, gallery, editor load (:2161, :2200-2210, :2267) |
| `drafts[id]`/`submissions[id]` | editor content, `readOnly` lock, save-state label (:2283, :2314-2322, :2360) |
| `windowPolicy` | members policy checkboxes/select (:886-905, :971-980) |
| `checks[]` | members spot-check columns (:820-837) |
| `presence`, `sessions`, `identityArchive`, `adminConnection` | member state cell (:944-952) |
| `studentVersions` | members version column (:982) |
| `events` | participant notices (:2233-2249) |
| `library` | teacher question-bank select (:2676-2688) |
| `recoveryWarning` | teacher banner (:2143) |
| `notice`, `identity`, `challenge`, `check`, `teacherVersion` | student banners/dialogs (:2102, :2119, :1663, :1593, :2218) |
| `revision` (implicit) | gallery cache key uses `thumbnailRevision` (:2372-2382) |

---

## 4. Authority, transport, join bundle

### 4.1 `createClassroomAuthority({ classroom, gateway, options = {} })` — integration/authority.mjs:27

Options and defaults: `reconnectGraceMs` 30 000, `maxAdmissions` 512, `admissionTtlMs` 600 000, `requireJoinCapability` false (main.cjs:790-794 passes **true**).

Returned API:

| Member | Signature | Behaviour |
|---|---|---|
| `setTransport(t)` / `transport` | — | attaches the transport server for `revokeSession` calls |
| `admitJoin({classroomId, admissionId, resumeCredential?, studentId?, name?, socketId?, joinCapability?, route?})` | async | returns `{ok:true, sessionId, participantId, identityRef, generation, revision, resumeCredential, admissionId, snapshot, resumed?, idempotent?}` or `{ok:false, error:{code,message}}`. Enforces join capability, admission-secret retry binding (`claimDigest`), supersede on authenticated resume, `ID already has a session` |
| `command({session, socketId, operationId, operation, args, expectedRevision})` | async | §2.3 envelope. Also refreshes liveness (`heartbeat`), stores receipts, maps domain errors |
| `syncSession({session, socketId})` | async | `{ok:true, revision, snapshot}` or `{ok:false, error, revision}` |
| `releaseSession(sessionId, reason="released", socketId="")` | sync | releases the seat; socket-scoped |
| `onTransportDisconnect({session, socketId})` | sync | marks disconnected, `markCheckPresence(id,"leave")`, arms `reconnectGraceMs` release timer |
| `subscribeChanges(fn)` / `subscribeRemovals(fn)` | — | returns unsubscribe; events `{classroomId, revision, reason:"change"}` and `{sessionId, participantId, recordId, classroomId, reason, revision}` |
| `close()` | — | clears sessions/admissions/timers |
| `setMedia(m)` | — | enables media ops and `media` in views |
| `sessionCount`, `sessionFor(classroomId, identityId)` | — | diagnostics |

### 4.2 `startTeacherTransport({ authority, host="127.0.0.1", port=0, tls=null, limits={} })` — integration/teacher-host.mjs:13

Returns `{ endpoint: string ("http(s)://host:port"), port, transport, async close() }`. Creates an HTTP server (`allowLoopbackHttp: !tls`) or HTTPS server with `{cert,key}`, mounts `createClassroomTransportServer` (Socket.IO, protocol v1), registers it on the authority via `setTransport`, and resolves after `listen`.

### 4.3 Join bundle — integration/join-bundle.mjs

`JOIN_BUNDLE_VERSION = 1`; max serialized 64 KiB.

`createJoinBundle({endpoint*, classroomId*, certificatePem*, expiresAt*, route="", joinCapability=""})` → `{version:1, endpoint:url.origin, classroomId, certificatePem (normalized), fingerprintSha256, route(≤128), joinCapability, expiresAt, createdAt}`. Throws on non-HTTPS endpoint, embedded credentials, empty/oversized classroomId, invalid expiry, non-64-hex capability. Teacher host issues `expiresAt = now + 8 h` and a fresh capability per export (main.cjs:548-563).

`parseJoinBundle(value, {now=Date.now()})` → same fields plus `publicKeyPem`; validates JSON, version, PEM parse, fingerprint match (`教师证书指纹不匹配`), HTTPS, no credentials, classroomId, expiry, and normalizes `joinCapability` (invalid → `""`).

Also exported: `certificateFingerprint(pem)`.

### 4.4 `createStudentTransportProxy({dataDir, appVersion="", limits={}, connectTimeoutMs=8000})` — integration/student-client.mjs:213

| Member | Signature | Behaviour |
|---|---|---|
| `configure(bundle)` | sync | parses bundle, closes previous client, derives scope, (re)opens credential + pending stores, `ensureAdmissionId()`, creates transport client with pinned `ca`, hooks events, `connect()`; returns `status()` |
| `status()` / `info()` | — | §1.2 `join-status` shape; `phase` from client state + `lastError` + `revoked`; appends corrupt-file and unresolved/archive notes to `message` |
| `command(role, clientKey, op, args)` | async | role must be `student`; `join`/`resume` → `admittedJoin`; `state` → poll (returns cached view + notice on failure); `activity` → records hint, returns `{ok:true}`; `heartbeat` → `{ok:true}`; else `send(op,args)` which returns the view (or the raw response for `getMaterial`) |
| `claimMediaGrant(binding)` / `renewMediaGrant(id,binding,proof)` / `retireMediaGrant(id,binding,proof)` | async | media grant operations over the authenticated transport |
| `authorityAge()` | — | ms since last successful authenticated command (`performance.now()` based) |
| `expireTeacherAuthority()` | — | retires the view (`课堂已结束：教师连接超时…`), closes client, returns revoked view |
| `listPendingArchive()` | — | current identity's archive items only |
| `dismissPending(id)` | — | boolean |
| `getView()` | — | last authoritative view |
| `close()` | — | sets closed, closes client |

`ScopedCredentialStore(file)` — fields `resumeCredential`, `admissionId`, `claimDigest`, `suppressResume`; methods `persist`, `ensureAdmissionId(claimDigest)`, `rotateAdmissionId`, `get/setResumeCredential`, `get/setAdmissionId`, `clear`.

`ScopedPendingStore(file, max=16, maxArchive=50)` — `Map` of `pendingKey → {envelope,status,at,classroomId,identityRef}`; methods `persist`, `persistArchive`, `size`, `get/set/delete/entries/clear`, `archive(entry,reason,error)` (false when full), `listArchive`, `dismiss(id)`, `archiveFull`.

### 4.5 Persisted files

User data dir = `app.getPath("userData")` (overridable by `UUUCLASS_TEST_USER_DATA`, main.cjs:35-37).

| File | Writer | Content |
|---|---|---|
| `classroom.json` (+`.tmp`, `.bak`, `.corrupt`) | `domain.cjs:340-389` | full teacher state (§3.1 minus derived fields); `.bak` previous good copy; `.corrupt` preserved bad file when recovery happens |
| `statistics-temp/statistics-temp-YYYYMMDD-HHMMSS.json` (max 3) | `statistics.cjs:175` | student statistics snapshot, schema `uuuclass.student-statistics.v1`, `kind:"student-statistics"` |
| `statistics-prompted.json` | main.cjs:578-584 | `string[]` of classroom ids already prompted |
| `materials/<sanitized-id>.<png\|jpg\|webp\|bmp\|gif>` | `material-cache.cjs:13` | cached retrieved classroom images (≤700 000 B) |
| `logs/diagnostics.log` (+`.1`, `.2`) | `diagnostics.cjs:33-60` | JSON-lines log, 512 KiB rotation, 3 kept |
| `server-profiles.json` | `server-profiles.cjs:32,117` | teacher server profiles, schema `uuuclass.server-profile/1` |
| `maintenance.json` | **read only** (`maintenance.cjs:11`) | owner-provisioned `{enabled, salt, hash, N, r, p}` |
| `transport-credentials-<scope>.json` | `ScopedCredentialStore` | `{resumeCredential, admissionId, claimDigest}` |
| `transport-pending-<scope>.json` | `ScopedPendingStore` | `[[pendingKey, entry], …]` |
| `transport-pending-<scope>.json.archive.json` | `ScopedPendingStore` | `[{id, reason, at, error, entry}]`, ≤50 |
| `transport-pending-<scope>.json.overflow-<ts>` | `ScopedPendingStore` constructor | surplus entries beyond `max` (never silently dropped) |
| `<any of the above>.corrupt-<ts>` | `readJson` (student-client.mjs:25-36) | preserved unreadable file |

`<scope> = sha256(JSON({fingerprint: bundle.fingerprintSha256, classroom: bundle.classroomId}))[0:20]` — deliberately **not** keyed by endpoint, so a relay port change preserves credentials and pending work (student-client.mjs:42-55).

---

## 5. Asynchronous behaviour, polling, timings

| Constant | Value | Site | Meaning |
|---|---|---|---|
| `service.tick()` interval | 500 ms | main.cjs:1056 | closes attendance rounds and exercises at `until`/`deadline`, finalizes checks |
| statistics scheduler tick | 500 ms loop; snapshot every 600 000 ms; retry 60 000 ms | main.cjs:1062, statistics.cjs:216-252 | temp snapshots only for a live class |
| UI refresh | 1 000 ms | ui.js:2544-2548 | `update()` → `command("state")`; while a student is dirty, an auto `draft` runs in the same tick |
| teacher countdown refresh | 250 ms | ui.js:1143 | reads `checkDurationSeconds`, `attendance.until`, `checks[].until` from the last state |
| members dialog re-render | 1 000 ms | ui.js:1065-1067 | suppressed for 2.5 s after user interaction (:855) |
| student attendance/check countdown | 250 ms | ui.js:1589, :1653 | also closes the dialog at expiry |
| question-bank refresh | 1 000 ms | ui.js:2688 | |
| `inactiveMs` | 300 000 ms | domain.cjs:31 | seat reclamation for unknown identities |
| `confirmMs` (seat challenge) | 15 000 ms | domain.cjs:32 | `challenges[id].until` |
| `maxReceipts` / per identity / draft window / retention | 6000 / 64 / 16 / 1 800 000 ms | domain.cjs:33-36 | receipt pruning; exhaustion → `Receipt retention exhausted` → `COMMIT_UNCONFIRMED` |
| `MAX_STUDENTS` | 120 | domain.cjs:4 | `Classroom full` |
| default `checkDurationSeconds` | 10 s | domain.cjs:63, :601 | teacher-settable 1…86400 |
| join capability lifetime / max active | 8 h / 4 | main.cjs:548, domain.cjs:276 | new capability per export; older ones pruned |
| `reconnectGraceMs` | 30 000 ms | authority.mjs:28 | transport disconnect → seat released after grace unless reconnected |
| `admissionTtlMs` / `maxAdmissions` | 600 000 ms / 512 | authority.mjs:29-30 | admission retry secrets |
| transport `pingTimeoutMs` / `pingIntervalMs` | 20 000 / 25 000 ms | transport.mjs:36-37 | socket.io liveness |
| transport `ackTimeoutMs` | 10 000 ms | transport.mjs:38 | every command/join ACK |
| `maxPendingCommands` | 64 (proxy caps to `min(limit,16)`) | transport.mjs:39, student-client.mjs:273 | pending queue bound → `RATE_LIMITED` |
| `pendingRetentionMs` | 1 800 000 ms | transport.mjs:40 | older pending ops are archived, never replayed |
| command rate window | 1 000 ms / 200 commands | transport.mjs:41-42 | server-side throttle |
| `connectTimeoutMs` / connect poll | 8 000 ms / 50 ms | student-client.mjs:217, :240-247 | `waitConnected` |
| reconnect backoff | `reconnectionDelayMax: 5 000 ms` | transport.mjs:546 | socket.io automatic reconnect |
| media heartbeat loop | 500 ms | app-main.mjs:45, :94-112 | `media.heartbeat()`, `r.tick()`, `media.tick()` |
| media frame ACK deadline | 900 ms | app-main.mjs:26, :81 | renderer must ACK each frame |
| media receiver pause / authority expiry / resume | age > 6 000 ms pause, > 30 000 ms expire, < 1 000 ms resume | app-main.mjs:96-111 | `proxy.authorityAge()` |
| teacher media lease / grant | 6 000 ms / 2 700 000 ms | coordinator.mjs:6 | `leaseMs`, `grantMs`; receiver stops when lease is stale |
| idle warning | 30 000 ms idle → `idle-warning` with 10 s countdown | coordinator.mjs:84, app-main.mjs:42 | dialog "电脑已30秒无操作，10秒后停止广播" |
| update-save handshake timeout | 60 000 ms | main.cjs:140-145 | resolves `false` (abort update) |
| draft/submit UI `saving` guard | in-process | ui.js:1898-1913 | one in-flight save; a queued `submit` is retried or stashed in `sessionStorage` |

Events/polling the UI relies on:

| Source | Mechanism | UI use |
|---|---|---|
| Deadline/countdown | client-side recompute from server timestamps on 250 ms/1 000 ms timers; no server push | attendance/check/exercise countdowns |
| Join status | polled inside every `update()` (1 000 ms) — `joinStatus()` | `joinStatus` text, `pendingArchive` visibility, material-cache retry after `phase==="ready"` (:2123-2140) |
| Transport state | `uuu-media-state-v1` push for media; transport-phase only via polled `join-status` | window-policy application gated on `phase==="ready"` (`window-policy-client.js:13`) |
| Teacher transport info | polled `transport()` inside `update()` when teacher | status line "学生端连接 <endpoint>" (:2077-2083, :2219-2226) |
| Local dirty flag | `setLocalDirty` fire-and-forget on every buffer change | window-close/update prompts |
| Domain changes | no IPC push for classroom data; all changes surface through the 1 000 ms `state` poll | everything |

Reconnection semantics exposed to the UI: `phase` ∈ `unconfigured`, `connecting` (TCP up, not yet synced), `ready`, `revoked`, `error`, `identity-mismatch` (TLS/cert failure), `disconnected`; plus `message` prose, `unresolved.{expired,rejected,quarantined}` counts, `archived`, `archiveFull`. Recovery order after reconnect: `resumeAndSync` with the stored resume credential (rotating the admission id), else `join` with the stored admission id and last claims, then `resync()` and pending reconciliation. A revoked/expired sync (`classroom:sync state:"revoked"|"expired"`) immediately retires the view and blocks rejoin until the student imports new join information.

---

## 6. Electron-only dependencies to delegate to a native host

| Electron API | Exact call site | What a headless core must delegate |
|---|---|---|
| `require("electron")` bundle (`app, BrowserWindow, ipcMain, Menu, dialog, shell, nativeImage, powerMonitor, clipboard`) | main.cjs:1 | host object injection |
| `app.setPath("userData")` / `app.getPath("userData")` | main.cjs:36 (set), 71, 567, 572, 585, 597, 645, 765, 769 (get) | data-dir resolution |
| `app.getVersion()` | main.cjs:569, 623, 869, 870 | product version |
| `app.whenReady()` / `before-quit` / `second-instance` | main.cjs:565, 586, 689, 740, 940, 1078 | lifecycle hooks |
| `ipcMain.handle(...)` (all classroom channels) | main.cjs:185-1044; maintenance-ipc.cjs:34; student-maintenance-ipc.cjs:10-26; server-profile-ipc.cjs:180; app-main.mjs:29-30, 91-92 | IPC transport |
| `dialog.showOpenDialog` | main.cjs:110, 207, 224; server-profile-ipc.cjs:116 | file-open picker |
| `dialog.showSaveDialog` | main.cjs:86, 240, 357, 1035; student-maintenance-ipc.cjs:29 | save-as picker |
| `dialog.showMessageBox` | main.cjs:122, 151, 167, 250, 377, 392, 412, 432, 1065; app-main.mjs:42 | modal prompts (dirty-discard, statistics, idle-warning, snapshot error) |
| `new BrowserWindow` (main UI) | main.cjs:96 (statistics viewer), 294 (`open`) | window creation, menus, close interception |
| `new BrowserWindow` (offscreen thumbnails) + `capturePage` + `executeJavaScript` | thumbnails.cjs:6, 71-82, 99-101, 102-105 | thumbnail rendering service |
| `session.fromPartition("thumbnail-isolation").webRequest.onBeforeRequest` | thumbnails.cjs:13-21 | network isolation for thumbnail renderer |
| `nativeImage.createFromPath` | main.cjs:229 | image decode (local image) |
| `nativeImage.createFromBuffer` / `.resize` / `.toPNG` | main.cjs:613-615, 921-932 | image decode/downscale/re-encode |
| `clipboard.writeText` / `readText` | main.cjs:1023, 1026 | clipboard |
| `webUtils.getPathForFile` | preload.cjs:17 | drag-and-drop absolute path resolution |
| `BrowserWindow.fromWebContents` | main.cjs:262, 267, 282, 633, 887 | window lookup for per-window state |
| `BrowserWindow.getAllWindows` | main.cjs:747, 754, 838, 846, 850, 1083; app-main.mjs:41; ui-side tests | broadcast/quit logic |
| `win.webContents.send` | main.cjs:139, 305, 443; app-main.mjs:27, 41, 72, 80 | push events (`show-panel`, `local-save-and-close`, media state/frame) |
| `win.setFullScreen` / `setAlwaysOnTop` | main.cjs:635-636 | window policy enforcement |
| `win.webContents.setWindowOpenHandler` / `will-navigate` / `will-frame-navigate` | main.cjs:468-472; thumbnails.cjs:85-86; main.cjs:103 | navigation lockdown |
| `Menu.buildFromTemplate` / `Menu.setApplicationMenu` / `win.setMenu` | main.cjs:306, 424, 425, 102 | application menu (including statistics and diagnostics entries) |
| `shell.openPath` | main.cjs:352 | open log folder |
| `powerMonitor.getSystemIdleTime()` | main.cjs:828 → app-main.mjs:16 → coordinator.mjs:76 | idle detection for broadcast stop |
| `process.resourcesPath` (packaged media runtime root) | main.cjs:67, 778-780 | runtime asset location |

`preview.js`, `css-policy.cjs`, `domain.cjs`, `gateway.cjs`, `review.cjs`, `statistics.cjs`, `local-document.cjs`, `window-policy-client.js`, `maintenance-payload.js` are Electron-free (pure Node/browser JS) and can run unchanged in a headless core.

---

## 7. Ambiguities / not fully determined

1. `import-join`, `pending-archive`, `dismiss-pending` are only registered in the remote-student process; in the teacher host they reject with Electron's no-handler error, which `ui.js` swallows. No single source states whether the native client should register inert handlers or omit them.
2. `copy-join-text` returns `length` and a `copied` boolean; there is no verification that the clipboard was not subsequently mutated — the read-back is immediate and not authoritative.
3. `send-image` returns a raw teacher state document with no `ok` field, while `ui.js:1159` tests `result?.ok === false`; success/failure is therefore inferred from the absence of `false`. The same holds for `import-roster` and `thumbnailUpload`'s enclosing `submit-thumbnail`.
4. `submit-thumbnail` exists twice (teacher-host local student window vs remote student) with identical validation but different backing stores (`gateway` binding vs transport session); the local variant injects the binding's `id`/`token` itself, so the renderer contract is identical but the failure modes differ (`Invalid session` vs `image-bound`).
5. `maintenance-toggle` requires an active classroom even for the deactivate branch (`teacher(event)` is called first), so maintenance cannot be switched off from an idle teacher window — presumably intentional, but not documented.
6. `student-maintenance-authenticate` passes `classroom?.current?.()?.id || ""`; in the remote-student process `classroom` is `null` so the local scope is always classroom-less, while the teacher host passes the real classroom id. The intended scoping of the "local owner" session across the two processes is not stated.
7. `state` includes `receipts`, `joinCapabilities` and `identitySalt` in the teacher document. They are teacher-visible only, but nothing marks them internal; a native renderer could accidentally display or log capability hashes.
8. `media-control("state")` is allowed for both roles in the teacher host, but the remote-student handler only accepts `state`; there is no channel for a student to request `sources`, and no documented intent to add one.
9. Media `assignment.appId`, `workerGeneration`, `privateBinding` and `receiverStatus` are produced by the media coordinators but only `media-ui.js` consumes a subset; the authoritative set of fields a native host must reproduce is not fixed anywhere.
10. The `statistics` feature has no IPC surface at all, so "statistics channels" exist only as menu actions plus the 10-minute temp snapshot writer; whether the native client should expose equivalent menu commands or a headless snapshot-only mode is undecided in source.
