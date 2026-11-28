# Architecture

## Ownership boundary

The module is one Windows process per endpoint. Electron owns only the process
lifecycle and the isolated presentation view. Classroom identity, roster,
attendance, exercises and submissions remain in the UUUCLASS teaching domain and
never enter this module.

The module preserves Piik as the foundation:

- `internal/server/room`, `internal/server/signal`, `internal/server/route` —
  teacher-hosted room authority, authenticated signaling and the single route
  controller.
- `internal/app/nativecapture`, `native/capture/windows` — WGC capture and
  Media Foundation H.264 / libvpx VP8 encoding.
- `internal/app/nativehost` — one capture generation and one shared encoded
  `mediaedge.Source`.
- `internal/app/mediaedge` — Source, Receiver, Edge, ICE, STUN, NAT socket
  preparation and feedback.
- `internal/app/nativeviewer` — receiver and downstream relay edges over the
  same encoded source.
- `src/client/media/relay-capability.ts` and the quality-evidence files — the
  upstream browser capability machinery retained in the pinned tree.

The adapter adds only composition, capability policy, a narrow protocol
extension and the presentation service.

## Teacher path

`host.start` performs this order:

1. Validate the capture source, video profile, relay policy and NAT options.
2. Probe the native capture helper and confirm the requested codec is available.
3. Bind a teacher-hosted HTTP/signaling listener. The listener is pre-bound so
   the advertised port is the actual port.
4. Create the room through the upstream room API. The room returns a host token
   and a 22-character viewer grant.
5. Start `nativehost.Session` with audio disabled and remote input absent. The
   session starts capture and creates the shared encoded source.
6. Authenticate the teacher WebSocket with the upstream host schema and a new
   share generation.
7. Report the host's capability policy (`set-relay-volunteer`) and start the
   loopback presentation service.
8. Return the endpoint, room ID, viewer grant, invitation URL, media profile and
   presentation URL.

On a route prepare, the teacher prepares one `mediaedge.Edge` to the selected
child and sends the SDP offer. The child owns first-frame/route-ready evidence.
The teacher reports transport connection and candidate failure through the
existing route-operation messages.

## Viewer path

`viewer.join`:

1. Resolves the endpoint, room ID and viewer grant from the explicit fields or
   invitation URL.
2. Starts a `nativeviewer.Session` with relay derivation disabled (`Relay=nil`).
3. Authenticates with the upstream viewer schema, requesting P2P-only incoming
   media.
4. Reports its local capability class and parent preference.
5. Accepts the teacher/relay offer, returns the SDP answer and reports the first
   encoded video packet as route-ready.
6. Creates a loopback presentation edge from the receiver source. The isolated
   local Browser decodes and presents the encoded stream.

A viewer that receives a route for a child prepares a downstream edge from its
existing receiver source. The original encoded RTP is forwarded; the upstream
`relayDerivation` path is never enabled.

## Route controller

Piik's single-graph controller remains authoritative. The adapter adds:

- `ParticipantInput` class/preference fields, session-scoped.
- `SetRelayCapability` validation and ordering.
- Preferred relays before fallback relays before teacher-direct.
- Preferred-parent tie-breaking inside one class.
- Unavailable endpoints excluded from new parent selection; their existing
  children are invalidated through the normal repair operation.

Hard checks remain in `candidateValid`: session identity, source readiness,
cycles, child capacity, route policy and reservations. A client preference is a
proposal; the controller creates no unauthorized edge.

## Capacity model

These are deliberately separate:

| Limit | Owner | Current value |
| --- | --- | --- |
| Room viewers | `protocol.MaxViewersPerRoomLimit` | 106 |
| Total participants | `protocol.MaxParticipantsPerRoomLimit` | 107 |
| One endpoint's steady forwarding fanout | `protocol.MaxRelayCapacity` | 20 max; native module test path 2–3 |
| One native capture source's physical copies | `mediaedge.PhysicalSourceCapacity` | fanout + one transition slot |
| Signaling message | `protocol.MaxSignalBytes` | 64 KiB |
| Native encoded packet window | `internal/media/encoded` | unchanged |

Raising the room population did not raise the per-endpoint forwarding copy
limit. The 106-viewer route simulation uses fanout 2 and 3.

## Presentation

The presentation service binds `127.0.0.1` only, serves a Chinese static page
with a per-process random token, and exchanges SDP/ICE over a loopback
WebSocket. The page has no Electron preload, no Node integration and no external
script. Electron must load it in a sandboxed `WebContentsView` with
`nodeIntegration: false`, `contextIsolation: true` and `sandbox: true`.

The native media path remains Piik's: WebRTC receiver/edge → local WebRTC edge →
Browser decoder. Raw video never crosses the NDJSON control channel.

## Lifecycle

- Host stop: close child edges and punches, send `stop-sharing`, close the
  signaling socket, close the presentation service, close the native session,
  then close the room service.
- Viewer leave: close the native session (which closes receivers, downstream
  edges and punches), close the signaling socket and presentation service.
- Process shutdown: `module.shutdown` performs both owners' cleanup, then exits.
- Session replacement: the upstream route controller rebinds or repairs the
  graph; the adapter does not keep stale edges or punch sockets.
