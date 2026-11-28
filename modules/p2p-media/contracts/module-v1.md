# UUUCLASS P2P Module Contract — Version 1

Status: implemented and tested.
Wire encoding: UTF-8, one JSON object per line (`\n`), no embedded newlines.
Transport: the module process's stdin (requests) and stdout (responses and
events). Standard error and `--log-file` are diagnostic-only.
Version: `1`. An unsupported version is rejected with `UNSUPPORTED_VERSION`.

## Envelopes

Request:

```json
{"version":1,"id":"request-1","method":"module.info","params":{}}
```

Success:

```json
{"version":1,"id":"request-1","ok":true,"result":{}}
```

Failure:

```json
{"version":1,"id":"request-1","ok":false,"error":{"code":"INVALID_REQUEST","message":"Description"}}
```

Event:

```json
{"version":1,"event":"media.state","data":{}}
```

`id` is a non-empty caller-chosen string. Responses echo it exactly. Events do
not consume IDs.

## Structured error codes

| Code | Meaning |
| --- | --- |
| `INVALID_JSON` | A request line is not valid JSON or is too large |
| `INVALID_REQUEST` | Missing/unknown fields, missing ID, unsupported version |
| `UNSUPPORTED_VERSION` | Envelope version is not 1 |
| `UNKNOWN_METHOD` | Method is not part of protocol 1 |
| `SHUTTING_DOWN` | The module has begun shutdown |
| `CONFLICT` | Another host/viewer role is already active |
| `INVALID_VIDEO_PROFILE` | Resolution/FPS/bitrate/codec/degradation is unsupported |
| `INVALID_RELAY_POLICY` | Capability or fanout values are invalid |
| `INVALID_NAT_CONFIGURATION` | STUN URLs/ports are malformed |
| `INVALID_CAPTURE_SOURCE` | Source target is missing or malformed |
| `CAPTURE_UNAVAILABLE` | Native capture sidecar/probe/pipeline is unavailable |
| `CODEC_UNAVAILABLE` | Requested H.264/VP8 encoder is unavailable |
| `SIGNALING_UNAVAILABLE` | Teacher-hosted signaling or WebSocket connection failed |
| `SIGNALING_FAILED` | A valid signaling operation was rejected |
| `SIGNALING_TIMEOUT` | Authentication did not complete in time |
| `INVALID_AUTHORIZATION` | Per-participant authorization is disabled or malformed |
| `SESSION_IN_USE` | That participant already has an active authorized media session |
| `INVALID_INVITE` | Invitation/endpoint/room/grant is incomplete |
| `INVALID_ENDPOINT` | Endpoint is not an HTTP(S) origin |
| `MEDIA_ENGINE_UNAVAILABLE` | Native viewer engine or profile could not start |
| `HOST_START_FAILED` | Host composition failed after validation |
| `VIEWER_JOIN_FAILED` | Viewer composition failed after validation |
| `HOST_STOP_FAILED` | Host cleanup returned an error |
| `VIEWER_LEAVE_FAILED` | Viewer cleanup returned an error |
| `CAPACITY_LOCKED` | Native source fanout is fixed for the current generation |
| `INTERNAL` | Secure identity generation or another internal invariant failed |

Event `module.error` carries the same `code`/`message` plus optional context.

## Methods

### `module.info`

Params: `{}`.

Result:

```json
{
  "name": "uuuclass-p2p",
  "version": "0.1.0",
  "protocol": 1,
  "upstream": {"repository": "https://github.com/TNTcraftHIM/Piik", "revision": "c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32"},
  "platform": {"os": "windows", "arch": "amd64"},
  "capabilities": {
    "capture": true, "audio": false, "microphone": false, "camera": false,
    "remoteInput": false, "screenCapture": true, "singlePublisher": true,
    "peerForwarding": true, "sfu": false, "externalMediaService": false,
    "natPrediction": "optional-survey-configured", "maxViewers": 120, "participantAuthorization": true,
    "maxEndpointFanout": 3, "presentation": "loopback-webrtc"
  },
  "profiles": [{"width":1920,"height":1080,"framerate":10,"bitrate":800000}],
  "captureProcess": true
}
```

