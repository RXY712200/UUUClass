# Test Plan

The tests distinguish four evidence classes:

1. **Unit/contract** — parsing, limits, policy classification, no media.
2. **Route simulation** — the real upstream controller, logical viewers, no media.
3. **Real local media** — independent module processes, native Source/Receiver/
   Edge, encoded forwarding and isolated Browser decode on loopback.
4. **Physical gate** — real Windows capture, real classroom network and 106
   physical devices. These are not claimed by this environment.

## Commands

```powershell
.\scripts\build.cmd
.\scripts\test.cmd
```

`scripts/test.ps1` runs:

- adapter unit tests and Go vet implicitly through the build;
- `tests/go` route simulations at 10/30/60/100/106 and fanout 2/3;
- upstream protocol, route, signaling, room, native media and NAT tests;
- 106-viewer room admission and 107th rejection;
- TypeScript typecheck;
- NDJSON contract test;
- one-viewer and three-viewer real media;
- actual relay process failure and subtree repair;
- viewer join/leave cycles and teacher stop/restart;
- presentation probe syntax.

## Coverage map

| Requirement | Evidence |
| --- | --- |
| One publisher, one viewer | `evidence/media/loopback.json` |
| 10/30/60/100/106 viewers | `evidence/capacity/route-sim.txt` |
| Preferred/fallback/no preferred | `route_sim_test.go` |
| All eligible fallback | 106 fanout tests |
| No usable node / capacity exhausted | upstream controller tests + unavailable-class tests |
| Concurrent/duplicate requests | `TestDuplicateCandidateBeginIsRejected`, upstream signal tests |
| Stale preference | `TestStalePreferenceIsIgnored` |
| Cycle prevention | upstream route tests and graph assertion |
| Relay disconnection/subtree | `evidence/media/relay-failure.json` |
| Repeated join/leave, teacher restart | `evidence/media/lifecycle.json` |
| Invalid capability reports | `internal/server/protocol/capability_test.go` |
| Unauthorized connection requests | upstream signal authorization tests |
| Packet loss / delayed start | upstream Pion vnet matrix |
| Resource cleanup | NAT retirement tests, lifecycle and relay failure |
| Decoded presentation | `evidence/media/presentation-640x360.png` |

## Not a test

A route graph with 106 nodes does not mean 106 decoded videos. A synthetic
640×360 VP8 frame does not mean a physical desktop capture. A loopback ICE path
does not mean campus NAT traversal.
