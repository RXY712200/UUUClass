# Evidence

All outputs are sanitized; no AppId, token, secret or vendor binary is included.

| File | Content |
|---|---|
| `sdk-fetch.txt` | Official archive URLs, versions, sizes and SHA256 |
| `sdk-check.txt` | Header/API/DLL layout check output |
| `linux-lib-layout.txt` | Linux Server library file names and sizes |
| `windows-bin-layout.txt` | Windows DLL names and sizes |
| `linux-dependencies.txt` | `NEEDED` libraries for Linux `libVolcEngineRTC.so` |
| `windows-dependencies.txt` | Imported DLL names for Windows `VolcEngineRTC.dll` |
| `linux-symbols-server.txt` | Exported factory/builder symbols, Linux Server |
| `linux-symbols-desktop.txt` | Exported factory/builder symbols, Linux Desktop |
| `windows-exports.txt` | Exported factory/builder names, Windows x64 |
| `header-facts.txt` | Header excerpts for encoded input and callbacks |
| `terminal-sample.txt` | Official Linux Terminal sample hash and encoded-API absence |
| `s2-offline.txt` | S.2 MSVC build/link/load/config-check and fixture summary |
| `s2-toolchains.txt` | S.2 local toolchain availability |
| `s2-owner-authorization.txt` | Sanitized owner authorization and budget cap |
| `s2-live-attempt-20261129T0618/` | First live attempt: publisher success, receiver invalid-token failure |
| `s2-live-attempt-20261129T0631/` | Successful two-client attempt: 681 received/decoded frames and stills |
| `s3-offline.txt` | S.3 wire/queue, sender dry-run and loopback TLS results |
| `s3-loopback.txt` | Loopback mutual-TLS sender output |
| `s3_fixture_test` | Actual 60-AU fixture policy test output (see `s3-offline.txt`) |
| `s3-owner-authorization.txt` | Sanitized S.3 authorization and remaining access blockers |
| `s3-vps-preflight.txt` | Verified VPS SSH, native build/loader and offline ingest evidence |
| `s3-live-20261129T073002/` | One bounded SSH-tunnel live S.3 run: 625 decoded frames and resource evidence |
| `s4-workloads.txt` | Six 1080p workload fixtures: encoded bitrate/AU/IDR stats and offline ingress pacing |
| `s4-resource/` | Native 1/2/3/5/8/13-engine RSS/CPU/guard evidence |
| `s4-offline.txt` | Controller/fanout/worker/presence tests and supervisor smoke test |
| `s4-native-path.txt` | Actual native no-room one-ingress/two-worker run and bad-hash rejection |
| `s4-live-preflight.txt` | Owner-config validation, READY ordering, receiver/guard tests, no join |
| `s4-live-attempt-20261129T1048/` | Failed first attempt: receiver-only, CRLF env defect, no publisher |
| `s4-live-replacement-20261129T1054/` | Replacement live run: 114/114 publisher frames, 105/104 decoded receiver frames |
| `s4-nscale-offline.txt` | No-room N=3/N=5 fanout, slow-peer, memory refusal and diagnostics |
| `s4-live-three-20261129T1112/` | Three-AppId live: 117/117/117, three 109-frame decodes, graceful receiver exits |
| `s5-dynamic-lifecycle.txt` | No-room zero->one->three demand starts, drain, resources and limits |
| `s5-integrated.txt` | S.5 policy tests, native generation ACK/slot reuse and limits |
| `s5-run-controller.txt` | Runnable controller command, local check/blocker log and hashes |
| `fixture.txt` | Deterministic H.264 fixture metadata, hashes and NAL counts |
| `fixture-frame-000.png` | Readable 1080p fixture frame (frame 0) |
| `compile.txt` | Syntax/object compile commands and exits |
| `probe-linux-syntax.txt` | Raw Linux-header compile output (empty) |
| `probe-windows-syntax.txt` | Raw Windows-header compile output (empty) |

Not included because they were not produced: Linux link/load run, Windows MSVC build, engine instantiation, room join, frame delivery, decode or 120-viewer measurement.
