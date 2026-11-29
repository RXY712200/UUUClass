#!/usr/bin/env bash
# Pinned source is prepared by prepare-runtime.ps1. No system-wide installation.
set -euo pipefail
export PATH=/ucrt64/bin:/usr/bin
cd "$(dirname "$0")/.."
module_dir="$PWD"
build_dir="$module_dir/.local/runtime-build/build"
prefix_dir="$module_dir/.local/shipping-runtime/ffmpeg"
mkdir -p "$build_dir" "$prefix_dir"
cd "$build_dir"
"$module_dir/.local/runtime-build/source/configure" \
  --prefix="$prefix_dir" --target-os=mingw32 --arch=x86_64 \
  --disable-autodetect --disable-everything --disable-gpl --disable-nonfree --disable-version3 \
  --disable-x86asm --disable-debug --disable-doc --disable-network --disable-pthreads --enable-w32threads \
  --enable-shared --disable-static --disable-ffplay --disable-ffprobe --enable-ffmpeg \
  --enable-avcodec --enable-avformat --enable-avfilter --enable-avdevice --enable-swscale \
  --enable-mediafoundation --enable-d3d11va --enable-protocol=pipe,file \
  --enable-encoder=h264_mf,rawvideo,wrapped_avframe --enable-decoder=h264,bmp,rawvideo,wrapped_avframe \
  --enable-parser=h264 --enable-demuxer=h264 --enable-muxer=h264,rawvideo,null \
  --enable-indev=gdigrab,lavfi \
  --enable-filter=ddagrab,hwdownload,format,scale,pad,setsar,realtime,testsrc2,color \
  --enable-bsf=h264_mp4toannexb,h264_metadata --extra-ldflags=-static-libgcc
make -j4
make install
