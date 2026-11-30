#!/usr/bin/env bash
# Build the JSON stdin/stdout adapter from the official AccessToken source.
set -euo pipefail
SRC="${1:?usage: build-token-tool.sh <official TokenGenerator source dir> <output>}"
OUT="${2:-/opt/uuuclass/private/bin/token-tool}"
mkdir -p "$(dirname "$OUT")"
g++ -std=c++17 -O2 -I "$SRC" modules/server-media/tools/token-tool.cpp "$SRC/Packer.cpp" -lcrypto -o "$OUT"
chmod 700 "$OUT"
echo "TOKEN_TOOL_BUILT $OUT"
