#!/usr/bin/env bash
set -euo pipefail
PIDFILE="${PIDFILE:-/run/uuuclass-media.pid}"
READY="${READY:-/run/uuuclass-media.ready}"
if [ -s "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  kill -TERM "$(cat "$PIDFILE")"
  for _ in $(seq 1 30); do kill -0 "$(cat "$PIDFILE")" 2>/dev/null || break; sleep 1; done
  if kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "cleanup uncertain; pid still alive" >&2
    exit 1
  fi
fi
rm -f "$PIDFILE" "$READY"
echo "STOPPED"
