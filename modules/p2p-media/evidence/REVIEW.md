# Codex implementation snapshot

Status: incomplete comparison draft; not P.1-P.6 acceptance.

Base UUUClass revision: 863b283972916cfb02b85a637b7b9dcf19a0f512.
Piik foundation: c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32.
Pre-branch source tree preserved in local Git object 25ce63c16f6304362e7d678723595afb2619d48e and refs/codex-backups/p2p-source-tree.
Full upstream dependency closure and notices are retained. Changed-files inventory is relative to the UUUClass base and therefore includes the complete vendor tree.

## Reproduction

From upstream/piik, use Go 1.27.4 and Node 24, run npm ci --ignore-scripts, npm run typecheck, npx vitest run tests/protocol.test.ts --reporter=dot, and go test -race -count=1 ./internal/uuuclass ./internal/server/room ./internal/server/signal ./internal/server/route -timeout 90s. Build the NDJSON executable with go build ./cmd/uuuclass-p2p. Native Windows dependencies/build use node scripts/check-go.mjs --capture-only.

## Implementation

Runtime and NDJSON entry: internal/uuuclass and cmd/uuuclass-p2p. host.removeViewer is a new module API. Room-scoped opaque participant grants are revoked under the existing signaling mutex, capacity is reclaimed, sockets are closed, and existing controller invalidation/departure/reconciliation mechanisms are reused. No classroom identity or inactivity decision policy is implemented.

TLS: host uses tlsconfig.SelfSigned for its explicit local IP, a TLS listener, HTTPS/WSS and minimum TLS 1.2 client validation. The teacher public certificate is supplied to the viewer and appended to its root pool; hostname validation remains enabled. No InsecureSkipVerify. Secure initial distribution of that certificate and grants belongs to the teaching application's trusted admission channel. The module does not independently authenticate that initial distribution.

Relay policy: new session-scoped set-relay-policy Go/TypeScript protocol message; PREFERRED/FALLBACK/UNAVAILABLE eligibility and applicant parent preferences extend the existing planner. Unavailable remains disabled across capacity/volunteer/default changes. Session replacement clears policy. Existing hard eligibility, physical capacity, cycle checks, reservations, opportunity ledger and bounded retries remain authoritative. Legacy rooms retain original sorting. Room capacity 120 viewers/121 total is separated from the existing maximum relay fanout 20 and physical endpoint limit 3.

Capture requests video only, no microphone/remote-input options, single original output; viewer relay derivation is not configured. The isolated loopback playback endpoint has no Electron preload bridge. Existing native punch engine is reused with coordination adapted from upstream native-punch.ts.

## Limitations requiring review

No claim of completed P.1-P.6. No successful native Windows capture build or decoded-frame run is recorded. No 120-viewer actual-media or physical-device acceptance; 1/10/30/60/100/120 tests cover admission only. No completed dual symmetric NAT, randomized mapping or physical network acceptance. No full removal-of-active-relay/in-progress-transition end-to-end gate. Playback pending connection cleanup, ICE restart handling, complete quality evidence/status, API contract schemas and Electron supervisor remain incomplete. Go coordination does not yet reproduce the upstream TypeScript srflx prediction emitter. SDP audio rejection and disabled capture options do not establish that all inherited server audio/remote-control handlers are unreachable; those handlers still require module-specific gating. The vendored upstream includes capabilities outside module scope.

Raw validation output is stored alongside this report. Successful tests prove only their exercised paths. Architecture review should inspect source, not treat this draft as production-ready.
