#!/usr/bin/env bash
# Build the S.1 probe on Ubuntu 24.04 x86-64.
# The SDK is an external input; no vendor files are vendored here.
#
#   SDK=/opt/volcengine-rtc/VolcEngineRTC_Linux_3.60.107.700_x86_64_Release \
#     ./scripts/build-linux-probe.sh
#
# This links against the official SDK. It does not join a room or prove media.
set -euo pipefail

SDK="${SDK:?set SDK to the extracted Linux Server release directory}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/evidence/build"
mkdir -p "$BUILD"

CXX="${CXX:-g++}"
"$CXX" -std=c++17 -O2 -Wall -Wextra \
  -I "$SDK/include" \
  "$ROOT/probes/encoded_frame_probe.cpp" \
  -L "$SDK/lib" -lVolcEngineRTC -Wl,-rpath,"$SDK/lib" \
  -o "$BUILD/encoded_frame_probe"

echo "built $BUILD/encoded_frame_probe"
echo "offline load check:"
ldd "$BUILD/encoded_frame_probe"
