#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/uuuclass-s3"
A=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub01.env)
B=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub02.env)
[ -n "$A" ] && [ -n "$B" ] || { echo "missing AppId"; exit 2; }
[ "$A" != "$B" ] || { echo "duplicate AppId"; exit 2; }
export UUUCLASS_S4_LIVE=1
export UUUCLASS_S4_ALLOWED_APP_IDS="$A,$B"
rm -f /tmp/s4-live-ready
exec ./scripts/s4-external-guard.sh --soft 50 --hard 55 --floor-kb 204800 -- \
  ./evidence/build/s4_native_supervisor --allow-live --seconds 55 \
  --ready-file /tmp/s4-live-ready \
  --cert certs/relay.crt --key certs/relay.key --ca certs/ca.crt \
  --worker1 "$HOME/uuuclass-s3/evidence/build/s4_worker" \
  --worker1-config "$HOME/uuuclass-s3/live-run/pub01.env" \
  --worker2 "$HOME/uuuclass-s3/evidence/build/s4_worker" \
  --worker2-config "$HOME/uuuclass-s3/live-run/pub02.env" \
  --port 19450
