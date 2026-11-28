# uuu-class integration validation

Candidate for roadmap section 15.4, validated on Windows amd64, 29 November 2026
(Asia/Singapore). Baseline `972ff57b29e0dbded47824dd0fb4fff38ca32b03`;
read-only donor `6238c9d65e97ffa25e668260dd9da75bb95cf446`.
The committed head is the Git revision containing this report; the PR reports
its full SHA. This is an integration candidate, not final P acceptance.

## Current passing evidence

All paths below are under `modules/p2p-media/evidence/integration/`.

| Validation | Result and evidence |
| --- | --- |
| Adapter + new TLS/connection tests, race detector | `final-adapter-race.log`: pass. Trusted certificate, wrong certificate/SAN, missing trust, loopback-only exception, restart trust rotation, private room-creation gate, disabled capabilities, wrong sender, retired receiver, bounded early offers/ICE and ordered dispatch. `adapter-final.log` records named test cases. |
| Existing upstream app/protocol/route/signal/room/native media tests | `go-regression.log`: all eight packages pass; native mediaedge 155.189s, nativehost 46.885s, nativeviewer 19.603s. Native capture/UI itself is not exercised. |
| Four upstream authority/protocol packages with race detector | `race-upstream.log`: room/route/protocol pass; full signal suite has password timing failures, detailed below. `race-signal-focused.log`: signal passes with the four timing-sensitive password tests explicitly excluded. No data race reported. |
| 120 logical admission and excess rejection | `admission-120.log`: admits 120 viewers, rejects viewer 121, reclaims a departure and admits replacement. |
| Logical routing, bounded fanout, recovery/exhaustion/policy | `logical-routes.log`: pass, including 1/10/30/60/100/120 viewers, fanout 2/3, saturation retaining children, preferred/fallback ordering, stale preferences, genuine exhaustion. `integration-regressions.log`: current-session policy and media-only gate pass. |
| TypeScript | `typescript.log`: typecheck and five test files / 147 tests pass, including protocol, relay capability, NAT prediction, native punch and route transition. |
| Actual synthetic encoded video, HTTPS/WSS | `tls-one-viewer.jsonl`: video received. `tls-three-viewers.jsonl`: all three receive encoded video, and topology proves student relay forwarding. |
| Abrupt live relay process loss | `final-process-loss.jsonl`: four viewers receive video before failure; actual forwarding relay killed; all three survivors recover with changed upstream topology. Current observed recovery 24,088ms. Connection IDs, peer IDs and before/after status are retained. |
| Forced leaf and active-relay removal, authorization | `final-forced-removal.jsonl`: duplicate session denied, leaf removal/idempotency, replacement receives video, pre-removal topology proves active forwarding, both surviving viewers recover, revoked old credential denied, renewed authorization accepted. |
| Lifecycle | `final-lifecycle.jsonl`: two join/leave cycles and teacher restart pass over TLS. |
| NDJSON contract | `final-cli-contract.log`: 11 requests / 11 responses, JSON-only stdout, logs separated. Explicit `--allow-missing-capture` validates CAPTURE_UNAVAILABLE instead of pretending source enumeration succeeded. |
| Example | `node --check examples/electron/main.mjs` passes. Example now transfers the public certificate locally and requests a participant credential. Interactive Electron example is not run. |

`summary.json` records tool versions, the tested executable SHA-256 and explicit
unvalidated layers. `source-blobs.json` records actual baseline/donor blobs.
`changed-tracked-files.txt` lists all files changed relative to the Harness base
(the filename is retained for compatibility and includes new tracked files).
Integration JSON evidence has credentials redacted. Public certificates and
opaque media identifiers remain available to inspect trust/topology.

## Fixed-baseline comparison and failed experiments

`baseline-process-loss.jsonl` was generated from an isolated detached checkout
of the exact Harness base, built and exercised on this machine during this task.
It recovered all survivors in 39,138.7ms; final integration recovered in 24,088ms.
These are individual observations with different load/topologies and TLS modes,
not a statistical performance claim or an optimization target. Bounded upstream
recovery/grace timers remain intact.

The first full upstream signal race pass failed four password timing tests:
`TestPasswordPreparationDoesNotBlockAnotherRoom`,
`TestSignalKeepsPasswordOptionalForPrivateRoomEntry`,
`TestSignalRequiresSiteAccessForCodeOnlyViewersWhileAcceptingRoomGrants`, and
`TestSignalDistinguishesMissingRoomsFromExistingRoomCodeOnlyDenials`.
`baseline-race-password.log` reproduces the latter three on unchanged Harness.
The preparation test passed in that isolated baseline run. The full race suite
is therefore **not green**, and the focused pass does not replace that fact.
These password paths are disabled at the module HTTP boundary; they remain
inherited general Piik tests. No test timing constants were weakened.

The original five-second forced-removal observation was insufficient. The test
now waits for bounded actual media recovery and fails if recovery does not occur.
Subsequent strict-token experiments still failed in `tls-forced-removal.jsonl`
and `tls-forced-removal-recheck.jsonl`. Investigation found abandoned host prepare
copies filling physical forwarding slots. A newer authoritative prepare now
retires only older unconnected prepare candidates; healthy committed children
are preserved. `tls-removal-reclamation.jsonl` and the final forced-removal run
both prove recovery after that fix. Earlier logs are retained as unsuccessful
investigation evidence; use `final-*` files for the delivered result.

## Reproduction

Build from this branch with Go 1.27.4 and Node 24. Install the upstream locked
Node dependencies with `npm ci --ignore-scripts`. From the adapter directory:

```powershell
go build -o ../dist/uuuclass-p2p.exe ./cmd/uuuclass-p2p
go test -race -count=1 ./...
$env:UUU_CLASS_TEST_TLS = '1'
python -u ../tests/loopback_smoke.py --dist ../dist --synthetic
python -u ../tests/multi_viewer_smoke.py --dist ../dist --viewers 3 --timeout 90
python -u ../tests/relay_failure_smoke.py --dist ../dist --timeout 60
python -u ../tests/authorization_smoke.py --dist ../dist --timeout 60
python -u ../tests/lifecycle_smoke.py --dist ../dist --timeout 45
python -u ../tests/cli_contract_test.py --dist ../dist --allow-missing-capture
```

Race detection on Windows requires CGO and a compatible GCC toolchain. The
local pass used UCRT64 GCC. Run the upstream packages and TS commands shown in
`scripts/test.ps1`, or use that script with `-SkipNative` for explicit missing
capture-tool handling. The scoped signal race exclusion is stated above rather
than silently incorporated into the normal test script.

## Limits

Authenticated certificate/admission bootstrap remains the future teaching
application's work. Local fixture certificate transfer is not production
bootstrap. The adapter retains its IPv4 signaling bind implementation. Existing
ICE/IPv6/private-path behavior is not replaced. Native interactive WGC, actual
campus networks, physical dual-symmetric-NAT deployments and 120 physical media
viewers are not validated. No additional capture setup was attempted. Synthetic
VP8 RTP receipt and relay recovery do not prove decoder readiness or a displayed
frame; the status fields remain separate and report that distinction.

No new CI success is claimed. The inherited workflow auto-triggers pushes only
to `module/p2p-media`, not this integration branch; it also runs native capture
setup. It was preserved and was not manually dispatched here. No merge, tag or
release was performed; original PRs #2/#4 remain independent comparison sources.