### `capture.listSources`

Params:

```json
{"includeCapabilities": true}
```

Result:

```json
{"sources":[{"kind":"display","sourceId":"65537","title":"\\\\.\\DISPLAY1"}],"capabilities":{"available":true,"video":true,"hardwareH264":true,"softwareVP8":true,"audio":false,"microphone":false,"remoteInput":false,"adapters":[]}}
```

Source titles are user-visible window/display labels. They are not sent as
protocol events, and no screen pixels are transported through this interface.

### `host.start`

Params:

```json
{
  "classroomId": "opaque-classroom-token",
  "displayName": "teacher",
  "source": {"kind":"display","sourceId":"65537","title":"DISPLAY1"},
  "bind": {"address":"0.0.0.0","port":0,"advertisedAddress":""},
  "video": {"width":1920,"height":1080,"framerate":10,"bitrate":1000000,"codec":"auto","degradationPreference":"maintain-resolution"},
  "relay": {"enabled":true,"capacity":3,"class":"preferred","preferredParentPeerIds":[]},
  "nat": {"localStun":true,"localStunPort":3478,"stunSurveyUrls":[],"portMapping":false},
  "presentation": true,
  "requireParticipantAuthorization": true,
  "synthetic": false
}
```

- `classroomId` is an opaque correlation identifier chosen by UUUCLASS. It is
  not a student identity and not the viewer grant.
- `source.kind` is `display`, `window` or `picker`. Window sources require
  `pid` and `creationTime`.
- `bind.port` 0 chooses an ephemeral port. `advertisedAddress` defaults to the
  selected LAN IPv4 address.
- Native host fanout is 2–3. Two is the minimum because Piik's native Source
  reserves one physical transition slot.
- `stunSurveyUrls` is either empty or exactly three `stun:host:port` URLs. When
  three are supplied, they are the optional NAT-prediction survey and must be
  reachable beyond the endpoint's NAT; the teacher-local STUN listener is then
  not advertised as the survey base.
- `requireParticipantAuthorization` enables the per-participant admission token.
  It is independent of the shared viewer grant and is required for authoritative
  individual removal.
- `synthetic` is verification-only. It selects an in-process 640×360 VP8 fixture and
  must never be used for a production classroom claim.

Result:

```json
{
  "role":"host", "classroomId":"...", "roomId":"1234",
  "endpoint":"https://192.0.2.10:8787",
  "inviteUrl":"https://192.0.2.10:8787/r/1234#v=...",
  "shareGeneration":"...", "codec":"h264",
  "profile":{"width":1920,"height":1080,"framerate":10,"bitrate":1000000,"codec":"h264","degradationPreference":"maintain-resolution"},
  "natPrediction":false, "children":[], "authorizationRequired":true,
  "presentationUrl":"http://127.0.0.1:.../?token=...",
  "join":{"classroomId":"...","roomId":"1234","endpoint":"https://192.0.2.10:8787","viewerGrant":"...","inviteUrl":"..."},
  "nat":{"predictionEnabled":false,"localStun":true}
}
```

`viewerGrant` is the media authorization secret. It is random and independent of
student identity strings. UUUCLASS must treat it as a short-lived classroom
credential and must not log it.

### `host.stop`

Params: `{}`. Result: `{"stopped":true}`. Idempotent. Closes all child edges,
the room share, the signaling socket, presentation service and capture
generation.

### `host.authorizeViewer`

Params: `{"participantId":"opaque-classroom-scoped-id"}`. The host generates a
new random participant credential and returns
`{"participantId":"...","participantToken":"..."}`. Re-authorizing the same ID
clears an earlier revocation. This method requires `requireParticipantAuthorization`
and is only available while this process owns the host session. A participant
may have at most one active signaling/media session; a second concurrent token
use is rejected with `SESSION_IN_USE`.

### `host.removeViewer`

