#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
umask 077
for command in g++ pkg-config openssl node python3; do command -v "$command"; done
bash modules/server-media/scripts/build-s5-offline.sh
mkdir -p integration/media/.local/s6/pki evidence/s6
pki=integration/media/.local/s6/pki
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$pki/ca.key" -out "$pki/ca.pem" -subj /CN=S6-disposable-CA 2>/dev/null
for role in server client; do
 cn=s5.test;test "$role" != client || cn=teacher-test
 openssl req -newkey rsa:2048 -nodes -keyout "$pki/$role.key" -out "$pki/$role.csr" -subj "/CN=$cn" 2>/dev/null
 if test "$role" = server; then printf 'subjectAltName=DNS:s5.test,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > "$pki/ext"; else printf 'extendedKeyUsage=clientAuth\n' > "$pki/ext"; fi
 openssl x509 -req -in "$pki/$role.csr" -CA "$pki/ca.pem" -CAkey "$pki/ca.key" -CAcreateserial -days 1 -out "$pki/$role.pem" -extfile "$pki/ext" 2>/dev/null
 done
node --test integration/media/tests/session.test.mjs
python3 integration/media/tests/s6_policy.py
node integration/media/tests/linux-no-room.mjs
