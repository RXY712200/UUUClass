# Version 1 local source/playback contract

Historical initial contract. [B4_INTEGRATION.md](B4_INTEGRATION.md) describes the
current serialized receiver, native generation framing, mTLS source adapter,
source identity binding and Electron adapter. It supersedes conflicting v1
statements below; the baseline version remains in Git history.

This is a B component contract, not a replacement S/P/teaching authority.

## Source

`new ScreenSource({source,hwnd|display,fps,bitrate}, selectedBackend)`; attach
`fault`, `sourceState`, `accessUnit` handlers before `await start()`. One instance
is one stream; `stop()` is repeatable. Use a new instance for an explicit new run.
`requestKeyframe()` coalesces requests; the current CLI backend stops/awaits the
old encoder, reacquires the same selected source and starts one new encoder.
It never runs two encoders for the same live source concurrently. One-second
restart spacing and 12-restart budget are explicit demonstrator bounds. A
restart briefly interrupts media; this is not native MFT seamless ForceKeyFrame.
Periodic GOP is one second. No hidden reconnect or source substitution.

Each callback owns `payload: Buffer` (one Annex-B AU, at most 2 MiB),
`type:3`, `flags` (IDR=1/SPS=2/PPS=4), `sequence: bigint`, and
`timestampUs: bigint`. IDR must carry both SPS and PPS (`flags=7`).
Wire dimensions are 1920x1080, FPS 10 or 15, codec H.264. Input is aspect-fitted
and letterboxed; source resize does not silently stretch it. `sourceState`
reports selected HWND client dimensions and availability. Raw input row pitch
is owned internally by FFmpeg; this contract exposes compressed AUs, not raw
GPU textures. The native playback callback exposes actual tightly packed BGRA
stride 7680. A raw-texture/stride callback would require a separate future API.

`timestampUs` is monotonic host AU-availability time relative to stream start,
not an original DXGI capture-clock timestamp or synchronized exposure time.
It remains increasing across encoder replacement. No B frames; one encoded
representation. No audio, capture screenshots or screen files are emitted.

## S.3 boundary

`pack(frame)` preserves S.3's existing US31/64-byte little-endian layout and
SHA-256(payload), with reserved bytes zero. `WireReader.accept` checks header,
length, hash, sequence, timestamps and flags, with HELLO before VIDEO and STOP
terminal. The local harness round-trips each AU through these checks.

A transport owner must send HELLO `[1920,1080,fps,1]`, wait for its authenticated
S.3 READY, subscribe to `accessUnit`, write packed AUs with bounded backpressure,
map S.3 KEYFRAME_REQUEST to `requestKeyframe`, and send STOP on termination.
The S donor's `s3_sender.mjs` currently reads fixtures; it cannot consume this
live source without that narrow future adapter. No claim of drop-in running
server integration or TLS validation is made by these local pipe tests.

## Receive and present

`Player.start()` opens the native surface. `Player.accept(frame)` validates
bounded Annex-B and skips dependent frames until a complete recovery IDR.
Call `await recover()` after discontinuity, discard dependent frames and request
a fresh recovery AU. Mature FFmpeg decoding feeds BGRA over a local anonymous
pipe to the native surface. Input AU writes have a two-second bound; first
native presentation after decoder start has a three-second failure bound.
Decoded dimensions/allocation are capped; output canvas is 1920x1080. Each
surface keeps two fixed raw frame buffers and one compatible back buffer,
recreated when the playback client resizes. One completed blit presents each
new frame. `presented` is reported after successful GDI drawing, with received
frame count, stride, sampled pixel hash and a front-DC pixel readback. It does
not prove monitor scan-out time or subjective quality.

The S receiver observer must copy `frame.data()` into owned storage before its
SDK callback returns, preserve metadata, and feed this same bounded receiver
contract; no decoder re-encode or P WebRTC stack is needed. Node adapter/IPC to
the C++ observer and Electron B.4 integration remain subsequent work.

## Bounds, faults and stop

The local mailbox holds at most two queued AUs / 4 MiB, plus one in-flight AU
of at most 2 MiB. Overflow clears queued reference dependencies, waits for a
complete IDR and requests recovery. No per-frame promise chain is accumulated.
Annex-B parsing bounds incomplete data; diagnostics retain 16 KiB per child;
sampling is serialized at 500 ms and per-run unique pixel samples cap at 256.
FFmpeg/OS pipes have backpressure; these are not claims of a universal process
RSS cap. Decoder codec-pixel cap includes H.264 1088-line coded padding and its
single allocation limit is 64 MiB, not total process memory.

Faults are explicit: source loss/minimize, encoder/decoder exit, malformed AU,
oversize/hash/order failure, stalled pipe, missing executable, startup timeout,
or exhausted restart budget. `runLocal` owns cleanup on success/failure and
accepts `AbortSignal` for stop. Ctrl+C/SIGTERM map to that stop in the CLI. No
arbitrary processes are killed; each spawned child is held and awaited with
bounded termination. `Player`/`ScreenSource` library callers must respond to
`fault` and call `stop()` in `finally`, as the demonstrator does. No signal can
guarantee cleanup after externally forced termination of the entire parent.
