# Section 37.1 — capture/lifecycle completion and B.4 adapters

Assignment roadmap: `78bf7f54b2c5d73e5c4254e9aee7d4db9d699494`.
Starting B revision: `252763001b386d90318e665b73847375b2acac3b`.
Continue the same independent `module/local-screen-media` branch / Draft PR7.
All implementation, tests and evidence remain inside this module. Accepted
feasibility logs and the six-cell matrix are preserved, not rerun or overwritten.

## Delivery

| Requirement | Change / observed evidence |
| --- | --- |
| Explicit whole-display capture | Owner explicitly selected adapter0/output0, 2560x1600, for approximately five seconds. Native enumeration now exposes adapter LUID/monitor identity/device name/attachment; FFmpeg receives both `d3d11va=cap:0` and output0 using the provided device. The chosen mapping is checked before launch and periodically; no source fallback. Actual run: 78 encoded, 78 decoded, 78 presented, one final AU flushed, zero forced stop/tail discard/mailbox drops. No screenshot or recording saved. |
| Source validation and lifetime | Selected window binds HWND, process/thread, process creation and class identity. Watcher readiness precedes capture; an out-of-context destruction hook latches window death, periodic heartbeat is required, and unexpected watcher exit fails capture regardless of exit code. Source is revalidated before restart. Wrong identity is rejected with zero encoder launches. Watcher crash stops the owned encoder. Display mode/mapping changes require explicit reselection. |
| Start/restart/stop | Close is idempotent and fences pending startup/restart. Race test requests restart then stop and observes one encoder only. Graceful FFmpeg `q` stop waits for completion and calls parser.end, emitting the last AU; forced abort records discarded tail rather than pretending it drained. Normal owned-window regression observes encoded==decoded with no tail discard. |
| Playback / recovery | Player accept/recover serialize with operation/byte caps before extra allocation. Decoder generations and raw output ordinals travel over a bounded private pipe to the native surface. Stale frame/reset generations are rejected. Win32 frame notifications coalesce; callbacks are actual native presentation, not an invented input-AU identity. Error during final drain remains an error; all cleanup actions still run. |
| Live S.3 source adapter | Real TLS1.3 mutual-auth loopback, exact US31 HELLO/READY/VIDEO/KEYFRAME_REQUEST/STOP, SHA256/order/flags, bounded immutable AU queue and serialized timed writes. Capture starts after READY only. Source drain precedes STOP; peer close is awaited. Invalid peer/client certificates, identity mismatch, no READY, disconnect and late truncated control are explicit failures. |
| Encoded receiver adapter | Synchronous callback-owned memory copy, bounded mailbox, sequence/discontinuity and IDR recovery. `observeSDK` uses local callback order and explicit stream generation/discontinuity; it does not fabricate sender/network identities. Actual new-generation native presentation is asserted after gap and slow-consumer recovery. |
| Isolated Electron boundary | B-owned IPC main-frame/teacher authorization, opaque current source token, teacher start/stop/restart and student state based on real native first presentation. Two isolated Electron windows plus native surface; no classroom authority or changes to A/C. Actual owned-window smoke passes; student control and stale selection are rejected. |
| Packaging choice | Compare pinned minimal LGPL FFmpeg/Windows MF, optional NVENC headers, current external GPL build, and existing native OS MF donor. A synthetic 3-frame OS software-MF probe succeeds. No LGPL binary is built or bundled, runtime fallback is not silently changed, and no project relicensing occurs. |

## Exact read-only compatibility inputs

S donor `8824e2a3526d23d3a82b0c2b65df9385ab6a9e1b`: actual ingest protocol,
Node TLS sender, native wire/control encoding, S.4 supervisor and S.2 encoded
observer. A/C donor `3cc2a2234cec3b6a6df2fac8da54557ba252ced9`: main-frame/role
mapping, preload and transport-authority contract. Neither branch/checkouts nor
ignored configuration/credential files were edited or copied. No main merge.

The S.4 supervisor is Linux/POSIX and uses its native SDK worker; that executable
is not available in this isolated Windows B checkout. The permitted alternative
used here is a clearly labeled **exact-protocol no-room Node ingress harness**.
It proves the real mTLS/US31/live-AU path and real playback, not execution against
the native S.4 binary, RTC SDK interoperability, cloud delivery or provider gates.
Those remain subsequent integration evidence. No VPS or real app/token was used.

## Focused reproducible validation

From `modules/local-screen-media`, install the locked development tools under
ignored `.local/electron` as shown in README, then:

