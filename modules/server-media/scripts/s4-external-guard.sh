#!/usr/bin/env bash
# External S.4 guard: launch one owned process group under a soft/hard deadline
# and an independent MemAvailable floor. It does not join RTC itself.
# Usage: s4-external-guard.sh [--soft 50] [--hard 55] [--floor-kb 204800] -- CMD...
set -uo pipefail
SOFT=50
HARD=55
FLOOR_KB=204800
while [ $# -gt 0 ]; do
  case "$1" in
    --soft) SOFT="$2"; shift 2;;
    --hard) HARD="$2"; shift 2;;
    --floor-kb) FLOOR_KB="$2"; shift 2;;
    --) shift; break;;
    *) echo "unknown argument: $1" >&2; exit 6;;
  esac
done
[ $# -gt 0 ] || { echo "missing command" >&2; exit 6; }
[ "$FLOOR_KB" -ge 204800 ] || { echo "floor below 200 MiB refused" >&2; exit 6; }
[ "$SOFT" -lt "$HARD" ] && [ "$HARD" -lt 60 ] || { echo "invalid deadline" >&2; exit 6; }
[ -r /proc/meminfo ] || { echo "MemAvailable unavailable" >&2; exit 6; }
avail_kb() { awk '/MemAvailable:/{print $2}' /proc/meminfo; }
a=$(avail_kb)
[ -n "$a" ] && [ "$a" -ge "$FLOOR_KB" ] || { echo "precheck memory below floor" >&2; exit 4; }
command -v setsid >/dev/null || { echo "setsid unavailable" >&2; exit 6; }

setsid "$@" &
pid=$!
start=$(date +%s)
trap 'kill -TERM -"$pid" 2>/dev/null; sleep 1; kill -KILL -"$pid" 2>/dev/null; wait "$pid" 2>/dev/null; exit 7' INT TERM

while kill -0 "$pid" 2>/dev/null; do
  now=$(date +%s)
  elapsed=$((now - start))
  a=$(avail_kb)
  if [ -z "$a" ]; then
    echo "memory measurement unavailable; killing owned group" >&2
    kill -TERM -"$pid" 2>/dev/null; sleep 1; kill -KILL -"$pid" 2>/dev/null
    wait "$pid" 2>/dev/null; exit 4
  fi
  if [ "$a" -lt "$FLOOR_KB" ]; then
    echo "memory floor crossed; killing owned group" >&2
    kill -TERM -"$pid" 2>/dev/null; sleep 1; kill -KILL -"$pid" 2>/dev/null
    wait "$pid" 2>/dev/null; exit 4
  fi
  if [ "$elapsed" -ge "$HARD" ]; then
    echo "hard deadline crossed; killing owned group" >&2
    kill -TERM -"$pid" 2>/dev/null; sleep 1; kill -KILL -"$pid" 2>/dev/null
    wait "$pid" 2>/dev/null; exit 3
  fi
  if [ "$elapsed" -ge "$SOFT" ]; then
    echo "soft deadline reached; terminating owned group" >&2
    kill -TERM -"$pid" 2>/dev/null
    for _ in 1 2 3 4 5; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    kill -KILL -"$pid" 2>/dev/null
    wait "$pid" 2>/dev/null
    exit 3
  fi
  sleep 1
done
wait "$pid"
code=$?
if kill -0 -- -"$pid" 2>/dev/null; then
  echo "owned process group survived" >&2
  kill -KILL -"$pid" 2>/dev/null
  exit 5
fi
exit "$code"
