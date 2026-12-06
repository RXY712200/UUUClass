# Real end-to-end screen-broadcast latency (same PC, real VPS/RTC path)

1. Start `flash.ps1` (owned colour-flash source, epoch-ms toggle log, default 3 s period).
2. In the teacher client create/publish and start capturing the `Latency Flash` window over the real server/RTC path.
3. Join with the student, watch, wait until playback is continuous, then place the student window so the video surface centre is visible (`ipconfig`/UIA: the `ScreenFrame` bounding rectangle; write `{"centerX":X,"centerY":Y}` to `latency-meta.json`).
4. Run `sample.ps1` (samples the video centre every ~2 ms) then `node analyze.cjs`.
5. `latency-result.json` contains per-transition latencies; remove the CSV/meta files if they contain host-specific paths.

Measured on this host (2026-12-01): two runs with 1.5 s and 3 s flash periods agreed at
mean 1577 ms / 1518 ms, median 1601 / 1509, p95 1660 / 1538, max 1660 / 1538.
The figure is source-visual-change to student WPF paint (includes capture cadence,
MF encode, ingress/worker, RTC, receiver decode and the frame bridge). No stage split
was instrumented; time-to-first-frame was not isolated in these runs.
