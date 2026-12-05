# Electron Integration

The module is a long-lived child process. Electron owns its lifecycle and loads
only the module's loopback presentation URL for display. The teaching
application must not implement capture, signaling, routing or WebRTC itself.

## Process supervision

1. Spawn `uuuclass-p2p.exe` with `--capture-process <piik-capture.exe>` and an
   optional `--log-file`.
2. Keep stdin for NDJSON requests and parse stdout as NDJSON only.
3. Route stderr to the module's diagnostic log; never parse it as protocol.
4. On unexpected exit, stop the presentation view, report `module.error` to the
   teacher/student UI, and restart within a bounded policy chosen by UUUCLASS.
   Do not create parallel module instances for the same role.
5. On application quit, send `module.shutdown`, wait for the response or a
   bounded timeout, then terminate and reap the process.

A minimal example is in [examples/electron/main.mjs](../examples/electron/main.mjs).

## Presentation view

The module returns `presentationUrl` for the host or viewer. Load it in an
isolated Electron view:

```js
const view = new WebContentsView({
  webPreferences: {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    preload: undefined,
  },
});
window.contentView.addChildView(view);
view.webContents.loadURL(presentationUrl);
```

The page is served from `127.0.0.1` with a random token, requires the token for
HTTP and WebSocket access, checks its Origin, sets a restrictive CSP and denies
framing. Do not add a preload, do not expose IPC objects to the page, and do not
disable web security. The page has no external network dependency.

The page is a presentation component, not a teaching surface. Keep the course
roster, exercises and submissions outside it.

## Request/response handling

Use one in-flight map keyed by the caller's request ID. Validate
`version === 1`, `ok`, `error.code` and event names before changing UI state.
Do not infer media readiness from a WebSocket or signaling state; use
`media.firstFrame` from the isolated view for decoded playback.

Host:

```js
const response = await request(moduleProcess, "host.start", {
  classroomId,
  source,
  bind: { address: "0.0.0.0", port: 0 },
  video: { width: 1920, height: 1080, framerate: 10, bitrate: 1_000_000, codec: "auto", degradationPreference: "maintain-resolution" },
  relay: { enabled: true, capacity: 3, class: "preferred" },
  requireParticipantAuthorization: true,
  nat: { localStun: true, localStunPort: 3478, stunSurveyUrls: [], portMapping: false },
  presentation: true,
});
```

Viewer:

```js
const response = await request(viewerProcess, "viewer.join", {
  classroomId: hostJoin.classroomId,
  endpoint: hostJoin.endpoint,
  roomId: hostJoin.roomId,
  viewerGrant: hostJoin.viewerGrant,
  relay: { enabled: true, capacity: 3, class: "fallback" },
  presentation: true,
});
```

The viewer grant is a room-level media credential, not a student ID. Keep it out
of the teaching-domain database and logs. Treat `classroomId` as an opaque
correlation value issued by the host start response. When participant
authorization is required, call `host.authorizeViewer` before admitting a
student, pass the returned `participantId`/`participantToken` in `viewer.join`,
and call `host.removeViewer` when the teaching application revokes that student.
Do not reuse the shared grant as an individual authorization decision.

## Status and capability UI

- `media.getStatus` exposes separate `signalingConnected`, `transportConnected`,
  `encodedMediaReceived`, `decoderReady`, `firstFramePresented` and
  `playbackState` facts. Do not map `upstreamReady` directly to "playing".
- `media.firstFrame` supplies the presented-frame evidence that changes
  `playbackState` to `playing`.
- `media.interrupted` and `media.recovered` mark an upstream loss and its later
  encoded-media recovery.
- `relay.getStatus` supplies measured class, current parent, downstream count,
  remaining capacity and quality where available.
- `relay.capability` tells the UI that the local class changed.
- `route.changed` tells the UI that an upstream path changed.
- `module.error` is a structured failure, not a generic status message.

Never display "preferred" for an unknown quality measurement. The module reports
unknown as `fallback` when all hard forwarding requirements are satisfied.

## Shutdown order

1. Stop accepting new teacher/student actions.
2. Send `host.stop` or `viewer.leave` if a role is active.
3. Close the isolated presentation view.
4. Send `module.shutdown`.
5. Wait for exit; terminate only after the bounded timeout.
6. Do not reuse a module process after `module.shutdown`; start a new one.
