# B.4 component boundary — Section 37.1

This accepted boundary is retained. [RTC_RECEIVER.md](RTC_RECEIVER.md) and
[B47_REPORT.md](B47_REPORT.md) describe the subsequent SDK-typed native receiver
and configurable S.3 startup deadline. Statements below that the native observer
pipe is not implemented describe the Section37 head, not the current candidate.

This module prepares media adapters. It does not integrate or replace the active
A/C teaching authority, S publisher/SDK worker or their state machines.

Read-only references inspected:

- S PR5 `8824e2a3526d23d3a82b0c2b65df9385ab6a9e1b`: INGEST_PROTOCOL,
  s3_sender.mjs, s3_wire.{h,cpp}, s4_native_supervisor.cpp and encoded observer
  in s2_rtc_probe.cpp.
- A/C integration `3cc2a2234cec3b6a6df2fac8da54557ba252ced9`: main.cjs,
  preload.cjs and classroom-transport integration contract. The real app maps
  `roles.get(event.sender.id)` and checks `event.senderFrame === mainFrame`.

## Live source to existing S.3 ingress

```js
const source = new ScreenSource({source:'window', hwnd, identity, fps:15,
  bitrate:1500000}, selectedBackend);
const sender = new S3SourceAdapter(source, {
  host, port, servername, ca: caFile, cert: clientCertFile, key: clientKeyFile
});
sender.on('fault', onMediaFailure); // notify teacher; preserve teaching plane
try { await sender.start(); /* explicit stop condition owned by host */ }
finally { await sender.stop(); }
```

Pass explicit endpoint and local certificate files; no AppId/room/token belongs
in this adapter. Node TLS 1.3 verifies the relay chain and DNS/IP identity, and
the ingress authenticates the client certificate. This follows S's sender
transport rather than introducing another networking framework. Source start
occurs only after authenticated TLS, HELLO and READY. HELLO is exactly
`[1920,1080,fps,1]`; no second encoder or repeated fixture stream is generated.

VIDEO packets reuse US31's exact 64-byte layout, immutable copied AU, SHA-256,
monotonic source sequence/timestamp and flags. Native S.4 uses zero-initialized
digest bytes in empty READY/KEYFRAME_REQUEST/STOP controls; the adapter accepts
that representation and SHA256(empty) only for those empty controls. VIDEO
always uses its real digest. Controls have a 4 KiB staging bound. READY is
one-shot; KEYFRAME_REQUEST forwards to the existing coalesced source recovery.

One serialized writer holds one AU in flight; Mailbox adds at most two queued
AUs/4 MiB. Overflow discards dependencies and requests IDR. Writes have a
two-second bound. Stop first drains the source (including parser.end's final
AU), closes/drains its mailbox, writes STOP, then keeps reading until the relay
closes or a three-second close deadline expires. It does not mask a truncated
control received during final drain as a successful stop. On fault, destroy the
socket and stop owned source processes; host calls stop in finally. There is no
automatic reconnect, certificate bypass or cloud initialization.

The test server is explicitly an **exact-protocol Node harness**. Its mTLS,
US31 validation, zero-hash control representation, READY, feedback and STOP are
real; it never calls an RTC SDK. The current S.4 supervisor uses Linux/POSIX
headers (`arpa/inet.h`, `sys/prctl.h`, poll/fork/wait) and its native SDK worker.
It is not an executable in this isolated Windows B checkout. No VPS, SDK or
Harness configuration was accessed to run it. Real S.4 binary interoperability
remains a later no-room/integration gate; this harness is not that proof.

## S encoded observer to native playback

```js
await receiver.start();
// Call synchronously while callback-owned data is still valid:
receiver.observeSDK({payload: callbackBuffer, timestampUs,
  streamGeneration, discontinuity: sdkReportedDiscontinuity});
// Or a transport that preserves source sequence can use receiver.push(frame).
```

`observeSDK` copies before returning, rejects retired stream generations and
creates a new recovery epoch on stream replacement/explicit discontinuity.
Its sequence is a **local callback-order counter**, not a sender AU identity or
proof of network loss. The S SDK owner must supply a supported timestamp and
stream-generation/loss notification; no nonexistent SDK method is assumed.
The current S observer writes bytes only. Its N-API/IPC bridge and callback
metadata extraction are not implemented or tested inside the S branch here.

`push` checks metadata/order/AU bounds, copies callback memory, discards dependent
frames after a gap, and requests a complete SPS/PPS/IDR before playback. Replayed
or retired epochs are rejected. The queue is bounded by two AUs/4 MiB plus one
in flight; no callback waits for UI or grows an unbounded promise chain. Direct
Player accept/recover calls are also serialized with two pending-operation and
4 MiB caps; overload is rejected before copying another AU.

Each decoder gets a monotonically increasing local generation. Fixed-size BGRA
frames carry UBF1 generation and raw decoded ordinal to the native surface;
reset discards old generations. A coalesced Win32 message displays the latest
complete buffer rather than posting an unlimited message per frame. Presented
events refer to the actual decoder generation/raw output ordinal. They do not
claim correspondence to an input AU, RTP packet or physical monitor scan-out.
Only current-generation callbacks establish playing/recovered state or clear
startup deadlines. Normal stop drains decoder output and native presentation;
recovery intentionally discards the old reference chain. Error/cleanup failures
during final drain remain failures and do not skip other owned resources.

## Electron host binding

```js
const removeHandlers = installElectronAdapter({
  ipcMain, controller,
  roleOf: sender => roles.get(sender.id) // existing A/C role map
});
controller.on('state', state => /* existing authorized media notification */);
// On shutdown: await controller.stop(); removeHandlers();
```

The B-owned IPC channel is `uuu-b-media-v1`. Main-frame/host role checks protect
source listing/start/stop; students can read media state only. The host keeps
the selected source descriptor under an opaque temporary token; renderers cannot
inject an arbitrary HWND/adapter/config. Refresh invalidates old selection
tokens. Window selection binds HWND + process/thread + process creation + class
identity, then watcher readiness is confirmed before encoder launch. Watcher
death, lost heartbeat, minimize, destruction or identity mismatch fails capture.
DXGI binds both explicit adapter device and output, then rechecks the identity,
attachment, device name and mode; no fallback to another display is allowed.

`LocalMediaController` is an offline/demo controller using local encoded
callbacks. It has no classroom identity, admission, attendance or persistence.
The isolated demo has two Electron windows and a separate native playback
surface; student playing state comes from actual native presentation. It is not
an embedded Electron video view, two remote clients, or RTC transmission.
The production composition must inject the reviewed S transport/receiver and
retain the existing A/C authority. Media errors must not mutate teaching state.

No A/C UI, preload, role map, shared workflow or S worker is changed. The owner
retains visual acceptance. Main-app B.4 integration follows C/S review, not this
component demonstrator.
