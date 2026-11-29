#!/usr/bin/env bash
set -euo pipefail
ROOT="$HOME/uuuclass-s3"
OUT="$ROOT/evidence/s4/supervisor-test"
rm -rf "$OUT"
export OUT
export FLOOR_KB=204800
export DEADLINE_SECONDS=15
export WORKER_CMD_1="$ROOT/evidence/build/s4_engine_probe --config $ROOT/s3-live.env --engines 1 --seconds 8"
export WORKER_CMD_2="$ROOT/evidence/build/s4_engine_probe --config $ROOT/s3-live.env --engines 1 --seconds 8"
exec "$ROOT/scripts/s4_supervisor.sh"
