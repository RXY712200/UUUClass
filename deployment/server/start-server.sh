#!/usr/bin/env bash
# Start the already-installed server controller. Explicit authorization required.
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/uuuclass/app/current}"
CONFIG="${CONFIG:-/opt/uuuclass/private/host.uuuconfig}"
LOG="${LOG:-/var/log/uuuclass-media.log}"
PIDFILE="${PIDFILE:-/run/uuuclass-media.pid}"
test -s "$CONFIG" || { echo "host config missing: $CONFIG" >&2; exit 1; }
test -d "$APP_DIR" || { echo "app dir missing: $APP_DIR" >&2; exit 1; }
if [ -e "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then echo "already running"; exit 0; fi
cd "$APP_DIR"
nohup node integration/media/server-cli.mjs "$CONFIG" >>"$LOG" 2>&1 &
echo $! >"$PIDFILE"
echo "STARTED pid=$(cat "$PIDFILE") log=$LOG"
