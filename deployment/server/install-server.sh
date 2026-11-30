#!/usr/bin/env bash
# Install one private D2 bundle. Run as root on the authorized Linux host.
# This script never prints secret values.
set -euo pipefail
BUNDLE="${1:?usage: install-server.sh <private-bundle.tar> <app-dir> <sdk-dir>}"
APP_DIR="${2:?app dir required}"
SDK="${3:?Volcengine Linux SDK extraction required}"
DEST=/opt/uuuclass/private
TOKEN_TOOL="${TOKEN_TOOL:-}"
FRPS="${FRPS:-}"
FRPC="${FRPC:-}"

test "$(id -u)" -eq 0 || { echo "root required" >&2; exit 1; }
install -d -m 700 "$DEST" "$DEST/appkeys" "$DEST/publisher-credentials" "$DEST/provider" "$DEST/runtime" "$DEST/bin"
tar -xf "$BUNDLE" -C "$DEST"
# Accept both flat and older secrets/* bundle layouts.
if [ -d "$DEST/secrets/appkeys" ]; then
  mv "$DEST/secrets/appkeys" "$DEST/appkeys"
  mv "$DEST/secrets/publisher-credentials" "$DEST/publisher-credentials"
  mv "$DEST/secrets/provider" "$DEST/provider"
  [ -f "$DEST/secrets/linux-reference-map.json" ] && mv "$DEST/secrets/linux-reference-map.json" "$DEST/linux-reference-map.json"
  rmdir "$DEST/secrets" 2>/dev/null || true
fi
test -s "$DEST/operator.uuuconfig" || { echo "operator config missing" >&2; exit 1; }
count=0
for n in $(seq -w 1 15); do
  f="$DEST/appkeys/appkey-$n.txt"
  test -s "$f" || { echo "missing/nonempty AppKey for slot $n" >&2; exit 1; }
  chmod 600 "$f"
  count=$((count+1))
done
test "$count" -eq 15 || { echo "15 AppKeys required" >&2; exit 1; }
chown -R root:root "$DEST"
find "$DEST" -type f -exec chmod 600 {} +
chmod 700 "$DEST" "$DEST/appkeys" "$DEST/publisher-credentials" "$DEST/provider" "$DEST/runtime" "$DEST/bin"

# Native SDK/worker build; no room is joined.
test -f "$SDK/lib/libVolcEngineRTC.so" || { echo "SDK lib missing" >&2; exit 1; }
( cd "$APP_DIR/modules/server-media" && SDK="$SDK" bash scripts/build-s4-native.sh )
install -d -m 700 /opt/uuuclass/app
ln -sfn "$APP_DIR" /opt/uuuclass/app/current

if [ -n "$TOKEN_TOOL" ]; then
  test -x "$TOKEN_TOOL" || { echo "token tool not executable" >&2; exit 1; }
  install -m 700 "$TOKEN_TOOL" "$DEST/bin/token-tool"
fi
for b in "$FRPS" "$FRPC"; do
  if [ -n "$b" ]; then test -x "$b" || { echo "frp binary not executable" >&2; exit 1; }; install -m 700 "$b" "$DEST/bin/"; fi
done

test -s "$DEST/host.uuuconfig.template" || { echo "host template missing" >&2; exit 1; }
install -m 600 "$DEST/host.uuuconfig.template" "$DEST/host.uuuconfig"
echo "PRIVATE_INSTALL_OK dest=$DEST app=$APP_DIR sdk=$SDK appkeys=15"
echo "NEXT: fill missing host/provider/operator fields listed in ROUND3-D2-OWNER-INPUTS.md; start only after authorization."
