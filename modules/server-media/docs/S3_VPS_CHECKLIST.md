# S.3 VPS checklist (not executed)

Do not run these steps until the owner explicitly authorizes VPS access, the
package/budget and a fresh participant-minute cap.

## Owner-provided inputs (nonsecret)

- VPS public IPv4 and SSH port.
- SSH user and owner-mediated authentication. Harness must not receive a
  password or private key in chat.
- Verified SSH host-key fingerprint.
- A DNS name or certificate SAN matching the relay host.
- RTC AppId, room, publisher user, publisher token status.
- Free-package remaining minutes and settlement assumptions.

## Local preflight

1. Build the relay on Ubuntu with `scripts/build-s3-linux.sh`; the script fails
   on any `ldd` "not found" entry and runs the relay `--check` mode when
   `CONFIG` is set. Require `libVolcEngineRTC.so`, `libbytenn.so`, OpenSSL and
   all system libraries to resolve.
2. Run `s3_wire_test` on Ubuntu; expect PASS.
3. Generate test certificates under `.local/s3-certs`; verify client CN
   `teacher-test` and relay SAN. Use `IP:` SAN for an IP address and `DNS:` SAN
   for a verified DNS identity. Test certificates are not production. Copy only
   the relay cert/key and CA public cert to the server; never copy the CA signing
   key or teacher private key.
4. Run `s3_relay --config <path>` only with a TLS listener bound to the selected
   address/port; confirm no plaintext listener.
5. Confirm the sender dry-run: 60 access units, 4 IDR/SPS/PPS.

## VPS changes (only after authorization)

- Open only the chosen TLS ingest port to the Windows sender's public address.
- No public plaintext listener; no firewall disablement.
- Install only the required runtime packages; do not install a broad desktop.
- Copy the relay binary, test certificates (or owner-issued certificates) and
  ignored config using owner-approved secure transfer.
- Do not create a systemd service or enable boot persistence for this experiment.

## One bounded run

- Start the relay under `scripts/run-s3-vps.sh` with a 60-second external hard
  cap; relay `MAX_SECONDS=55` reserves cleanup margin. Refuse to run without
  `--allow-live` and `UUUCLASS_S3_LIVE=1` exactly.
- Start the Windows receiver first, then the Windows sender.
- Capture relay counters, sender counters, receiver counts, decoded frames and
  sanitized logs.
- Stop on auth/join/queue/first-media error. No automatic retry.
- Record participant duration separately from process time and check usage after
  settlement.

## Resource checks

- `time -v` or `/usr/bin/time -v` for CPU/RSS peak.
- `nstat`/interface counters before and after for bytes.
- `ss -lntp` confirms only the intended TLS listener.
- Baseline and peak separately; no 15-instance claim from one run.