```powershell
./build.ps1
./tests/tls-fixture.ps1
node --test tests/*.test.mjs
node tests/presentation-regression.mjs
node tests/presentation-generation.mjs
node tests/failure-regression.mjs
node tests/lifecycle-regression.mjs
node tests/s3-loopback.mjs
node tests/electron-demo-smoke.cjs
node tests/b37-summary.mjs
```

- Native build passes; **12 unit tests** pass, including callback-memory copying,
  real discontinuity semantics, bounded stall/cleanup continuation and IPC role
  checks, while retaining the original AU/S.3 regressions.
- Existing 12-frame numeric front-DC/back-buffer regression passes. Additional
  native framed test resets generation, sends stale reset/frame, then verifies
  only a current-generation frame/ordinal appears with the expected front pixel.
- Source lifecycle tests pass: identity mismatch before capture, stop during
  startup, restart/stop race, unexpected watcher loss, normal final-AU drain.
- **Nine mTLS cases** pass their positive/negative expectations: normal,
  encoded-callback gap, slow consumer, disconnected receiver, wrong server name,
  wrong CA, untrusted client certificate, missing READY, truncated control during
  final STOP drain. Wrong TLS/READY cases observe zero encoder starts. Gap and
  slow cases require an actual callback from a newer decoder generation.
- Actual Electron teacher/student interactions, selected owned-window native
  playback, stop/restart and permission checks pass. No screenshot assertion or
  subjective visual acceptance is substituted.
- Invalid/oversized/undecodable input, missing executable, bounded no-frame
  startup and owner abort checks pass. A known fault is also returned by stop,
  rather than suppressed; its negative test explicitly checks that result.

The selected-display command, run once under the owner's explicit selection:

```powershell
node src/cli.mjs run --source display --adapter 0 --display 0 --backend h264_nvenc --seconds 5
```

It ran before the final stale-reset hardening and subsequent focused regression
suite. The desktop was not recaptured to repeat tests; final native generation
hardening is separately validated by owned/synthetic input. The raw source,
selection, framing and presentation logs are retained under `evidence/b37/`.
No claim that every historical log came from the final binary is made.

## Evidence, attribution and bounds

`evidence/b37/summary.json` records exact source hashes (LF-normalized), current
native binary hash, donor revisions, selected-display result, per-role sampled
CPU/RSS/private memory and cleanup checks. Raw logs record process IDs/exits,
each ingress AU hash/sequence/flags, native generations and actual presentation.
Failed intermediate attempts are retained separately. Local test private keys
remain under ignored `.local`; no secret or screen image enters Git.

Per-role attribution uses the already authorized five-second run: one teacher
capture+encode process, one student software decoder, native presentation, and
Node framing/controller. This separates roles but is a short combined local
experiment, not teacher-only total host overhead or an all-time/simultaneous
memory peak. Short enumeration/sampling helpers are excluded. GPU utilization,
VRAM, physical scan-out and synchronized glass-to-glass latency are not measured.
Previous accepted six-cell measurements remain the performance evidence.

## Remaining limits / next integration gate

1. Adapter0/output0 on this Windows/GPU combination is verified; other adapters,
   hot-plug/HDR/protected desktops, older PCs and long-duration behavior are not.
   Identity checks and destruction monitoring do not turn HWND into a permanent
   application identity. No fallback to an unselected source is implemented.
2. Existing keyframe recovery replaces the single encoder serially with a short
   interruption. Raw GPU row pitch and original capture-clock timestamps remain
   inside FFmpeg; exported timestamps are monotonic AU-availability times. No
   zero-copy or codec architecture rewrite was attempted.
3. The SDK observer N-API/IPC bridge and actual S.4 native ingress/RTC round trip
   remain unexecuted. B's callback contract cannot infer network loss solely
   from a locally generated callback counter. Full product composition follows
   active C/S gates and must retain their existing authorities/authorization.
4. Electron demo playback is a separate native window, not an embedded student
   video view or remote classroom. User owns flash/text-clarity acceptance;
   generation/color checks are functional evidence only.
5. A shipping FFmpeg build/license/notice/patent decision is prepared, not legally
   cleared or delivered. Current GPLv3+ build stays external. No binary, driver,
   SDK, installer, new purchase, root license or shared workflow is shipped.
6. Module CI remains unconfigured because this assignment prohibits shared CI
   edits; the committed local commands/logs are the evidence. No production,
   physical-120-client, cloud or release PASS is asserted.

Normal commit/push updates existing Draft PR7 only. No merge, tag or release.
