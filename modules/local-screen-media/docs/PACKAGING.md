# Packaging choices — no binary redistribution in this candidate

Historical Section37 comparison. [SHIPPING_RUNTIME.md](SHIPPING_RUNTIME.md)
records the actual Section47 LGPL-profile build, corresponding source/notices,
clean-PATH tests and local candidate archive; no public release was made.

The current externally installed test FFmpeg is still Gyan **9.0.2 GPLv3+**.
Nothing in this work relabels it LGPL or authorizes bundling it. The architecture
can use a separate executable with a restricted build instead of copying codecs.
No FFmpeg, OBS, proprietary SDK, GPU driver or Electron binary is committed.

## Practical choices

| Choice | Reuse and evidence | Consequence |
| --- | --- | --- |
| Minimal LGPL FFmpeg + Windows Media Foundation | FFmpeg n9.0.2 source `946fcce07b6dcd0331c8cc609192aeff5e1924f8`; gdigrab/ddagrab, native H.264 decoder, h264_mf, libswscale and pipes. One bounded synthetic 3-frame probe with `h264_mf -hw_encoding 0` succeeded using the OS `H264 Encoder MFT`; raw command/log in mf-software-option.json. | Feasible software fallback without libx264. This is codec/API feasibility in the existing binary, **not a newly compiled LGPL distribution**, full playback/performance validation or hardware guarantee. Existing runtime probe still uses its accepted libx264 fallback; a shipping profile must select the non-GPL fallback explicitly. |
| Add NVENC to that minimal build | Pin nv-codec-headers tag n13.0.19.0, peeled commit `e844e5b26f46bb77479f063029595293aa8f812d`; header nvEncodeAPI.h carries MIT-style terms. Driver >=570 is documented for that pin. Existing actual NVENC captures/playback prove this machine's backend, not a rebuilt binary. | Preserve headers' notices, audit resulting configure/license output and installed-driver requirements. Do not bundle an NVIDIA driver or infer the header license licenses all SDK/driver redistribution. AMF/QSV can be reviewed later if needed; no extra SDK dependencies are selected now. |
| Keep current external full GPL build for development | Existing reproducible probes and accepted measurements. | Suitable for current external research; it is not an approved product packaging decision. A separate process does not erase copyright/source/notice obligations when distributing binaries. |
| Direct native OS Media Foundation | The existing MIT Piik donor already supplies MF encoder/decoder/resource code. | Possible future way to remove FFmpeg packaging dependence, but would need integration and platform testing. No encoder rewrite or second native architecture was started for this assignment. |

## Proposed minimal build input, not an executed build recipe

Pin FFmpeg source above. A candidate Windows configure profile should begin
with `--disable-autodetect --disable-gpl --disable-nonfree --disable-version3`,
disable unrelated programs/devices/network, and enable only ffmpeg, avdevice,
avfilter, avformat, avcodec, avutil, swscale; gdigrab/lavfi inputs; h264/rawvideo
demux/mux/parser; H.264/BMP/rawvideo/wrapped-frame decoding; h264_mf/rawvideo
encoding; ddagrab/hwdownload/format/scale/pad/setsar/realtime (and synthetic test
source only for tests); h264_mp4toannexb and h264_metadata bitstream filters;
Media Foundation/D3D11VA and pipe protocol. Dependency selections must be checked
against that configure output, not copied blindly. NVENC optionally adds only
the pinned ffnvcodec headers/backend; no libx264/libx265/nonfree libraries.

Prefer shared FFmpeg libraries if linking libraries later; the current bridge
invokes an executable. Record compiler/toolchain, full configure output,
dependency closure, patches, source/binary hashes and corresponding source.
Verify resulting `ffmpeg -L/-buildconf`, notices, replacement/relinking rights
where applicable and EULA/download attribution before an installer is approved.
Do not claim this proposed profile has built, passed tests or met every legal
obligation. Electron 45.5.0 and Playwright 1.65.1 are development dependencies,
with the transitive versions/integrities/licenses pinned in package-lock.json;
Electron/Chromium third-party notices also matter if later redistributed.

Codec patent rights are separate from copyright licensing and are not decided
by selecting LGPL or calling an OS codec. Jurisdiction/use-specific patent and
distribution review belongs to the product packaging decision. No purchases,
project-wide license change or legal clearance is asserted here.

Primary sources checked:

- [FFmpeg license and compliance guidance](https://ffmpeg.org/legal.html)
- [Pinned FFmpeg configure](https://github.com/FFmpeg/FFmpeg/blob/946fcce07b6dcd0331c8cc609192aeff5e1924f8/configure)
- [Pinned nvEncodeAPI header notice](https://github.com/FFmpeg/nv-codec-headers/blob/e844e5b26f46bb77479f063029595293aa8f812d/include/ffnvcodec/nvEncodeAPI.h)
- [Pinned nv-codec-headers driver requirements](https://github.com/FFmpeg/nv-codec-headers/blob/e844e5b26f46bb77479f063029595293aa8f812d/README)

Decision prepared for review: use a narrowly built LGPL FFmpeg/OS MF profile,
optionally NVENC, for a future shipping candidate; retain the full GPL build as
external development tooling until a replacement binary and obligations have
actually been verified. No replacement binary is bundled by this PR.
