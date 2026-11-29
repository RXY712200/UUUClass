#!/usr/bin/env bash
# S.4 offline engine/resource characterization. No room, token or media publish.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG="${CONFIG:-$ROOT/s3-live.env}"
BIN="$ROOT/evidence/build/s4_engine_probe"
OUT="$ROOT/evidence/s4/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
if [ ! -x "$BIN" ]; then echo "missing $BIN" >&2; exit 1; fi
if [ ! -f "$CONFIG" ]; then echo "missing $CONFIG" >&2; exit 1; fi

avail_kb() { awk '/MemAvailable:/{print $2}' /proc/meminfo; }
write_baseline() {
  echo "mem_available_kb=$(avail_kb)" >> "$OUT/baseline.txt"
  free -m >> "$OUT/baseline.txt"
  nproc >> "$OUT/baseline.txt"
  df -h / >> "$OUT/baseline.txt"
  ss -lntp >> "$OUT/baseline.txt" 2>/dev/null || true
}
write_baseline

run_multi() {
  local n="$1"
  local before; before=$(avail_kb)
  if [ "$before" -lt 307200 ]; then echo "skip engines=$n: MemAvailable=${before}KiB < 300MiB" | tee -a "$OUT/guard.txt"; return; fi
  echo "=== engines $n before_available_kb=$before ==="
  /usr/bin/time -v timeout 30s "$BIN" --config "$CONFIG" --engines "$n" --seconds 5 \
    > "$OUT/engines-$n.out" 2> "$OUT/engines-$n.time" || true
  local after; after=$(avail_kb)
  echo "=== engines $n after_available_kb=$after ==="
  grep -E 'initialized=|destroyed=|Maximum resident|Elapsed|Percent of CPU|Exit status' "$OUT/engines-$n.out" "$OUT/engines-$n.time" || true
  if [ "$after" -lt 204800 ]; then echo "STOP: MemAvailable=${after}KiB below 200MiB" | tee -a "$OUT/guard.txt"; exit 0; fi
}

run_processes() {
  local n="$1"
  local before; before=$(avail_kb)
  if [ "$before" -lt 307200 ]; then echo "skip processes=$n: MemAvailable=${before}KiB < 300MiB" | tee -a "$OUT/guard.txt"; return; fi
  echo "=== processes $n before_available_kb=$before ==="
  local pids=()
  for i in $(seq 1 "$n"); do
    "$BIN" --config "$CONFIG" --engines 1 --seconds 10 \
      > "$OUT/process-$n-$i.out" 2> "$OUT/process-$n-$i.err" &
    pids+=("$!")
  done
  sleep 5
  local pss_total=0 rss_total=0
  for pid in "${pids[@]}"; do
    if [ -r "/proc/$pid/smaps_rollup" ]; then
      local pss rss
      pss=$(awk '/^Pss:/{print $2}' "/proc/$pid/smaps_rollup")
      rss=$(awk '/^Rss:/{print $2}' "/proc/$pid/smaps_rollup")
      pss_total=$((pss_total + pss)); rss_total=$((rss_total + rss))
    fi
  done
  echo "processes=$n sampled_pss_kb=$pss_total sampled_rss_kb=$rss_total" | tee -a "$OUT/process-summary.txt"
  local wait_status=0
  for pid in "${pids[@]}"; do wait "$pid" || wait_status=$?; done
  local after; after=$(avail_kb)
  echo "=== processes $n after_available_kb=$after ==="
  if [ "$after" -lt 204800 ]; then echo "STOP: MemAvailable=${after}KiB below 200MiB" | tee -a "$OUT/guard.txt"; exit 0; fi
}

for n in 1 2 3 5 8 13; do run_multi "$n"; done
for n in 1 2 3 5 8; do run_processes "$n"; done

echo "output=$OUT"
