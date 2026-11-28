# Local Measurements

These measurements were taken on the automated Windows build session. They are
not classroom measurements and must not be presented as 106-user capacity.

## Environment

- Windows 11 build 26300 (reported as Windows 10 Pro 2009 by `Get-ComputerInfo`).
- 4 endpoint process instances: 1 teacher + 3 students on loopback.
- Synthetic 640×360 VP8 source at 10 FPS and 500 kbps nominal.
- Teacher fanout 2, student fanout 3.
- Real Pion WebRTC edges, real route controller, real encoded forwarding and
  isolated Chrome presentation decode.

## Process sample (3-viewer run)

| PID | Working set | Private bytes | CPU seconds |
| --- | ---: | ---: | ---: |
| 30460 | 44.2 MB | 67.9 MB | 3.69 |
| 34344 | 69.2 MB | 93.8 MB | 46.92 |
| 45504 | 44.0 MB | 67.8 MB | 7.22 |
| 50084 | 84.7 MB | 110.9 MB | 15.39 |
| **Aggregate** | **242.2 MB** | — | **73.22 s** |

The processes were sampled after the graph settled. CPU includes startup and
the test session, not a fixed-rate classroom workload.

## Timings from `evidence/media/multi-viewer.json`

| Viewer | Join RPC | First encoded media |
| --- | ---: | ---: |
| 1 | 83.3 ms | 1286.5 ms |
| 2 | 81.3 ms | 1282.9 ms |
| 3 | 81.2 ms | 1282.8 ms |

The route used the teacher for viewer 1 and a student relay for viewers 2 and 3;
all three headless receivers reported `state=media-received` and `upstreamReady=true`; no browser presentation was attached.

## Relay failure recovery

`evidence/media/relay-failure.json`: the actual relay process was killed
abruptly. The remaining headless viewers reported `state=media-received` with new parents after
**3006.7 ms**. The route controller invalidated the failed edge and repaired the
subtree; the module did not start an independent retry loop.

## Presentation

`evidence/media/presentation-640x360.png` is a real screenshot of the isolated
view. The page reported:

```json
{"connection":"已连接","playback":"正在播放","badge":"画面已接收","videoReady":4,"videoWidth":640,"videoHeight":360,"hasStream":true}
```

`media.firstFrame` is generated only after the Browser decoder produces a frame.

## Not measured

- Teacher outbound bytes and per-forwarder network bytes: Windows has no
  per-process network byte counter exposed in this non-admin session; no value
  is invented. The synthetic nominal bitrate is 500 kbps, not a measurement.
- 106 simultaneous decoders, aggregate wireless throughput, AP behavior, long
  endurance and physical CPU/GPU attribution.
- Physical screen capture. The automated session returned
  `0x80070005` at WGC item creation; see
  `evidence/media/physical-capture-attempt.json`.
