#!/usr/bin/env bash
set -euo pipefail
PIDFILE="${PIDFILE:-/run/uuuclass-media.pid}"
READY="${READY:-/run/uuuclass-media.ready}"
NODE="${NODE:-/opt/uuuclass/node/bin/node}"
test -s "$PIDFILE" || { echo "No owned process record; cleanup not verified" >&2; exit 1; }
pid=$(cat "$PIDFILE")
[[ "$pid" =~ ^[1-9][0-9]*$ ]] || { echo "Invalid PID" >&2; exit 1; }
if kill -0 "$pid" 2>/dev/null; then
  [[ -r "/proc/$pid/cmdline" && -O "/proc/$pid" ]] || { echo "Process ownership unverified" >&2; exit 1; }
  command=$(tr '\0' ' ' < "/proc/$pid/cmdline")
  [[ "$command" == *"integration/media/server-cli.mjs"* ]] || { echo "PID belongs to another program" >&2; exit 1; }
  kill -TERM "$pid"
  for _ in $(seq 1 35); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  if kill -0 "$pid" 2>/dev/null; then echo "cleanup uncertain; owned process still alive" >&2; exit 1; fi
fi
"$NODE" -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));if(r.pid!==Number(process.argv[2])||r.confirmed!==true)process.exit(1)' "$READY.cleanup" "$pid" || { echo "Owned child cleanup unconfirmed; inspect media log" >&2; exit 1; }
rm -f "$PIDFILE" "$READY" "$READY.cleanup"
echo "STOPPED (owned controller cleanup confirmed)"
