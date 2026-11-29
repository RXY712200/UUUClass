#!/usr/bin/env bash
# SDK-free build of the SAME worker frame/hash/ACK/lifecycle implementation.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .local/s5/build
cxx="${CXX:-g++}"
"$cxx" -std=c++17 -O2 -pthread -DUUUCLASS_NO_SDK -Isrc src/s4_worker.cpp src/s3_wire.cpp $(pkg-config --cflags --libs openssl) -o .local/s5/build/worker
"$cxx" -std=c++17 -O2 -pthread -Isrc src/s4_native_supervisor.cpp src/s3_wire.cpp $(pkg-config --cflags --libs openssl) -o .local/s5/build/supervisor
.local/s5/build/worker --live --allow-live --id prohibited && exit 1 || test "$?" -eq 3
sha256sum .local/s5/build/worker .local/s5/build/supervisor