Params: `{"participantId":"opaque-classroom-scoped-id","reason":"teacher removed"}`.
The operation is host-authorized and idempotent. Result:
`{"participantId":"...","removed":true,"alreadyRemoved":false}`. Removal revokes
the participant credential, closes every matching signaling session, disconnects
and confirms departure, invalidates affected edges and releases the removed
participant's capacity. The existing route controller reconciles downstream
viewers within its normal bounded capacity; a forced relay removal can remain
waiting when no eligible parent capacity exists.

### `viewer.join`

Params:

```json
{
  "classroomId": "opaque-classroom-token",
  "endpoint": "https://192.0.2.10:8787",
  "roomId": "1234",
  "viewerGrant": "...",
  "teacherCertificatePem": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n",
  "displayName": "student-1",
  "participantId": "opaque-classroom-scoped-id",
  "participantToken": "host-issued-per-participant-token",
  "relay": {"enabled":true,"capacity":3,"class":"fallback","preferredParentPeerIds":[]},
  "presentation": true
}
```

`inviteUrl` may replace `endpoint`/`roomId`/`viewerGrant`. The endpoint is an
HTTPS origin; verified `wss` is used automatically. `classroomId`
must be the value issued by `host.start`; it is used for correlation, while the
viewer grant is the media authorization.

Result:

```json
{"peerId":"...","classroomId":"...","presentationUrl":"http://127.0.0.1:.../?token=...","class":"fallback","capacity":3}
```

The initial class is the current measured class at join time. It commonly starts
as `unavailable` until the upstream reaches media-ready; later `relay.capability`
events report the current class.

### `viewer.leave`

Params: `{}`. Result: `{"left":true}`. Idempotent.

### `media.getStatus`

Params: `{}`.

Result for a host:

```json
{"role":"host","state":"publishing","host":{"children":[{"viewerId":"...","connectionId":"...","state":"active","connected":true}]}}
```

Result for a viewer:

```json
{"role":"viewer","state":"media-received","viewer":{"peerId":"...","parentPeerId":"...","connectionId":"...","signalingConnected":true,"transportConnected":true,"encodedMediaReceived":true,"decoderReady":false,"firstFramePresented":false,"playbackState":"media-received","upstreamReady":true,"class":"fallback","classReason":"quality-unknown","downstreamCount":0,"capacity":3,"quality":{...}}}
```

Viewer `state` is one of `waiting`, `signaling-connected`,
`transport-connected`, `media-received`, `decoder-ready`, `playing` or
`interrupted`. `playing` requires a video frame actually presented by the
isolated Browser view; encoded RTP receipt alone never reports it. `upstreamReady`
and `encodedMediaReceived` remain route-control facts.

### `relay.getStatus`

Params: `{}`. Host result has `role`, `class`, `downstreamCount`, `capacity`,
`state`. Viewer result is the viewer snapshot including `class`, `classReason`,
`parentPeerId`, `downstreamCount`, `capacity`, `quality` and `children`.

### `relay.setPolicy`

Params:

```json
{
  "enabled": true,
  "capacity": 3,
  "class": "fallback",
  "preferredParentPeerIds": ["parent_12345678"],
  "minHealthyFps": 6,
  "maxEvidenceAgeMs": 6000,
  "minAvailableKbps": 0,
  "allowUnknownAsFallback": true
}
```

The viewer reports the resulting class/preference to the teacher-hosted
controller. Unknown quality is never reported as preferred. A viewer's native
source capacity is fixed for the current media generation; increasing it returns
`CAPACITY_LOCKED`. A host's capture fanout is fixed in `host.start`.

### `diagnostics.getSnapshot`

Params: `{}`. Result includes module version, protocol, upstream revision,
start time, request/error counters, current policy, current role snapshot and the
bounded sanitized log ring. It never includes SDP, ICE candidates, video pixels
or the viewer grant.

### `module.shutdown`

Params: `{}`. Result `{"stopped":true}`. Stops both roles, closes listeners,
joins media cleanup and then the process exits with status 0. No further request
is processed.

