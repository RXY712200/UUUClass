# Windows RTC receiver boundary — Section 47.1

Read-only donor: S PR5 `be8e7b3dc3a2c856f742df7d38baaaf8528176f2`,
`src/s2_rtc_probe.cpp` EncodedObserver/RoomEvents/receiver lifecycle. The adapter
uses the actual Windows x64 SDK **3.60.107.2100**, archive SHA256
`3c90a7cb0e57a4e6b1f5eda3fa8dbfdb190635360a149cb739098713623463d7`.
Header/import-library/DLL hashes are in `evidence/b47/sdk-provenance.json`.
No vendor header, library, DLL or credential is copied into Git or the runtime ZIP.

## Build and tested boundary

```powershell
./scripts/build-receiver.ps1 -SdkRoot '<external Windows SDK VolcEngineRTC directory>'
```

MSVC x64 compiles/links `.local/receiver/rtc-receiver.exe` against the real
external `VolcEngineRTC.lib`. `/MT` supplies this helper's C++ runtime;
`/DELAYLOAD:VolcEngineRTC.dll` keeps the vendor runtime unloaded in fixture mode.
Dumpbin dependencies are recorded: normal imports bcrypt/kernel32, delayed
VolcEngineRTC.dll. SDK header warnings remain in the raw build log.

The no-room fixture implements the pinned `IEncodedVideoFrame` interface and
invokes the **same `Observer::onRemoteEncodedVideoFrame`** used by SDK callbacks.
It immediately overwrites the callback buffer after return. Successful native
SHA/framing/decoding proves that the queued AU owns its copy. This is neither a
mock RTC engine nor a real SDK room test: SDK initialization count and module
load are both zero throughout the no-room tests.

## Callback, queue and lifecycle

Actual pinned metadata used: `codecType`, `timestampUs`, `width`, `height`,
`pictureType`, `dataSize`, `data`. No sender sequence or RTP identity is invented.
The helper's sequence orders **local encoded callbacks only**. The opaque stream
token identifies the one selected media stream; SDK room/user/stream strings and
token remain private to main/helper.

The callback validates size/codec/dimensions and copies at most 2 MiB. It uses
try-lock/drop, never waits for JS, UI or pipe writes. Its queue is at most two
AUs/4 MiB plus one writer AU. Contention/overflow clears dependent queued frames,
keeps a separate recovery-needed flag and requests fresh IDR. The writer thread
checks complete SPS/PPS/IDR, computes SHA256 through Windows BCrypt and writes
the pipe. A blocked writer has a two-second cancellation watchdog; main/helper
lifetime is also bounded. Parent Node has an independent lifetime timer and
wait/kill fallback for its exact owned process. Forced termination is a failure
or explicit cancellation, never evidence of graceful leave.

Room publication/unpublication changes the native binding generation and retires
queued old frames. Node fences stream status before subsequent AUs, so old raw
decoder callbacks cannot reestablish playing state. EncodedReceiver/Player remain
the existing decoder/presentation path. Native raw-frame ordinals are decoder
outputs, not source-AU identities or physical scan-out measurements.

## Binary pipe

UR47, 80-byte little-endian header, then bounded payload:

| Offset | Bytes | Meaning |
| --- | ---: | --- |
| 0 | 4 | magic UR47 |
| 4 | 1 | type: status1, binding2, AU3, keyframe4, stop5, private config7 |
| 5 | 1 | H.264 IDR/SPS/PPS flags, same bit meanings as S.3 |
| 6 | 2 | zero reserved |
| 8 | 8 | native binding generation |
| 16 | 8 | local callback sequence |
| 24 | 8 | SDK timestampUs (fixture supplies synthetic timestamps) |
| 32 | 8 | opaque selected-stream token |
| 40 | 4 | payload length, <=2 MiB; private config <=16 KiB |
| 44 | 4 | status code |
| 48 | 32 | SHA256(payload) |

This is private process IPC, not another server protocol or media framework.
S.3 US31 remains unchanged. Config7 is length-prefixed UTF-8 appId/roomId/userId/
room token/expected streamId and bounded maxSeconds. It contains **no AppKey**,
is sent only over main/helper stdin, and is never a renderer operation or
command-line token. Corrupt/truncated/oversized IPC fails nonzero even after
valid earlier media. EOF without explicit STOP is not success.

## Future SDK mode — compiled, not executed here

```js
// Main process only, after actual S/C session authorization:
const bridge = new WindowsRTCBridge({maxMs: 45000});
bridge.on('fault', reportMediaFailureWithoutChangingClassroomState);
await bridge.start({mode:'sdk', allowRoomJoin: hostAuthorization === true,
  sdkDirectory: trustedExternalSdkBinDirectory, sessionConfig});
// On explicit stop, before the host's total budget expires:
await bridge.stop();
```

Default mode is fixture. SDK mode requires a literal host opt-in and the native
`--sdk-receiver --allow-room-join --sdk-dir` gates plus validated private config.
DLL loading uses an explicit absolute SDK directory and system DLL search, not
untrusted working-directory fallback. Session duration cannot exceed the native
lifetime; both native and parent deadlines cover setup, operation and teardown.
The host must reserve shutdown time rather than wait until the hard limit.

The real SDK path reuses ordinary createRTCEngine, encoded observer registration,
room handler/join, expected-stream-only `setVideoDecoderConfig(Encode)`, manual
video subscription and `requestRemoteVideoKeyFrame`. Auto audio/video publishing
and automatic subscriptions are disabled. No hidden multi-engine or AppKey.
Stop leaves the room, waits boundedly for onLeaveRoom, unregisters handlers,
destroys room/engine and drains the queue. It is compiled/linked only: admission,
actual SDK teardown behavior, remote payload format on Windows and network-loss
recovery still require a separately authorized real RTC test. Current input
contract requires H.264 Annex-B and recovery SPS/PPS/IDR; incompatible SDK output
fails visibly rather than pretending to decode.

The Node API is not added to any renderer preload or active A/C application.
SDK redistribution rights and the actual product session issuer are separate
S/C/D gates. The SDK-linked helper and vendor binaries are deliberately excluded
from the codec runtime ZIP pending that review.
