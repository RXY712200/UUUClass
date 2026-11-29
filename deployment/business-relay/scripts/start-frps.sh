#!/usr/bin/env bash
# Minimal Linux frps lifecycle wrapper. Run as a dedicated unprivileged user.
set -euo pipefail
: "${FRPS_CONFIG:?set FRPS_CONFIG}"
: "${FRPS_BIN:=frps}"
[ -r "$FRPS_CONFIG" ] || { echo "frps config unreadable" >&2; exit 2; }
exec "$FRPS_BIN" -c "$FRPS_CONFIG"
