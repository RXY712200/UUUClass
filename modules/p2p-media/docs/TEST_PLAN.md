# Test Plan

The tests distinguish four evidence classes:

1. **Unit/contract** — parsing, limits, policy classification, no media.
2. **Route simulation** — the real upstream controller, logical viewers, no media.
3. **Real local media** — independent module processes, native Source/Receiver/
   Edge, encoded forwarding and isolated Browser decode on loopback.
4. **Physical gate** — real Windows capture, real classroom network and 120
   physical devices. These are not claimed by this environment.

## Commands

```powershell
.\scripts\build.cmd
.\scripts\test.cmd
```

`scripts/test.ps1` runs:

- adapter unit tests and Go vet implicitly through the build;
- `tests/go` route simulations at 10/30/60/100/120 and fanout 2/3;
- upstream protocol, route, signaling, room, native media and NAT tests;
- 120-viewer room admission and 121st rejection, including admission after a
  departure frees a slot;
- TypeScript typecheck and module contract tests;
- NDJSON contract test;
- one-viewer and three-viewer real media (encoded receipt, not decoded playback);
- actual relay process failure diagnostic; the latest run still fails subtree recovery and is non-gating only in reporting, not treated as passed;
- per-participant authorization, leaf removal, duplicate removal, capacity
  reuse, revoked-token denial and legitimate re-authorization;
- viewer join/leave cycles and teacher stop/restart;
- presentation probe syntax.

## Coverage map

| Requirement | Evidence |
| --- | --- |
| One publisher, one viewer | `evidence/media/loopback.json` |
| 10/30/60/100/120 viewers | `evidence/capacity/route-sim.txt` |
| Preferred/fallback/no preferred | `route_sim_test.go` |
| All eligible fallback | 120 fanout tests |
| No usable node / capacity exhausted | upstream controller tests + unavailable-class tests |
| Concurrent/duplicate requests | `TestDuplicateCandidateBeginIsRejected`, upstream signal tests |
| Stale preference | `TestStalePreferenceIsIgnored` |
| Cycle prevention | upstream route tests and graph assertion |
| Relay disconnection/subtree | `evidence/media/relay-failure.json` |
| One authorized session per participant | `evidence/media/authorization.json` duplicate-session step |
| Stale presentation callbacks | `presentation_isolation_test.go` |
| Repeated join/leave, teacher restart | `evidence/media/lifecycle.json` |
| Invalid capability reports | `internal/server/protocol/capability_test.go` |
| Unauthorized connection requests | upstream signal authorization tests |
| Packet loss / delayed start | upstream Pion vnet matrix |
| Resource cleanup | NAT retirement tests, lifecycle and relay failure |
| Saturated relay keeps children | `TestSaturatedRelayKeepsChildrenUntilGenuineFailure` |
| Participant removal / revocation | `evidence/media/authorization.json` |
| Encoded receipt vs presented frame | adapter playback tests and `evidence/media/loopback.json` |
| Decoded presentation | `evidence/media/presentation-640x360.png` |

## Not a test

A route graph with 120 nodes does not mean 120 decoded videos. A synthetic
640×360 VP8 frame does not mean a physical desktop capture. A loopback ICE path
does not mean campus NAT traversal.
