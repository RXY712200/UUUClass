# UUUCLASS P2P Media Module

Self-contained teacher-hosted screen-distribution module for UUUCLASS, built on
the pinned Piik revision `c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32`.

The module is an independent child process (`uuuclass-p2p.exe`) controlled by
the UUUCLASS Electron main process through a versioned NDJSON interface. It does
not modify or run the teaching application's UI, classroom data, roster,
attendance, exercises or submissions.

## Scope

- One teacher publisher, up to 120 student viewers, teacher-hosted operation.
- Windows native screen/window capture through Piik's WGC + Media Foundation /
  libvpx pipeline.
- H.264 or VP8, 1920×1080, 10/15 FPS, 0.8/1/1.5/2 Mbps test profiles.
- Encoded RTP forwarding, not per-hop re-encoding. The optional Piik
  relay-derivation path is disabled.
- Student-assisted P2P forwarding with a bounded fanout of 2–3 on the native
  single-representation path.
- No audio, microphone, camera, recording, remote control or student screen
  capture. These capabilities are absent from the module path, not merely
  hidden in a UI.
- No SFU, public tunnel, TURN, third-party signaling service or mandatory public
  STUN server.
- Optional external STUN survey destinations can be configured when the campus
  network provides them; ordinary ICE works without them.

## Quick start

Requirements: Windows 10/11, Go 1.27.4, Node 24.x, npm 11.x, Visual Studio 2022
C++ Build Tools with the Windows SDK. The native helper also downloads the
pinned WebRTC SDK from `native/capture/windows/webrtc-dependencies.json`.

```powershell
cd modules\p2p-media
.\scripts\build.cmd
.\scripts\test.cmd
```

The `.cmd` wrappers invoke PowerShell with `-ExecutionPolicy Bypass` because a
fresh Windows profile commonly blocks unsigned `.ps1` files. The equivalent
explicit command is:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build.ps1
```

Artifacts are written to `dist/` and are not committed. The module binary is
`dist\uuuclass-p2p.exe`; the native capture helper is
`dist\runtime\native\piik-capture.exe`.

Run the Chinese demonstration UI:

```powershell
.\scripts\demo.cmd                 # physical screen capture
.\scripts\demo.cmd -Synthetic      # verification-only 640x360 VP8 source
```

A physical screen capture requires the local Windows screen-capture permission
for `piik-capture.exe`. The automated build session used for this delivery
returned `0x80070005` at Windows Graphics Capture item creation. The native
helper builds and its upstream tests pass, but a physical desktop capture was
not available in that session; see [Limitations](docs/LIMITATIONS.md).

## Module interface

All requests, responses and events are UTF-8 newline-delimited JSON on
stdin/stdout. Stdout contains protocol messages only. Diagnostics go to stderr
or `--log-file`.

```json
{"version":1,"id":"request-1","method":"module.info","params":{}}
{"version":1,"id":"request-1","ok":true,"result":{}}
```

Public methods: `module.info`, `module.shutdown`, `capture.listSources`,
`host.start`, `host.stop`, `host.authorizeViewer`, `host.removeViewer`,
`viewer.join`, `viewer.leave`, `media.getStatus`, `relay.getStatus`,
`relay.setPolicy`, `diagnostics.getSnapshot`.

The full contract is in [contracts/module-v1.md](contracts/module-v1.md) and
[contracts/module-v1.schema.json](contracts/module-v1.schema.json).

## Directory map

| Path | Purpose |
| --- | --- |
| `upstream/piik/` | Pinned upstream source and the narrow upstream modifications |
| `adapter/` | Go module process, native media bridge, policy, presentation service |
| `contracts/` | Versioned module request/response/event schemas |
| `scripts/` | Reproducible Windows build, test and demo commands |
| `tests/` | CLI, real media, presentation, route-simulation and load harnesses |
| `docs/` | Architecture, integration, NAT, capacity, evidence and limitations |
| `evidence/` | Raw validation transcripts and measurements produced locally |

Validation results and the exact distinction between route simulation, real
loopback media, virtual NAT fixtures and unproven physical classroom capacity are
in [docs/EVIDENCE.md](docs/EVIDENCE.md) and [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Branches and delivery

Implementation branch: `module/p2p-media`, based on UUUCLASS `main` at
`4bee7f51bdc142b611a7c9714a5b038719e68a78`. The draft PR targets `main` and
must not be merged by the implementer. Codex's `phase-a/local-teaching` branch
is untouched.


Section 15.4 integration candidate: see [source selection](docs/INTEGRATION_SELECTION.md)
and [current integration validation](docs/INTEGRATION_VALIDATION.md). Production
signaling now requires HTTPS/WSS and caller-supplied teacher certificate trust;
see the optional module-v1 fields in [the contract](contracts/module-v1.md).
Authenticated teaching-admission bootstrap is not yet integrated.
