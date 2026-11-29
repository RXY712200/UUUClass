#!/usr/bin/env bash
# Build the S.4 engine-only capacity probe on Ubuntu 24.04 x86-64.
# No room is joined by this build or probe.
set -euo pipefail
SDK="${SDK:?set SDK to the extracted Linux Server release directory}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/evidence/build"
mkdir -p "$BUILD"
if [ ! -f "$SDK/lib/libVolcEngineRTC.so" ]; then
  echo "missing $SDK/lib/libVolcEngineRTC.so" >&2
  exit 1
fi
"${CXX:-g++}" -std=c++17 -O2 -pthread -I "$SDK/include" \
  "$ROOT/src/s4_engine_probe.cpp" \
  -L "$SDK/lib" -lVolcEngineRTC -Wl,-rpath,"$SDK/lib" \
  -o "$BUILD/s4_engine_probe"
ldd "$BUILD/s4_engine_probe" | grep -q "not found" && { echo "unresolved dependency" >&2; exit 1; }
echo "built $BUILD/s4_engine_probe"
echo "No room or RTC join is performed by this build."
