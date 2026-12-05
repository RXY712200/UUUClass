# B.1–B.3 completion candidate

Historical accepted feasibility report for head 2527630. Current Section 37.1
changes/evidence are in [B37_REPORT.md](B37_REPORT.md); statements below about
unexecuted whole-display capture describe that earlier head.

Base / assignment: `f398f85966e669b1ed168da2839856c6cf09516c`, §31.1.
Branch: `module/local-screen-media`. This is a finite local component candidate,
not independent acceptance, a server-mode release or B.4 integration.

## Implemented behavior and evidence

**B.1 — native capture:** actual Windows HWND capture through FFmpeg's native
GDI implementation, explicitly selected by handle. Validation creates its own
1920x1080 Win32 client containing text and an animated bar. Those pixels are
captured from Windows, not supplied as synthetic encoder input. Source status
reports dimensions, resize replaces the encoder serially, and minimize/loss
explicitly fails and releases resources. No other desktop window is silently
selected. DXGI Desktop Duplication is available as an explicit display option,
but has not been executed against the owner's desktop. The exact bounded
interactive command is in README. Raw row pitch remains inside FFmpeg; the
public source API exposes compressed AUs rather than a raw texture callback.

**B.2 — hardware-prioritized encode once:** actual bounded three-frame probes
try hardware MF, QSV, NVENC, AMF in order, then clearly labeled libx264 software.
This machine selects **NVENC on NVIDIA GeForce RTX 5060 Laptop GPU**. Hardware
MF selected AMDh264Encoder but failed `MF_E_UNSUPPORTED_D3D_TYPE`; QSV failed;
raw stderr is retained. It is not sufficient merely to enumerate an encoder.
One encoder handles the active source; a recovery/resize replacement awaits the
old process exit first. No fanout/duplicate encoding. SPS/PPS/IDR, AUD-delimited
Annex-B, monotonic AU-availability timestamps, S.3 header/hash/sequence rules,
2 MiB AU cap and bounded queue are enforced. Forced recovery currently replaces
the FFmpeg encoder, briefly interrupting the stream; it is not seamless MFT
ForceKeyFrame. Software fallback was actually decoded and presented separately.

**B.3 — actual live decode and present:** FFmpeg's native H.264 decoder streams
BGRA over a local pipe into a compiled Win32 surface. It presents while input
is being captured/encoded, before process completion; no post-run file decoder
stands in for playback. Native events count completed presentations, stride and
front-surface readback. Decoder restart waits for SPS/PPS/IDR after loss. Slow
consumer pressure drops dependencies and recovers without unbounded buffering.
The source/receiver APIs and future S encoded callback/B.4 boundaries are in
CONTRACT.md; no donor branch is changed or RTC session opened.

## Owner-reported flash

The initial native demonstrator cleared the visible window white before drawing
each image; the owner observed flashes during development. This was a concrete
presentation defect. Both fixture and playback now paint the complete client
image into a persistent back buffer, suppress WM_ERASEBKGND and perform one
completed target blit per new frame. Resize replaces/releases the compatible
bitmap/DC. `presentation-regression.jsonl` verifies 12 alternating solid frames
against actual front-DC RGB values after successful buffered presentation.
The owner still performs final visual acceptance; no screenshot interpretation
or subjective smoothness claim substitutes for it.

## Reproducible checks

Commands, in order, from this module directory:

```powershell
./build.ps1
node --test tests/*.test.mjs
node tests/presentation-regression.mjs
node tests/failure-regression.mjs
node tests/native-validation.mjs
node tests/summarize.mjs
```

- Native g++20 Windows build: passed, warnings/errors retained in build logs.
- Seven unit regressions: streaming byte-split AU ownership (including the exact
  2 MiB boundary), malformed/oversized
  AU, exact S.3 fields/hash/order/STOP, bounded IDR mailbox and source/rate input.
