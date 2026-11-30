#!/usr/bin/env bash
# Install one private D2 bundle. Run as root on the authorized Linux host.
# STAGE_ONLY=1 performs only protected file staging for disposable testing.
# This script never prints secret values.
set -euo pipefail
BUNDLE="${1:?usage: install-server.sh <private-bundle.tar> <app-dir> <sdk-dir>}"
APP_DIR="${2:?app dir required}"
SDK="${3:?Volcengine Linux SDK extraction required}"
DEST="${DEST:-/opt/uuuclass/private}"
STAGE_ONLY="${STAGE_ONLY:-0}"
TOKEN_TOOL="${TOKEN_TOOL:-}"
FRPS="${FRPS:-}"
FRPC="${FRPC:-}"

if [ "$STAGE_ONLY" != "1" ]; then
  test "$(id -u)" -eq 0 || { echo "root required" >&2; exit 1; }
fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
tar -xf "$BUNDLE" -C "$work"
keysrc="$work"
[ -d "$work/secrets/appkeys" ] && keysrc="$work/secrets"
for f in operator.uuuconfig host.uuuconfig.template; do
  test -s "$work/$f" || { echo "private bundle missing $f" >&2; exit 1; }
done
test -d "$keysrc/appkeys" || { echo "private bundle missing appkeys" >&2; exit 1; }
if [ "$STAGE_ONLY" = "1" ]; then
  mkdir -p "$DEST/appkeys" "$DEST/publisher-credentials" "$DEST/provider" "$DEST/runtime" "$DEST/bin"
else
  install -d -m 700 "$DEST" "$DEST/appkeys" "$DEST/publisher-credentials" "$DEST/provider" "$DEST/runtime" "$DEST/bin"
fi
cp -a "$keysrc/appkeys/." "$DEST/appkeys/"
cp -a "$keysrc/publisher-credentials/." "$DEST/publisher-credentials/"
cp -a "$keysrc/provider/." "$DEST/provider/"
for f in operator.uuuconfig host.uuuconfig.template provider.uuuconfig.template linux-reference-map.json owner.uuuconfig; do
  [ -f "$work/$f" ] && cp -a "$work/$f" "$DEST/$f"
done
count=0
for n in $(seq -w 1 15); do
  f="$DEST/appkeys/appkey-$n.txt"
  test -s "$f" || { echo "missing/nonempty AppKey for slot $n" >&2; exit 1; }
  count=$((count+1))
done
test "$count" -eq 15 || { echo "15 AppKeys required" >&2; exit 1; }
if [ "$STAGE_ONLY" != "1" ]; then
  chown -R root:root "$DEST"
  find "$DEST" -type f -exec chmod 600 {} +
  chmod 700 "$DEST" "$DEST/appkeys" "$DEST/publisher-credentials" "$DEST/provider" "$DEST/runtime" "$DEST/bin"
fi
test ! -d "$DEST/appkeys/appkeys" || { echo "appkeys nesting detected" >&2; exit 1; }

if [ "$STAGE_ONLY" != "1" ]; then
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
fi
install -m 600 "$DEST/host.uuuconfig.template" "$DEST/host.uuuconfig"
echo "PRIVATE_INSTALL_OK dest=$DEST app=$APP_DIR sdk=$SDK appkeys=15 stageOnly=$STAGE_ONLY"
echo "NEXT: complete owner inputs, run generate-controller-config.mjs, then authorize start."
