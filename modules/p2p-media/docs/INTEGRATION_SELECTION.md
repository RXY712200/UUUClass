# uuu-class P integration selection

Assignment: PROJECT_ROADMAP.md section 15.4 at
`400707fd2d46815daad15360aa6a69c536b2a502`.

Harness integration baseline: `972ff57b29e0dbded47824dd0fb4fff38ca32b03`.
Read-only Codex donor: `6238c9d65e97ffa25e668260dd9da75bb95cf446`.
Pinned Piik foundation remains `c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32`.
The integration branch is `module/p2p-media-integration`. Original branches and
PRs #2/#4 are preserved. No full vendor merge, root application edit, second
production adapter, new NAT algorithm, merge, tag or release is part of this work.

`../evidence/integration/source-blobs.json` records actual Git blob IDs for every
baseline/donor path difference, including absent files. Function selections below
override the default retain/reject decisions in that inventory. Identical blobs
are unchanged and are omitted. Reproduce with `git ls-tree -r <revision> --
modules/p2p-media/`; this compares actual content, not commit descriptions.

| Source file / function | Decision | Integrated owner and reason |
| --- | --- | --- |
| Harness adapter/internal/module/{host,viewer,manager,signal}.go | Retain and adapt | Preserve module-v1 methods, opaque externally supplied participant IDs, capture profile, native host/viewer, encoded receipt versus playback, real relay recovery and presentation isolation. |
| Codex upstream/piik/internal/uuuclass/runtime.go: trustedClient, startHost | Adapt | adapter/internal/module/tls.go and teacher_server.go reuse tlsconfig.SelfSigned, wrap the existing listener, and pass a verified HTTP transport to both room creation and WSS. Require caller certificate material; restrict roots to that material rather than silently accepting the system pool. Keep original Harness STUN/interface composition. |
| Codex peer.go: connection, peerWork, loop, accept | Adapt | Ordered bounded signaling dispatch (256 messages), sender checks by exact connection, retained active/pending upstream owner map, duplicate answer/offer guards, bounded ICE queues (256 per connection) and early offers (8). Early offers remain buffered with their sender until prepare validates ownership. |
| Harness viewer.go: handlePrepare, acceptUpstream, runNativeEvents | Retain and adapt | Preserve P-F11 bidirectional ICE dispatch, incoming/outgoing candidate buffers, native generation checks and make-before-break receiver lifetime. Native punch preparation has a separate bounded worker so signaling can deliver its reply; no actor waits for a reply on its own dispatch thread. |
| Codex peer.go: prepare blanket nonactive cleanup / unknown signal drop | Reject | These would remove a useful old receiver or lose valid offer-before-prepare messages. No whole peer runtime is imported. |
| Codex peer.go: closeConnection | Adapt narrowly | Harness viewerEdge records its source connection. closeReceiverAndDependents retires only that source's children and reports exact-edge failure to the existing controller because native CloseReceiver cascades to its forwarding edges. Unrelated sources are retained. |
| Harness upstream/piik/src/client/media/route-transition.ts | Retain | Existing planned/active token and exactPeerSignalOwner semantics remain the TypeScript authority; no second Go/TS wire path. Covered by the retained route-transition tests. |
| Codex room/uuuclass.go and signal/uuuclass.go: managed room/grant APIs | Reject wholesale | APIs are incompatible with Harness's supplied opaque participantId and external admission hook. Keep the existing store, signal mutex, active-session check, RemoveViewer, disconnect/confirm-departure/edge cleanup and route reconciliation. |
| Codex signal/uuuclass.go: removal/admission synchronization | Adapt invariant | The existing signaling mutex already encloses grant validation and connection commit/removal. Revocation precedes that removal. Host admissionMu now serializes renewal versus removal so a concurrent renewal cannot be lost between host bookkeeping and credential mutation. No competing identity or inactivity policy. |
| Codex route/uuuclass.go: SetRelayPolicy, policyCapacity; candidates.go | Retain Harness implementation; port regression invariant | Harness SetRelayCapability and candidates.go already gate hard eligibility by class and order preferred/fallback paths. integration_policy_test.go verifies stale-session rejection and UNAVAILABLE survival across capacity/default/volunteer-only reports, with explicit current-session recovery permitted. Saturation and healthy-sibling tests remain. No fanout increase. |
| Harness upstream protocol/constants.go, src/shared/protocol.ts, route accounting | Retain | Already 120 student viewers / 121 total, with individual endpoint capacities, overlap reservations and retries unchanged. Logical sequence includes 1,10,30,60,100,120. |
| Donor runtime media-only restrictions | Adapt to exposed Harness owner | Scoped app/signal MediaOnly option gates voice, microphone, remote input, co-play/audio presence, interactions and SDP audio/data channels. HTTP route gate protects room creation with a process-local control credential and disables extra APIs. Public capabilities reflect the actual disabled features. General Piik defaults stay compatible. |
| Harness presentation.go, punch.go, tests, examples, licenses/provenance | Retain | Preserve P-F01–12 fixes, native ICE/socket preparation, prediction, hole punching, bounded retries and recovery. Existing evidence remains historical; current integration evidence is separately identified. |
| Donor second runtime, player, synthetic transport, full vendor tree | Reject | A parallel production implementation would invalidate the required integration baseline and existing contract. |

## Trust and authorization boundary

The host generates a fresh in-memory ECDSA certificate with the advertised IP SAN.
The private key and HTTP control secret remain local. Public certificate material
is returned only on the host side for transfer by the future authenticated
teaching admission channel. That channel is not yet integrated. There is no
unauthenticated certificate download or trust-on-first-use. HTTPS/WSS require
TLS >=1.2, trusted chains and matching SAN; no verification bypass is used.
Synthetic capture defaults to TLS too. Plaintext requires explicit test-only
loopback opt-in on both ends and synthetic capture on the host.

The teacher NDJSON process remains the host control boundary. Student IDs are
not interpreted as media identities. Removal reuses the authoritative Piik graph
and resource cleanup. Renewed credentials are fresh. Route exhaustion remains a
reported failure; no replacement topology or infrastructure is invented.

## Conflict handling

The final validation report records unsuccessful experiments as well as passes.
Global room active revisions cannot replace a connection's own planned token:
other participants may advance a room revision without invalidating that
connection. A stricter global-revision prepare fence was removed during the live
forced-removal investigation, but that alone did not restore recovery. The
remaining failure exposed abandoned host prepare copies that were reclaimed only
after another candidate connected, so a full endpoint could never make progress.
A newer authoritative single-operation prepare now closes older **unconnected,
prepare-phase** host candidates; it never sweeps established children or active
receivers. The passing reclamation test and failed prior attempts are retained.
Keep exact upstream operation/session/connection checks and test with real
encoded packets rather than counting join responses.

No native interactive WGC, campus network, dual-symmetric-NAT physical deployment,
or 120 physical-media acceptance is claimed by this candidate.