- Native color regression: 12 actual buffered target-DC readbacks passed.
- Failure regression: oversize/invalid syntax, structurally framed invalid codec
  data, three-second no-presentation deadline, missing executable and explicit
  owner abort with process cleanup passed.
- Eleven native scenarios: six actual-window FPS/bitrate cells, synthetic normal,
  dropped-frame recovery, temporary slow consumer, real window resize, software
  fallback. Minimize and disappeared HWND are additional expected failures,
  with messages retained rather than silently converted into success.
- Each actual AU is packed and revalidated using S.3 SHA-256/order/flags checks.
  The local test uses anonymous pipes/in-process framing, not cloud transport.

`evidence/measurements.md` is generated from actual final result JSON, not hand
filled. Normal real-window six-cell results: approximately 9.2–9.3 encoded FPS
for target 10, 14.0–14.2 for target 15, with zero queue drops. Measured rates are
approximately 0.93–0.94/1.38–1.42/1.86–1.89 Mbps for nominal 1/1.5/2 Mbps. Measurements
include startup/cleanup in their elapsed denominator; nominal is not measured
throughput. Exact frame counts, IDR sizes, timing gaps and recovery duration are
in results.json. No 0.8 Mbps experiment was needed for this finite matrix.

`native-final.jsonl` contains each AU hash/sequence/timestamp, presentation,
source transition, process start/exit and sampled process CPU/RSS/private bytes.
Sampled memory/CPU scope is Node + encoder + decoder + presenter, excluding
fixture, source watcher and short measurement helper. Sum of per-process peaks
is conservative bookkeeping, not a simultaneously observed or all-time RSS peak.
GPU model/driver/backend are recorded; GPU utilization/VRAM and hardware video
engine load were not measured. Source/compiler/executable hashes and sample
aggregates are in summary.json. Failed/intermediate attempts are retained and
must not be confused with final passing logs.

Normal window runs sampled approximately 0.31–0.50 CPU core equivalents for the
measured pipeline (not the teacher encoder alone). Summing per-process sampled
RSS peaks gave approximately 387–415 MiB, excluding the processes named above;
this is neither a hard memory budget nor an all-process simultaneous peak.
`cleanup-proof.jsonl` reopens every PID observed in the final run after its
completion and records that none remains available. Individual held children
are also awaited by the cleanup implementation; no unrelated process is killed.

## Limits and remaining owner actions

1. Select the intended real display/window and run the bounded command in the
   logged-in Windows desktop. Whole-display DXGI, protected windows, lock screen,
   occlusion behavior, multi-adapter/HDR/DPI combinations and older teacher PCs
   are not validated by the owned-window test. Raw GPU stride/capture-clock
   callbacks and zero-copy capture-to-encode are not provided; CPU conversion,
   pipe copying and software decoding remain in this demonstrator.
2. Confirm actual text clarity, visual smoothness and absence of the reported
   flash on the updated surface. Numeric paint/readback checks do not prove
   subjective quality, physical scan-out or synchronized glass-to-glass latency.
   First-presentation time is process-start-to-callback, not end-to-end exposure
   latency. No long-duration/thermal or classroom/120-viewer media claim.
3. Review external FFmpeg distribution rights before product packaging. The
   tested GPLv3+ build/libx264 is external-only; no bundled binary, restricted
   RTC SDK, whole OBS or project-license change is included. This is a developer
   demonstrator, not an installer requiring no development environment.
4. Future S transport must bind READY/keyframe feedback and bounded live AUs;
   S's current fixture sender is not already a live-screen adapter. Future S
   receiver must copy callback-owned encoded bytes into this player contract.
   Electron B.4 and C/S integration require separately assigned work. No A UI
   changes, P2P work, VPS login, network listener, firewall changes or RTC joins.

Normal commit/push and a separate draft PR are the delivery boundary. No merge,
tag or release. Harness A and S mutable checkouts/branches remain untouched.