## Events

| Event | Data |
| --- | --- |
| `host.ready` | Host status snapshot after capture and signaling are ready |
| `host.stopped` | `{"reason":"room-closed"|"sharing-stopped"}` |
| `host.viewerRemoved` | `{"participantId","reason","removed"}` |
| `viewer.state` | `{"state":"joining|signaling-connected|transport-connected|media-received|interrupted|closed","peerId"?, "connectionId"?, "reason"?}` |
| `media.firstFrame` | `{"connectionId","width","height","role","revision"?}` from the decoded presentation view |
| `media.state` | `{"connectionId","state","role"}` |
| `media.interrupted` | `{"connectionId"?,"reason"?}` |
| `media.recovered` | `{"connectionId","revision"}` after media resumes on a repaired route |
| `relay.capability` | `{"class","reason","capacity","used","acceptingNewChildren"}` |
| `relay.quality` | `{"connectionId","fps","bitrateKbps","width","height","state"}` |
| `route.changed` | `{"connectionId","state"?, "path"?, "localType"?, "remoteType"?}` |
| `module.error` | `{"code","message",...}` |

`media.firstFrame` is produced only by the local presentation view after the
Browser decoder delivers a video frame. Encoded RTP receipt is reported
separately as `viewer.state: media-received`.

## State transitions

Host:

`idle → preparing → publishing → stopping → stopped`

Viewer:

`idle → joining → waiting → media-received → playing → interrupted/recovering → playing`
and `any → leaving → stopped`.

Route:

`prepare → transport-connected → media-received → active`
`prepare/active → failed`, followed by bounded repair or explicit
`ROUTE_EXHAUSTED`.

Terminal states are `stopped`, `left`, `closed` and `failed`. A request that
would create a second host/viewer role while one is active returns `CONFLICT`.

## Security constraints

- No raw video, SDP or ICE candidate is transported through the NDJSON channel.
- The presentation page is served only on `127.0.0.1`, requires a per-process
  random URL token, checks Origin, sets CSP and denies framing.
- The presentation page must be loaded in a sandboxed Electron view with no
  preload, `nodeIntegration: false`, `contextIsolation: true` and `sandbox: true`.
- The module does not disable TLS verification, firewall rules or authentication.


### Integration TLS extension (optional module-v1 fields)

Production `host.start` now serves HTTPS/WSS with a fresh in-memory ECDSA key
and an IP SAN matching its advertised address; TLS 1.2 is the minimum on both
ends. `host.start` and host status include public `teacherCertificatePem`, also
included in the host-only `join` descriptor. No private key, control token or
host authorization is returned to viewers. The teaching application must deliver
this public certificate to `viewer.join.teacherCertificatePem` through its
future authenticated admission channel. That bootstrap is **not integrated**.
The module never downloads a certificate to establish trust and never disables
certificate or hostname verification. Missing or malformed material fails with
`INVALID_TEACHER_TRUST`; an untrusted certificate or wrong SAN fails the WSS dial.
The trust pool contains only caller-supplied teacher certificate material.
Restart rotates the key/certificate, so old trust cannot authorize a new host.

The optional boolean `testOnlyLoopback` defaults to false on both `host.start`
and `viewer.join`. Plain HTTP is available only when the host explicitly sets
both `synthetic:true` and `testOnlyLoopback:true`, and both bind and advertised
addresses are loopback IPs. A plaintext viewer must independently opt in and
name a loopback IP. Synthetic capture alone still uses HTTPS by default.
The test harness transfers the public host certificate between local processes;
this is test plumbing, not the missing production admission channel.

The module's teacher service enables the scoped Piik `MediaOnly` option:
voice/microphone, remote input, audio/co-play presence, room interactions, and
SDP audio/data-channel negotiation are rejected in signaling. Capability flags
reflect the disabled services. Extra HTTP routes are disabled; room creation
requires a process-local control credential, never included in module status.
The health/capabilities endpoints and authenticated `/signal` remain available.
General Piik behavior is unchanged when the option is absent.
