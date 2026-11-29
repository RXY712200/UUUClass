# S.2 readiness and P integration

## Recommendation

S.2 is conditionally ready: the official SDK API surface supports the intended server-first encoded-video path, and the headers compile against both Linux Server and Windows SDKs. S.2 must start with a constrained offline/link/runtime gate, not a 120-viewer claim.

## Required S.2 gates

1. **Native link and load**
   - Ubuntu 24.04 x86-64, GCC toolchain, extracted Linux Server 3.60.107.700.
   - Run `scripts/build-linux-probe.sh`; it links `libVolcEngineRTC.so` and checks `ldd`.
   - Confirm all `NEEDED` libraries resolve. `libbytenn.so` must be on the loader path.
2. **Engine lifecycle without media**
   - Create/destroy one engine, with no room join.
   - Then two engines with separate AppIds in one process; if either initialization interferes, isolate each AppId in its own helper process. Do not claim multi-AppId coexistence until measured.
3. **Authorized room probe**
   - One real AppId and server-generated token, one publisher and one subscriber.
   - Push one valid Annex-B H.264 IDR frame with SPS/PPS and verify a remote decoder presents it.
4. **Encoded input contract**
   - Verify H.264 Annex-B, SPS/PPS placement, IDR/P behavior, timestamps, keyframe requests and bitrate updates against the SDK's actual behavior.
   - Confirm whether any transcode occurs; do not claim passthrough from headers alone.
5. **Capacity and isolation**
   - Measure CPU/memory/network on the 2 vCPU/1 GiB VPS only after authorization.
   - Media failure must not block classroom business communication.

## Mapping to P (fixed revision 972ff57)

P is a self-contained WebRTC/P2P module. Its relevant public surface is:

- `capture.listSources` and `host.start` for teacher capture/publish.
- `media.getStatus`, `media.firstFrame`, `media.state` for viewer playback state.
- `viewer.join` and `viewer.leave` for student playback.

The transport contract is newline-delimited JSON over stdin/stdout; media pixels are not carried on that interface. P also has a loopback presentation view for local decoding.

The server path should preserve one capture/encode pipeline:

- Keep P's capture selection and source lifecycle.
- Introduce an encoded-frame boundary that can produce either P's current VP8/WebRTC output or Annex-B H.264 for the RTC SDK.
- Do not feed VP8 bytes to `pushExternalEncodedVideoFrame`; the SDK accepts H.264 and ByteVC1 only.
- Keep the P VP8 path working; S.1 does not require changing it.

The adapter should be a new module boundary, not a fork of the RTC SDK and not a second teaching authority. Identity, classroom membership, tokens and durable state stay with the teaching application.

## Non-goals

- No 15-AppId fanout.
- No production server deployment, VPS login or paid service activation.
- No claim of no-transcode, 120-viewer capacity, codec quality or multi-AppId support without runtime evidence.
- No vendor binaries or headers in the repository.
