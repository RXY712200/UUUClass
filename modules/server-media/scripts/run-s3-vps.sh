#!/usr/bin/env bash
# Bounded S.3 relay wrapper for the authorized Ubuntu host.
# Run this only after owner authorization. It does not start a persistent service.
set -euo pipefail
CONFIG="${1:?usage: run-s3-vps.sh <relay.env>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$ROOT/evidence/build/s3_relay"
if [ ! -x "$BIN" ]; then
  echo "missing $BIN; run scripts/build-s3-linux.sh first" >&2
  exit 1
fi
if [ ! -f "$CONFIG" ]; then
  echo "missing config: $CONFIG" >&2
  exit 1
fi

# Hard external cap; the relay also enforces its own MAX_SECONDS deadline.
exec timeout --signal=TERM --kill-after=10s 75s "$BIN" --config "$CONFIG"
