# S.1 — Server SDK and execution environment research

Status: finite research complete; no production media path implemented.

## 1. Fixed inputs

- Worktree/branch: `module/server-media`
- Base main revision: `45aeb69904a12066b206de0da8d6a8934ba3b010`
- Read-only P input inspected at `972ff57b29e0dbded47824dd0fb4fff38ca32b03`.
- Project name: uuu-class. Project-code license remains undecided.

## 2. Verified SDK sources

Official Chinese SDK table:
<https://docs.volcengine.com/docs/zh/real-time-communication/rtc-get-sdk.md>

| Edition | Version | Official archive | SHA256 |
|---|---|---|---|
| Linux x86-64 Server | 3.60.107.700 | `upload_c75353ba9cc51d73829e232769de3351.zip` | `5e0a7ada27b517b84fd93a3b096972a3c31853ee4e547115908df7371227f50d` |
| Linux x86-64 Desktop | 3.60.107.800 | `upload_0d8ee810f3785c400dad7d6fbb229227.zip` | `5ec59c5e1899a8bc4d69a0141646c5659ce571d3071bdb3a63bbe2d41a51c7b5` |
| Windows x86-64 | 3.60.107.2100 | `upload_ea0375d4e0a1dba99e6c4adc082da1b3.zip` | `3c90a7cb0e57a4e6b1f5eda3fa8dbfdb190635360a149cb739098713623463d7` |

Archives were downloaded on 2026-11-29 from `https://portal.volccdn.com/obj/volcfe/cloud-universal-doc/...`; SHA256 values match the downloaded bytes. Sizes are recorded in `evidence/sdk-fetch.txt`. Reproducible fetch: `scripts/fetch-sdk.ps1`.

The Windows and Linux archives contain headers and libraries; the Windows archive also contains `VolcEngineRTC.lib`, `VolcEngineRTC.dll`, OpenH264, FFmpeg and audio model files. No LICENSE, COPYING or NOTICE file was present in any of the three archives.

Official Linux Terminal sample:

- `VolcengineRTC_QuickStart_Linux_Terminal_3.60.102.4800.zip`
- SHA256 `eecdfa5072085d0e79c885e8fdde1ee915992cf7ced2008e4bb18ba0c381370b`
- Inspected `rtc_engine_wrapper.cc`: it uses `kVideoSourceTypeExternal` and `pushExternalVideoFrame` for I420 frames. It contains no `pushExternalEncodedVideoFrame` call. It is not evidence that encoded H.264 input works.

Raw excerpt: `evidence/terminal-sample.txt`.

### Rights status

Unresolved. The SDK is vendor software supplied through the official portal; no redistribution grant was found in the archives or the fetch page. Do not commit vendor headers, libraries, DLLs or model data. Use an external SDK directory and the documented fetch/hash procedure. A legal/owner review is required before shipping or redistributing any vendor binary.

## 3. Verified API surface

The following are present in the Linux Server, Linux Desktop and Windows headers:

- `IRTCEngine::createRTCEngine`, `createRTCEngineMulti`, `destroyRTCEngine`, `destroyRTCEngineMulti`
- `setVideoSourceType(VideoSourceType)`
- `setExternalVideoEncoderEventHandler(IExternalVideoEncoderEventHandler*)`
- `pushExternalEncodedVideoFrame(int, IEncodedVideoFrame*)`
- `buildEncodedVideoFrame(const EncodedVideoFrameBuilder&)`
- `registerRemoteEncodedVideoFrameObserver` and `setVideoDecoderConfig`
- `kVideoSourceTypeEncodedWithoutAutoSimulcast = 3`
- `kVideoSourceTypeEncodedWithAutoSimulcast = 2`

Observed header facts:

- `pushExternalEncodedVideoFrame` accepts H.264 and ByteVC1 only, and the stream must be Annex B.
- `IEncodedVideoFrame` takes ownership of the supplied data. S.2 must still verify whether the SDK copies the buffer or adopts it and when `memory_deleter` runs; the probe allocates on the heap and supplies a deleter.
- Frame metadata includes codec type, picture type, rotation, width, height, capture timestamp (microseconds), DTS (microseconds) and a memory deleter.
- `IExternalVideoEncoderEventHandler` exposes `onStart`, `onStop`, `onRateUpdate`, `onRequestKeyFrame` and `onActiveVideoLayer`.
- `kVideoSourceTypeEncodedWithoutAutoSimulcast` requires the application to push every simulcast layer itself; the SDK does not generate small streams.

The Linux server and desktop `libVolcEngineRTC.so` both export `createRTCEngine`, `createRTCEngineMulti`, `destroyRTCEngine`, `buildEncodedVideoFrame` (mangled names). The Windows DLL exports the same factory and builder names (MSVC decorated). Raw outputs: `evidence/linux-symbols-server.txt`, `evidence/linux-symbols-desktop.txt`, `evidence/windows-exports.txt`.

## 4. Executed probes and limits

Executed on this Windows host:

- Header/API check with `scripts/check-sdk.ps1`: passed for Linux Server and Windows x64.
- C++ syntax-only compile against Linux Server headers with MSYS2 MinGW g++ 16.2.0: exit 0.
- C++ syntax-only compile against Windows headers with MSYS2 MinGW g++ 16.2.0: exit 0.
- Object-only compile against Linux Server headers: exit 0.
- Import/export inspection with `nm`/`objdump`: see evidence files.
- Dependency inspection: Linux requires `libatomic`, `libdl`, `libbytenn`, `libpthread`, `libm`, `libc`; Windows imports D3D11/DXGI/D3D9, OpenH264, RTCFFmpeg and standard Win32 libraries.

Not executed:

- Linking against the Linux `.so` and running the probe (host is Windows; no WSL/Ubuntu runtime available in this session).
- Loading the Windows DLL or running an MSVC build (`dumpbin`/MSVC toolchain absent).
- Any RTC room join, AppId, token, media publish or receive.
- Multi-AppId coexistence in one process.

Therefore a successful syntax compile is not media success, runtime success, ABI success or codec success.

## 5. Compatibility matrix

| Target | Headers compile | Binary inspected | Runtime probe | Room/media |
|---|---|---|---|---|
| Linux x86-64 Server 3.60.107.700 | yes (syntax-only) | yes (exports/deps) | no | no |
| Linux x86-64 Desktop 3.60.107.800 | same header family | yes (exports) | no | no |
| Windows x86-64 3.60.107.2100 | yes (syntax-only, MinGW) | yes (DLL exports/deps) | no | no |
| Windows MSVC ABI | not tested | .lib present | no | no |

No claim is made that Linux Server APIs are a superset of Desktop APIs; both were checked independently at the header level. No claim is made that one process can host multiple AppIds; `createRTCEngineMulti` exists, but coexistence still needs an actual runtime test.

## 6. Server-first implication

The encoded-input path is compatible with the intended server architecture: capture/encode once, push Annex-B H.264 into the RTC engine, and let the server route the stream. That is a header/API conclusion, not a measured no-transcode or capacity result.

P currently produces VP8/WebRTC media and exposes capture/publish through `host.start`, `capture.listSources`, `media.getStatus` and the presentation view. Reusing P's capture/encoding pipeline requires an adapter from P's encoded output to an Annex-B H.264 frame; P's current VP8 implementation must not be treated as an RTC SDK input without conversion. See `docs/INTEGRATION.md`.
