# FFmpeg corresponding-source offer (Windows payload)

This is the written offer/information that must accompany any installer built
with the `local-media` payload. It describes the exact source that the bundled
LGPL binaries were built from and where that source is shipped.

## Binaries

- `ffmpeg/bin/ffmpeg.exe`, `avcodec-63.dll`, `avdevice-63.dll`, `avfilter-12.dll`,
  `avformat-63.dll`, `avutil-61.dll`, `swresample-7.dll`, `swscale-10.dll`,
  `libwinpthread-1.dll`
- Build profile: FFmpeg **9.0.2**, source commit
  `946fcce07b6dcd0331c8cc609192aeff5e1924f8`
- Configure result: LGPL-2.1-or-later (`ffmpeg -L`), `--disable-gpl`,
  `--disable-nonfree`, `--disable-version3`, `--disable-network`; encoders
  `h264_mf`, `h264_mf_software`; no libx264/libx265, no NVENC in this build.
- Integrity: `resources/media-runtime/runtime-manifest.json` records the size and
  SHA-256 of every payload file.

## Corresponding source and build information shipped in the payload

| Payload path | Content | SHA-256 |
|---|---|---|
| `source/ffmpeg-946fcce07b6dcd0331c8cc609192aeff5e1924f8.tar.gz` | unmodified corresponding FFmpeg source archive (17,333,895 B) | `0aa2b1de2a5698b20a23e93d539a9a8e82ca0117496c5bdf05d198805f42bb3b` |
| `source/ffmpeg-config.log` | full configure/compile/install log of the shipped build | `0abe5008f0d2b7a8978373f510a6f3d92da841e67527385909397f5042c4f108` |
| `source/build-runtime.sh`, `source/build.ps1`, `source/prepare-runtime.ps1` | reproducible build recipe | recorded in `runtime-manifest.json` |

## Licence texts shipped in the payload

`notices/FFmpeg-LGPL-2.1.txt`, `notices/FFmpeg-LICENSE.md`,
`notices/GCC-GPL-3.txt`, `notices/GCC-RUNTIME-EXCEPTION.txt`,
`notices/libwinpthread-COPYING.txt`.

`libwinpthread-1.dll` is `mingw-w64-ucrt-x86_64-libwinpthread
14.0.0.r426.g4564ee4b5-1` (MIT/BSD); its COPYING text is included. GCC runtime
texts are retained for the statically linked MinGW runtime of the owned
presenter/capturer.

## Obligations the final installer must keep

1. Ship every file in `packaging/windows/runtime-layout.json`
   `profiles["local-media"].required` unchanged; the preflight refuses a payload
   whose manifest hash, size, profile or notice/source closure is incomplete.
2. Do not substitute a different FFmpeg build (including the GPL development
   binary) without updating this offer, the manifest and the notices together.
3. Keep the source offer reachable for the life of the distributed version, and
   make `resources/media-runtime/notices` and `.../source` present in the
   installed tree.
4. Codec patent questions and the project-wide licence/EULA are separate owner
   decisions; LGPL compliance does not settle them.

## Owned presenter/capturer

`native/surface.exe` is built from `source/native.cpp` with `source/build.ps1`
(MinGW, static runtime, Windows system libraries only). It is project-owned; the
source file is shipped in the payload for completeness.
