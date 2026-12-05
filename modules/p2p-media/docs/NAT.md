# NAT Traversal

## Foundation

The module preserves Piik's optional NAT prediction and native socket
preparation:

- `internal/app/mediaedge/punch.go` — `BeginPunch`, `PunchPreparation.Prepare`,
  `PunchPreparation.Run`, `TakePunchedSocket`, `ClosePunch`.
- `internal/app/mediaedge/punch_sockets.go` — bounded socket array,
  authenticated STUN transactions and one winning tuple.
- `internal/app/mediaedge/stun.go` — Pion STUN Binding with cancellation.
- `internal/app/mediaedge/ice_socket.go` — one dual-stack Pion UDP mux for STUN
  survey and media.
- `internal/app/nativehost/punch.go`, `internal/app/nativeviewer/punch.go` —
  endpoint wrappers.
- `src/client/native/native-punch.ts` — retained Browser control orchestration.
- `internal/server/config/local.go` — local ICE/STUN composition.
- `docs/adr/0009-optional-nat-prediction.md` and
  `docs/research/nat-traversal.md` — pinned upstream decisions and evidence.

The module does not implement a second hole-punching algorithm.

## Connection preference

1. Ordinary ICE always runs first. Host candidates include reachable private
   IPv4 and IPv6 addresses, plus loopback where Piik enables it.
2. STUN discovery uses the teacher-hosted STUN listener by default. This gives a
   student endpoint a server-reflexive observation through the path it can
   reach.
3. On a server-issued retry (never the first attempt), both native endpoints may
   run Piik's bounded survey and authenticated socket preparation. Only mutual
   authenticated success transfers one socket to Pion.
4. If preparation fails or expires, the same route operation continues with
   ordinary ICE.
5. If the candidate fails, the controller tries another eligible parent or
   reports `ROUTE_EXHAUSTED`. There is no independent retry loop.

## Why pure LAN mode disables the prediction survey

Piik's prediction survey requires three distinct STUN destinations that observe
the endpoint's mapping through the difficult NAT. The teacher-hosted LAN STUN
listener is reachable from students, but it cannot observe the **teacher's** own
mapping through the campus NAT when the teacher queries its own listener. A
teacher-side survey against its own address would see a local address, not the
mapped address used toward students. Therefore LAN mode advertises one local
STUN server for ordinary ICE and deliberately leaves `NATPredictionEnabled`
false.

The existing enhancement can operate when the teacher and viewer supply three
STUN destinations reachable beyond their respective NATs. The module exposes
this as an optional host configuration:

```json
"nat": {
  "localStun": false,
  "stunSurveyUrls": [
    "stun:stun-a.example.edu:3478",
    "stun:stun-b.example.edu:3478",
    "stun:stun-c.example.edu:3478"
  ]
}
```

The three URLs are optional and are not bundled. They are not a media relay and
do not receive the video stream. If the campus provides no such destinations,
ordinary ICE and teacher-hosted STUN remain the only available discovery path.
The module does not substitute a public TURN/SFU/tunnel service.

## Symmetric-NAT boundary

- Piik's mechanism can improve some endpoint-dependent, sequential mapping
  cases. It does not guarantee connectivity between arbitrary symmetric-NAT
  endpoints.
- A STUN server observes a mapping; it does not carry media.
- When both endpoints have random endpoint-dependent mappings, or UDP is blocked
  and no relay path exists, the module reports explicit bounded failure. It must
  not claim classroom connectivity.
- The route controller still requires one committed upstream per viewer and a
  teacher-reachable acyclic graph.
- A peer's reachability is separate from its forwarding capacity. A reachable
  endpoint with no available copy capacity is not a usable relay.

## Validation matrix

The pinned upstream tests use Pion `vnet` NAT fixtures. The local evidence
directory records the exact test names and timings for:

- sequential/sequential endpoint-dependent mappings;
- stable/sequential and sequential/stable;
- delayed and late peer starts;
- first authenticated request loss and retry;
- post-survey mapping drift;
- wrong-generation secrets and unauthenticated tuples;
- cancellation, engine/source retirement, bound exhaustion and socket cleanup;
- unsafe prediction destinations and port overflow.

The local two-process smoke test additionally records direct loopback
connectivity (`localType=host`, selected path `ordinary`). It does not prove
campus NAT traversal. The automated environment had no second physical network
or Linux netns fixture, so no physical symmetric-NAT success rate is claimed.

## Configuration checklist

- Allow the teacher signaling TCP port and the teacher STUN UDP port through the
  minimum necessary firewall rule; do not disable the firewall.
- Prefer wired teacher connectivity and a single routable classroom LAN.
- If AP client isolation, VLAN/ACL or UDP blocking prevents any path, the module
  cannot create one; record the failure reason and use the teaching-domain
  offline fallback.
- For optional prediction, provide exactly three reachable STUN destinations and
  verify they observe the expected public mappings from both sides.
- Keep TLS verification and authentication enabled. The module uses plain HTTP
  on a classroom LAN by default; use HTTPS/WSS at the deployment boundary when
  the teaching application requires it.
