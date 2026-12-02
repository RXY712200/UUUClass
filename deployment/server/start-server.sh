#!/usr/bin/env bash
# Start the installed controller and wait for an authenticated host connection.
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/uuuclass/app/current}"
CONFIG="${CONFIG:-/opt/uuuclass/private/host.uuuconfig}"
LOG="${LOG:-/var/log/uuuclass-media.log}"
PIDFILE="${PIDFILE:-/run/uuuclass-media.pid}"
READY="${READY:-/run/uuuclass-media.ready}"
START_TIMEOUT="${START_TIMEOUT:-30}"
test -s "$CONFIG" || { echo "host config missing: $CONFIG" >&2; exit 1; }
test -d "$APP_DIR" || { echo "app dir missing: $APP_DIR" >&2; exit 1; }
if [ -e "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  if [ -s "$READY" ]; then echo "already running"; exit 0; fi
  for _ in $(seq 1 "$START_TIMEOUT"); do
    kill -0 "$(cat "$PIDFILE")" 2>/dev/null || break
    [ -s "$READY" ] && { echo "STARTED pid=$(cat "$PIDFILE") ready=$READY log=$LOG"; exit 0; }
    sleep 1
  done
  echo "process is running but no authenticated ready file; inspect $LOG" >&2
  exit 1
fi
cd "$APP_DIR"
test -x /opt/uuuclass/node/bin/node || { echo "START_FAILED installed Node missing; refusing unverified usage" >&2; exit 1; }
/opt/uuuclass/node/bin/node deployment/server/sync-usage.mjs "$CONFIG" >>"$LOG" 2>&1 \
  || { echo "START_FAILED usage refresh failed; refusing unverified allowance" >&2; exit 1; }
rm -f "$READY" "$READY.cleanup"
export UUUCLASS_READY_FILE="$READY"
nohup /opt/uuuclass/node/bin/node integration/media/server-cli.mjs "$CONFIG" >>"$LOG" 2>&1 &
echo $! >"$PIDFILE"
for _ in $(seq 1 "$START_TIMEOUT"); do
  if ! kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    rm -f "$PIDFILE" "$READY"
    echo "START_FAILED process exited; see $LOG" >&2
    exit 1
  fi
  if [ -s "$READY" ]; then
    echo "STARTED pid=$(cat "$PIDFILE") ready=$READY log=$LOG"
    exit 0
  fi
  sleep 1
done
kill -TERM "$(cat "$PIDFILE")" 2>/dev/null || true
rm -f "$PIDFILE" "$READY"
echo "START_FAILED no authenticated media-host connection within ${START_TIMEOUT}s; see $LOG" >&2
exit 1
