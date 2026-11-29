#!/usr/bin/env bash
# One finite local/standard Linux runner invocation. Loopback only, no SDK/RTC.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
for tool in g++ pkg-config openssl node python3 ffmpeg; do command -v "$tool"; done
mkdir -p .local/s5/pki evidence/s5-61
bash scripts/build-s5-offline.sh
pki=.local/s5/pki
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$pki/ca.key" -out "$pki/ca.pem" -subj /CN=S5-disposable-CA 2>/dev/null
for role in server client; do
  cn=s5.test;test "$role" != client || cn=teacher-test
  openssl req -newkey rsa:2048 -nodes -keyout "$pki/$role.key" -out "$pki/$role.csr" -subj "/CN=$cn" 2>/dev/null
  if test "$role" = server; then printf 'subjectAltName=DNS:s5.test,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > "$pki/ext"; else printf 'extendedKeyUsage=clientAuth\n' > "$pki/ext"; fi
  openssl x509 -req -in "$pki/$role.csr" -CA "$pki/ca.pem" -CAkey "$pki/ca.key" -CAcreateserial -days 1 -out "$pki/$role.pem" -extfile "$pki/ext" 2>/dev/null
 done
openssl verify -CAfile "$pki/ca.pem" "$pki/server.pem" "$pki/client.pem"
ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'testsrc2=size=1920x1080:rate=15' -t 1 -an -c:v libx264 -preset ultrafast -pix_fmt yuv420p -g 5 -keyint_min 5 -sc_threshold 0 -x264-params 'aud=1:repeat-headers=1' -f h264 .local/s5/fixture.h264
python3 -m unittest discover -s tests -p test_s5_runtime.py -v 2>&1 | tee evidence/s5-61/linux-unit.log
python3 tests/s5_offline.py 2>&1 | tee evidence/s5-61/native-run.log
