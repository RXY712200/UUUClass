# Capacity And Validation

## Limits

- Room viewers: 106 (`MaxViewersPerRoomLimit`).
- Total participants: 107 (`MaxParticipantsPerRoomLimit`).
- One endpoint's voluntary fanout: bounded by `MaxRelayCapacity = 20`; the
  native single-representation module path is tested at 2 and 3.
- One native capture source's physical copies: fanout plus Piik's transition
  slot. The module intentionally does not allow a one-child host because the
  native Source cannot prepare the route transition with that capacity.
- Signaling: one upstream `MaxSignalBytes` bound (64 KiB); no enlarged frame or
  array was introduced for 106 viewers.
- Encoded packet window: unchanged upstream `encoded.MaxPacketWindow`.

The 106-viewer population did not increase per-endpoint copy accounting.

## Route simulation

`tests/go/route_sim_test.go` uses the real upstream `internal/server/route`
controller. It covers 10, 30, 60, 100 and 106 logical viewers at fanout 2 and 3,
plus:

- preferred before fallback before teacher-direct;
- fallback use when no preferred relay exists;
- stale preferred parent IDs;
- unavailable class withdrawal and subtree repair;
- session fencing;
- capacity exhaustion and host capacity not being bypassed by class.

These are route simulations. They prove graph decisions, one upstream per
viewer, acyclic parent chains, fanout bounds and the absence of unauthorized
edges. They are not 106 decoded video streams.

## Real media validation

`tests/loopback_smoke.py` starts two independent module processes, the real
teacher-hosted HTTP/signaling service, the real nativehost/nativeviewer pipeline,
and reports encoded video receipt. `tests/multi_viewer_smoke.py` starts one host
and three viewers; with teacher fanout 2 it verifies that two viewers attach to a
student relay while all three report encoded media.

The synthetic 640×360 VP8 capture fixture is used only because the automated
Windows session denied WGC item creation (`0x80070005`). It exercises the real
route, native Source/Receiver/Edge, encoded forwarding and isolated Browser
decode path, but it is not a desktop capture claim.

`tests/cdp_probe.mjs` verifies the isolated presentation view's actual
`readyState`, `videoWidth`, `videoHeight` and `hasStream`. The captured
screenshot is in `evidence/media/`.

## What has not been proven

- 106 physical Windows devices, decoders, APs and switch ports.
- 106 simultaneous real video flows, aggregate CPU/memory or teacher NIC
  throughput.
- Long classroom endurance, wireless loss, AP roaming or VLAN transitions.
- A physical campus symmetric-NAT success rate.
- H.264 and VP8 at all requested bitrates on a physical capture encoder.

Do not convert the route simulation or the synthetic fixture into a real
classroom capacity claim.
