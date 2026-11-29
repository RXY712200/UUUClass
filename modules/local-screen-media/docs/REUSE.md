# Source selection and rights

Assignment/base: `f398f85966e669b1ed168da2839856c6cf09516c`, roadmap §31.1.
Read-only donors: P `4aedcaf1a5b00565fdd5285efa23829e5a1b6cdc` and
S `575ab1ef5bc00c749bc70fe8888bf10845e7c312`. No merge or shared build directory.

| Candidate inspected | Actual code / behavior | Selection |
| --- | --- | --- |
| Piik bundled in pinned P donor, original foundation `c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32`, MIT | `native/capture/windows/capture_target.cpp`, `main.cpp`, `h264_encoder.{h,cpp}`, `h264_decoder.h`; WGC frame pools/D3D11 textures, `MFTEnum2` hardware enumeration, `LiveEncoder`, `ForceKeyFrame`, async MFT event ownership. P presentation `app.js` uses WebRTC `ontrack` and `requestVideoFrameCallback`. | Preserve donor. Existing physical WGC creation failed `0x80070005`; existing real playback evidence is synthetic 640x360 VP8. Its native entry point/dependency closure also includes unrelated audio/VP8/WebRTC. Do not duplicate that stack or claim it proves screen H.264. Use its recovery-first/presentation evidence boundary, not its full transport. |
| Microsoft Win32 WGC sample `ee50e2ea137dcef7b82ba504eff7435e5ebf5294`, MIT | `cpp/ScreenCaptureforHWND/ScreenCaptureforHWND/SimpleCapture.cpp`: `CreateCaptureSession`, `OnFrameArrived`, swapchain `Present1`, size-triggered pool `Recreate`, event revocation/`Close`. | Good GPU surface approach for later zero-copy integration. Does not supply H.264 encoding. Not copied; compiling a second WGC stack would not solve the existing capture-access evidence gap. |
| OBS Studio `6b658101861d406e6e5c0e2d3c99fa094a0bfde4`, GPL-2.0-or-later | `plugins/win-capture/duplicator-monitor-capture.c`: `choose_method`, `reset_capture_data`, `duplicator_capture_tick`, `free_capture_data`; WGC/DXGI selection and resource lifecycle. Project encoder/plugin tree also provides hardware integration. | Research only. No OBS code, plugins, binaries or libobs dependency imported. Avoid whole OBS and unresolved project-license compatibility. |
| FFmpeg n9.0.2 tag object `ce8f11b9fac4cd7ccfb41ca7c01bc17f5cda8cc3`, peeled source commit `946fcce07b6dcd0331c8cc609192aeff5e1924f8` | `libavfilter/vsrc_ddagrab.c`: `init_dxgi_dda`, `next_frame_internal`, `ddagrab_request_frame`, `ddagrab_uninit`; `libavdevice/gdigrab.c`: HWND `GetDC`, `gdigrab_read_packet`/`BitBlt`, paced frames and `gdigrab_read_close`; `libavcodec/mfenc.c`: hardware flag, MFT selection, low-latency/scenario setup. Native H.264 decoder and libswscale used for live output. | Selected through separate executable pipes. Existing installed 9.0.2 Windows build supports DXGI and HWND GDI. Hardware is established by actual three-frame encode/Annex-B validation, not by encoder names alone. NVENC selected after MF/QSV failures. |
| S donor | `docs/INGEST_PROTOCOL.md`, `src/s3_sender.mjs`: exact US31 64-byte header, SHA-256, HELLO/READY/VIDEO/KEYFRAME_REQUEST/STOP, 2 MiB cap. `src/s2_rtc_probe.cpp` remote encoded observer writes `frame.data()` during callback; publisher accepts Annex-B at 1920x1080, timestamp microseconds, no automatic simulcast. | Reuse existing S.3 layout and AU/recovery rules. No RTC SDK redistribution/init/join; donor sender remains fixture-only and needs a future live-source adapter. Preserve callback ownership by copying before returning. |

Source URLs are the official repositories with the revisions above:

- https://github.com/FFmpeg/FFmpeg/tree/946fcce07b6dcd0331c8cc609192aeff5e1924f8
- https://github.com/microsoft/Windows.UI.Composition-Win32-Samples/tree/ee50e2ea137dcef7b82ba504eff7435e5ebf5294
- https://github.com/obsproject/obs-studio/tree/6b658101861d406e6e5c0e2d3c99fa094a0bfde4
- https://github.com/RXY712200/UUUClass/tree/4aedcaf1a5b00565fdd5285efa23829e5a1b6cdc/modules/p2p-media
- https://github.com/RXY712200/UUUClass/tree/575ab1ef5bc00c749bc70fe8888bf10845e7c312/modules/server-media

## Dependency and distribution boundary

No third-party source or executable is committed or bundled. FFmpeg's default
license is LGPL-2.1-or-later, but the tested Gyan Windows binary explicitly has
`--enable-gpl --enable-version3` and libx264, so **that actual build is GPLv3+**.
Do not describe the tested binary as LGPL-only. It is independently installed,
external-only research tooling. Invoking it is not a project-wide relicensing
decision or approval to redistribute a combined installer. Production packaging
needs a reviewed compatible build/license choice, source/notice obligations and
patent assessment. No GPL/OBS implementation has been copied into this module.

The authored Win32 glue links the Windows SDK system APIs and is built locally
with MinGW-w64/GCC. GCC runtime libraries carry their upstream licenses and GCC
Runtime Library Exception; the local static-runtime build is ignored, not a
delivered binary. No vendor RTC SDK is used here. Project-wide license remains
undecided. Exact executable/compiler versions and hashes accompany evidence.
