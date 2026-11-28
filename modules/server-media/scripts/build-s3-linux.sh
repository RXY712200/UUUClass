#!/usr/bin/env bash
# Build the S.3 relay and wire tests on Ubuntu 24.04 x86-64.
# Requires the pinned Volcengine Linux Server SDK and OpenSSL development files.
# Does not join a room.
#
#   SDK=/opt/volcengine-rtc/VolcEngineRTC_Linux_3.60.107.700_x86_64_Release \
#     CONFIG=/opt/uuuclass/s3-relay.env ./scripts/build-s3-linux.sh
#
# CONFIG is optional; when set, the relay runs its --check mode (config and TLS
# file presence only, no socket or RTC initialization).
set -euo pipefail
SDK="${SDK:?set SDK to the extracted Linux Server release directory}"
CONFIG="${CONFIG:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/evidence/build"
mkdir -p "$BUILD"

if [ ! -f "$SDK/lib/libVolcEngineRTC.so" ]; then
  echo "missing $SDK/lib/libVolcEngineRTC.so" >&2
  exit 1
fi
if ! pkg-config --exists openssl; then
  echo "OpenSSL development package is missing (pkg-config openssl)" >&2
  exit 1
fi

CXX="${CXX:-g++}"
OPENSSL_CFLAGS="$(pkg-config --cflags openssl)"
OPENSSL_LIBS="$(pkg-config --libs openssl)"

"$CXX" -std=c++17 -O2 -Wall -Wextra -pthread \
  -I "$SDK/include" -I "$ROOT/src" $OPENSSL_CFLAGS \
  "$ROOT/src/s3_relay.cpp" "$ROOT/src/s3_wire.cpp" "$ROOT/src/s3_queue.cpp" \
  -L "$SDK/lib" -lVolcEngineRTC -Wl,-rpath,"$SDK/lib" \
  $OPENSSL_LIBS -o "$BUILD/s3_relay"

"$CXX" -std=c++17 -O2 -Wall -Wextra \
  -I "$ROOT/src" "$ROOT/tests/s3_wire_test.cpp" \
  "$ROOT/src/s3_wire.cpp" "$ROOT/src/s3_queue.cpp" \
  -o "$BUILD/s3_wire_test"
"$BUILD/s3_wire_test"

"$CXX" -std=c++17 -O2 -Wall -Wextra \
  -I "$ROOT/src" "$ROOT/tests/s3_fixture_test.cpp" \
  "$ROOT/src/s3_wire.cpp" \
  -o "$BUILD/s3_fixture_test"
if [ -n "${FIXTURE:-}" ]; then
  "$BUILD/s3_fixture_test" "$FIXTURE"
fi

echo "ELF dependencies:"
LDD_OUTPUT="$(ldd "$BUILD/s3_relay")"
echo "$LDD_OUTPUT"
if echo "$LDD_OUTPUT" | grep -q "not found"; then
  echo "unresolved ELF dependency; refusing to continue" >&2
  exit 1
fi

if [ -n "$CONFIG" ]; then
  "$BUILD/s3_relay" --check --config "$CONFIG"
fi

echo "built $BUILD/s3_relay"
echo "No live RTC join or VPS access was performed by this script."
