#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/uuuclass-s3"
chmod 600 live-run/*.env
rm -f /tmp/s4-preflight3-ready
A=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub01.env)
B=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub02.env)
C=$(awk -F= '/^APP_ID=/{print $2}' live-run/pub03.env)
[ -n "$A" ] && [ -n "$B" ] && [ -n "$C" ] || { echo "missing AppId"; exit 2; }
[ "$A" != "$B" ] && [ "$A" != "$C" ] && [ "$B" != "$C" ] || { echo "duplicate AppId"; exit 2; }
export UUUCLASS_S4_LIVE=1
export UUUCLASS_S4_ALLOWED_APP_IDS="$A,$B,$C"
timeout 4s ./evidence/build/s4_native_supervisor --allow-live --seconds 55 \
  --ready-file /tmp/s4-preflight3-ready \
  --cert certs/relay.crt --key certs/relay.key --ca certs/ca.crt \
  --worker-binary "$HOME/uuuclass-s3/evidence/build/s4_worker" \
  --worker-configs "$HOME/uuuclass-s3/live-run/pub01.env,$HOME/uuuclass-s3/live-run/pub02.env,$HOME/uuuclass-s3/live-run/pub03.env" \
  --port 19450 || code=$?
code=${code:-0}
if [ "$code" -ne 124 ] && [ "$code" -ne 0 ]; then echo "preflight_refused=$code"; exit "$code"; fi
[ -f /tmp/s4-preflight3-ready ] || { echo "ready_missing"; exit 3; }
echo "preflight_pass listener_ready=yes"
rm -f /tmp/s4-preflight3-ready
