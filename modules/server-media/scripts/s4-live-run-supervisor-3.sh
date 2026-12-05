#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/uuuclass-s3"
A=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub01.env)
B=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub02.env)
C=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub03.env)
[ -n "$A" ] && [ -n "$B" ] && [ -n "$C" ] || { echo "missing AppId"; exit 2; }
[ "$A" != "$B" ] && [ "$A" != "$C" ] && [ "$B" != "$C" ] || { echo "duplicate AppId"; exit 2; }
export UUUCLASS_S4_LIVE=1
export UUUCLASS_S4_ALLOWED_APP_IDS="$A,$B,$C"
rm -f /tmp/s4-live3-ready
exec ./scripts/s4-external-guard.sh --soft 50 --hard 55 --floor-kb 204800 -- \
  ./evidence/build/s4_native_supervisor --allow-live --seconds 55 \
  --ready-file /tmp/s4-live3-ready \
  --cert certs/relay.crt --key certs/relay.key --ca certs/ca.crt \
  --worker-binary "$HOME/uuuclass-s3/evidence/build/s4_worker" \
  --worker-configs "$HOME/uuuclass-s3/live-run/pub01.env,$HOME/uuuclass-s3/live-run/pub02.env,$HOME/uuuclass-s3/live-run/pub03.env" \
  --port 19450
