#!/usr/bin/env bash
# Build the S.2 harness on Ubuntu 24.04 x86-64 against the pinned Linux Server SDK.
# Does not join a room. Fails if any linker/loader dependency is unresolved.
#
#   SDK=/opt/volcengine-rtc/VolcEngineRTC_Linux_3.60.107.700_x86_64_Release \
#     CONFIG=$PWD/.local/s2-live.env ./scripts/build-s2-linux.sh
set -euo pipefail
SDK="${SDK:?set SDK to the extracted Linux Server release directory}"
CONFIG="${CONFIG:?set CONFIG to the ignored local s2-live.env}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/evidence/build"
mkdir -p "$BUILD"

if [ ! -f "$SDK/lib/libVolcEngineRTC.so" ]; then
  echo "missing $SDK/lib/libVolcEngineRTC.so" >&2
  exit 1
fi
if [ ! -f "$CONFIG" ]; then
  echo "missing $CONFIG" >&2
  exit 1
fi

CXX="${CXX:-g++}"
"$CXX" -std=c++17 -O2 -Wall -Wextra \
  -I "$SDK/include" \
  "$ROOT/src/s2_rtc_probe.cpp" \
  -L "$SDK/lib" -lVolcEngineRTC -Wl,-rpath,"$SDK/lib" \
  -o "$BUILD/s2_rtc_probe"

echo "built $BUILD/s2_rtc_probe"
ldd "$BUILD/s2_rtc_probe"
"$BUILD/s2_rtc_probe" --check --config "$CONFIG"
echo "offline build/load/config check passed; live execution is NOT authorized by this script."
