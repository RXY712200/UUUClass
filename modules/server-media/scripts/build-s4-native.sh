#!/usr/bin/env bash
# Build the native S.4 supervisor + two-worker binaries on Ubuntu 24.04.
# No room is joined by the offline validation path.
set -euo pipefail
SDK="${SDK:?set SDK to the extracted Linux Server release directory}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/evidence/build"
mkdir -p "$BUILD"
if [ ! -f "$SDK/lib/libVolcEngineRTC.so" ]; then echo "missing SDK" >&2; exit 1; fi
CXX="${CXX:-g++}"
OPENSSL_CFLAGS="$(pkg-config --cflags openssl)"
OPENSSL_LIBS="$(pkg-config --libs openssl)"

"$CXX" -std=c++17 -O2 -pthread -I "$SDK/include" -I "$ROOT/src" $OPENSSL_CFLAGS \
  "$ROOT/src/s4_worker.cpp" "$ROOT/src/s3_wire.cpp" \
  -L "$SDK/lib" -lVolcEngineRTC -Wl,-rpath,"$SDK/lib" $OPENSSL_LIBS \
  -o "$BUILD/s4_worker"

"$CXX" -std=c++17 -O2 -pthread -I "$ROOT/src" $OPENSSL_CFLAGS \
  "$ROOT/src/s4_native_supervisor.cpp" "$ROOT/src/s3_wire.cpp" \
  $OPENSSL_LIBS -o "$BUILD/s4_native_supervisor"

ldd "$BUILD/s4_native_supervisor" | grep -q "not found" && { echo "supervisor unresolved dependency" >&2; exit 1; }
ldd "$BUILD/s4_worker" | grep -q "not found" && { echo "worker unresolved dependency" >&2; exit 1; }
echo "built $BUILD/s4_native_supervisor and $BUILD/s4_worker"
echo "offline workers use --offline; live workers require the gated RTC config."
