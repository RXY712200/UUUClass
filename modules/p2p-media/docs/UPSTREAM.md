# Upstream Provenance

- Repository: <https://github.com/TNTcraftHIM/Piik>
- Pinned revision: `c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32`
- License: MIT (`upstream/piik/LICENSE`)
- Original tree copied to `upstream/piik/` with `.git`, `node_modules`, `build`
  and generated capture binaries excluded.
- Upstream third-party notices and the `licenses/` directory are retained.

## Narrow modifications

| File | Change | Reason |
| --- | --- | --- |
| `internal/server/protocol/constants.go` | room limits 120/121; explicit `MaxRelayCapacity=20` | UUUCLASS population without inflating per-endpoint fanout |
| `internal/server/protocol/types.go` | child/capacity arrays bounded by 20 | keep diagnostic/wire arrays consistent with copy accounting |
| `internal/server/protocol/relay_volunteer.go` | optional `class`, `preferredParentPeerIds`; validation | minimum capability-preference wire extension |
| `internal/server/protocol/contract_test.go` | updated limit fixtures | 120-viewer contract |
| `internal/server/protocol/capability_test.go` | new capability bounds tests | protocol evidence |
| `tests/fixtures/wire-samples.json` | room limits 120/121 | shared fixture consistency |
| `internal/server/route/controller.go` | participant capability fields/reset | session-scoped policy |
| `internal/server/route/relay_volunteer.go` | `SetRelayCapability`, unavailable-child repair, 20-bound | route policy extension |
| `internal/server/route/candidates.go` | preferred/fallback/direct ordering; legacy bypass | route ordering |
| `internal/server/route/capability_test.go` | new route ordering/repair tests | route evidence |
| `internal/server/signal/relay_volunteer.go` | apply and acknowledge capability fields | signaling bridge |
| `internal/server/signal/router.go` | endpoint settings fields | retain policy per session |
| `internal/server/protocol/client.go` | optional paired `participantId`/`participantToken` | per-participant admission without changing the room grant |
| `internal/server/signal/server.go` | `AuthorizeViewer` hook, one-session-per-participant rejection, participant identity and all-session `RemoveViewer` | host-owned individual authorization and removal |
| `internal/server/app/app.go` | expose authorization hook and `RemoveViewer` | adapter access to existing disconnect/reconciliation machinery |
| `internal/server/config/config_test.go`, `local_test.go` | 120 default expectations | limit audit |
| `internal/app/mediaedge/receiver.go` | `FirstVideoPacket` callback | encoded-media readiness evidence |
| `internal/app/nativeviewer/session.go` | emit `receiver-first-packet` | viewer readiness |
| `src/shared/protocol.ts` | 120/121, `MAX_RELAY_CAPACITY=20`, capability schema, child array bound 20 | TypeScript/Go schema consistency |
| `src/client/media/relay-capability.ts` | use `MAX_RELAY_CAPACITY` | prevent room-size fanout inflation |
| `tests/protocol.test.ts` | 120 room expectation and 20-child overflow | shared contract tests |
| `internal/server/room/capacity_120_test.go` | 120 admitted, 121st rejected, replacement after leave | room admission evidence |

No upstream capture, encoder, WebRTC, ICE, STUN, socket-array, route-controller
or quality-evidence algorithm was replaced.

## Build toolchain used

- Go 1.27.4 windows/amd64.
- Node 24.21.0, npm 11.16.0.
- Visual Studio Build Tools 2022 17.14.45, MSVC 14.44.35207.
- Windows SDK 10.0.26100.
- Pinned WebRTC SDK m152.7977.0.2 from
  `native/capture/windows/webrtc-dependencies.json` with SHA-256 verification.

## Patch inventory command

```powershell
git diff --no-index --stat ..\..\Piik .\upstream\piik
```

The build evidence records the authoritative artifact hashes; the upstream
revision file is checked by `scripts/build.ps1`.
