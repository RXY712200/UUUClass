#!/usr/bin/env bash
set -euo pipefail
PIDFILE="${PIDFILE:-/run/uuuclass-media.pid}"
if [ -s "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  kill -TERM "$(cat "$PIDFILE")"
  for _ in $(seq 1 30); do kill -0 "$(cat "$PIDFILE")" 2>/dev/null || break; sleep 1; done
  kill -0 "$(cat "$PIDFILE")" 2>/dev/null && { echo "cleanup uncertain; pid still alive" >&2; exit 1; }
fi
rm -f "$PIDFILE"
echo "STOPPED"
