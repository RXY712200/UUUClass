#!/usr/bin/env bash
# Lightweight S.4 worker supervisor. Continuous memory/process sampling only;
# no CPU/network admission decisions, no scheduler, no system OOM changes.
# WORKER_CMD_1 and WORKER_CMD_2 are shell commands for two owned workers.
set -uo pipefail
OUT="${OUT:?set OUT to an evidence directory}"
FLOOR_KB="${FLOOR_KB:-204800}"
DEADLINE_SECONDS="${DEADLINE_SECONDS:-60}"
WORKER_CMD_1="${WORKER_CMD_1:?set WORKER_CMD_1}"
WORKER_CMD_2="${WORKER_CMD_2:?set WORKER_CMD_2}"
mkdir -p "$OUT"
CSV="$OUT/samples.csv"
EXITS="$OUT/exits.txt"
: > "$CSV"
: > "$EXITS"
echo "t_ms,mem_total_kb,mem_available_kb,worker_count,pss_kb,rss_kb,cpu_percent,status" >> "$CSV"
start_ms=$(date +%s%3N)
pids=()
cleaned=0

run_worker() {
  local cmd="$1" log="$2"
  bash -c "$cmd" > "$log" 2>&1 &
  pids+=("$!")
}
run_worker "$WORKER_CMD_1" "$OUT/worker-1.log"
run_worker "$WORKER_CMD_2" "$OUT/worker-2.log"

cleanup() {
  local code="${1:-0}"
  if [ "$cleaned" -eq 1 ]; then return; fi
  cleaned=1
  trap - EXIT INT TERM
  local result=0
  for pid in "${pids[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then kill -TERM "$pid" 2>/dev/null || true; fi
  done
  sleep 1
  for pid in "${pids[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null || true; fi
    wait "$pid" 2>/dev/null
    local status=$?
    echo "pid=$pid exit=$status" >> "$EXITS"
    if [ "$status" -ne 0 ]; then result=1; fi
  done
  if [ "$result" -ne 0 ] && [ "$code" -eq 0 ]; then code=3; fi
  exit "$code"
}
trap 'cleanup 3' INT TERM

sample() {
  local now_ms=$(( $(date +%s%3N) - start_ms ))
  local total avail count=0 pss=0 rss=0 cpu=0 status="ok"
  total=$(awk '/MemTotal:/{print $2}' /proc/meminfo)
  avail=$(awk '/MemAvailable:/{print $2}' /proc/meminfo)
  for pid in "${pids[@]}"; do
    if [ -r "/proc/$pid/status" ]; then
      count=$((count + 1))
      if [ -r "/proc/$pid/smaps_rollup" ]; then
        local p r
        p=$(awk '/^Pss:/{print $2}' "/proc/$pid/smaps_rollup")
        r=$(awk '/^Rss:/{print $2}' "/proc/$pid/smaps_rollup")
        pss=$((pss + ${p:-0})); rss=$((rss + ${r:-0}))
      else
        status="missing-pss"
      fi
      local c
      c=$(ps -o %cpu= -p "$pid" 2>/dev/null | awk '{s+=$1} END{printf "%.1f", s+0}')
      cpu=$(awk -v a="$cpu" -v b="${c:-0}" 'BEGIN{printf "%.1f", a+b}')
    fi
  done
  if [ -z "$avail" ] || [ -z "$total" ]; then status="missing-meminfo"; fi
  echo "$now_ms,$total,$avail,$count,$pss,$rss,$cpu,$status" >> "$CSV"
  if [ "$status" != "ok" ]; then
    echo "fail-closed: $status" >&2
    cleanup 1
  fi
  if [ "$avail" -lt "$FLOOR_KB" ]; then
    echo "critical: MemAvailable=${avail}KiB below ${FLOOR_KB}KiB" >&2
    cleanup 2
  fi
}

while [ $(( $(date +%s%3N) - start_ms )) -lt $((DEADLINE_SECONDS * 1000)) ]; do
  sample
  alive=0
  for pid in "${pids[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then alive=$((alive + 1)); fi
  done
  if [ "$alive" -eq 0 ]; then break; fi
  sleep 1
done
cleanup 0
