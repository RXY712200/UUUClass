# Evidence Summary

Raw files are under [`evidence/`](../evidence/). The latest consolidated run is
[`evidence/tests/test-20261128T182908Z.log`](../evidence/tests/test-20261128T182908Z.log)
with summary [`summary-20261128T182908Z.json`](../evidence/tests/summary-20261128T182908Z.json).

## Build

- Go 1.27.4 windows/amd64; Node 24.21.0; npm 11.16.0.
- Visual Studio Build Tools 2022 17.14.45 / MSVC 14.44.35207; Windows SDK
  10.0.26100.
- Pinned WebRTC SDK m152.7977.0.2 SHA-256 verified by the upstream script.
- `native/capture/windows/build.ps1 -Check` built `piik-capture.exe` and its
  Windows checks passed. The fixture intentionally logs encoder-candidate
  rejection cases; the command exited 0.
- `uuuclass-p2p.exe` and `piik-capture.exe` hashes are in
  `dist/SHA256SUMS.txt` and `evidence/build/artifacts.json`.

## Contract

`evidence/contract/cli-contract.txt`:

```json
{"ok":true,"requests":11,"responses":11,"stdoutJsonOnly":true,"stderrSeparate":true}
```

The test covers `module.info`, `capture.listSources`, unknown method, unsupported
version, status, diagnostics and shutdown.

## Capacity

`evidence/capacity/room-120.txt` proves the room store admits 120 viewers and
rejects the 121st.

`evidence/capacity/route-sim.txt` uses the real upstream route controller and
reports committed 120-viewer graphs at fanout 2 and 3, plus 10/30/60/100 logical
counts. It asserts one upstream per viewer, teacher reachability, no cycles,
fanout bounds, preference ordering, stale-preference fallback, unavailable
withdrawal, duplicate-begin rejection and relay-departure repair.

These are not 120 decoded streams.

## Real media

`evidence/media/loopback.json` — one viewer received encoded video and the route
committed; viewer class settled to `fallback / quality-unknown`.

`evidence/media/multi-viewer.json` — one teacher and three independent viewer
processes. Teacher fanout was 2; viewers 2 and 3 attached to viewer 1 and all
three headless receivers reported encoded media. Join RPC took about 80–120 ms; first encoded media took
about 1.28–1.32 s including the deliberate 2.5 s capability settling between joins.

`evidence/media/relay-failure.json` — the actual relay process was killed after
the test confirmed it was forwarding encoded media to downstream viewers.
Remaining viewers recovered and reported encoded media. Teacher-forced relay
removal is covered by `evidence/media/authorization.json` and also recovers.

`evidence/media/lifecycle.json` — two viewer join/leave cycles and a teacher
stop/restart with a fresh room and media.

`evidence/media/authorization.json` — per-participant authorization, duplicate
simultaneous-session rejection, leaf removal, duplicate removal, capacity
reclamation, revoked-credential denial and legitimate re-authorization. Forced
relay removal is attempted; its downstream repair boundary is recorded in the
same file and in [LIMITATIONS.md](LIMITATIONS.md).

Presentation generation isolation is unit-tested: callbacks from a retired
presentation connection, an old upstream connection or a stale route revision
are ignored before they can set decoder or first-frame state.

`evidence/media/presentation-640x360.png` — isolated local presentation with
`videoReady=4`, `videoWidth=640`, `videoHeight=360`, `hasStream=true` and Chinese
UI labels.

`evidence/media/physical-capture-probe.json` — the same adapter capability probe
succeeded (`video=true`, hardware H.264, software VP8), while
`evidence/media/physical-capture-attempt.json` records the exact WGC permission failure in
the automated session:

```text
capture-item-display hresult=0x80070005
```

## NAT

`evidence/nat/punch-matrix.txt` — pinned upstream Pion vnet matrix. It covers
sequential/sequential endpoint-dependent NAT, stable/sequential mixtures, delayed
and late start, one lost authentication reply, mapping drift, wrong-generation
secrets, cancellation, retirement, bounded socket failure and unsafe
destinations. All listed subtests passed.

`evidence/nat/ENVIRONMENT.md` — explicitly limits the claim: virtual network,
not a physical campus NAT or a success-rate measurement.

## Measurement

`evidence/media/MEASUREMENTS.md` records aggregate working set 242.2 MB and CPU
73.22 s for four loopback processes, plus first-media and recovery timings.
Teacher/forwarder network byte counters were not measurable in this session and
are not invented.

## Known gaps

Physical screen capture, 120 physical devices, campus NAT and long endurance are
not established. See [LIMITATIONS.md](LIMITATIONS.md).
