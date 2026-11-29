# S.3 ingest protocol v1

Transport: TLS 1.3 over TCP, mutual X.509 authentication. One client, one
publisher stream. No plaintext listener, no custom cryptography.

## Header

64 bytes, little endian:

| Offset | Size | Field |
|---:|---:|---|
| 0 | 4 | magic `US31` |
| 4 | 1 | type |
| 5 | 1 | flags |
| 6 | 2 | reserved, zero |
| 8 | 8 | sequence |
| 16 | 8 | timestamp_us |
| 24 | 4 | payload_size |
| 28 | 32 | SHA-256(payload) |
| 60 | 4 | reserved, zero |

Types: HELLO=1, READY=2, VIDEO=3, KEYFRAME_REQUEST=4, STOP=5.
Flags: bit 0 IDR, bit 1 SPS, bit 2 PPS.

Limits: payload ≤ 2 MiB; sequence strictly increasing; timestamp strictly
increasing; one HELLO before VIDEO; STOP terminates. SHA-256 is computed over the
payload bytes only. The relay recomputes it and rejects a mismatch.

## Handshake

1. TLS 1.3 handshake with client and server certificates; server verifies the
   client chain against the configured CA and the expected client CN.
2. Client sends HELLO with a 16-byte payload: width, height, fps, codec (1=H.264).
3. Relay creates the RTC engine, joins the configured room as the publisher and
   waits for the encoded encoder `onStart`.
4. Relay sends READY.
5. Client sends VIDEO frames (Annex-B access units) at a bounded rate.
6. Relay validates each frame, computes the SHA-256, enqueues it, and pushes the
   same access unit to the RTC SDK. It never decodes or re-encodes.
7. Relay sends KEYFRAME_REQUEST when the SDK requests an IDR or when queue
   pressure requires recovery. Client selects the next IDR access unit.
8. Either side sends STOP; relay leaves the room and closes the TLS connection.

## Failure behavior

- A malformed/truncated frame, wrong magic/type, oversize payload, hash mismatch,
  missing VCL/SPS/PPS, non-monotonic sequence/timestamp, or a queue that cannot
  fit a frame is fatal. No automatic reconnect.
- The relay's writer is bounded. Dropping queued frames sets a keyframe-required
  flag; the frame that cannot fit is rejected rather than silently lost.
- All sockets and the RTC room are closed on error and at the wall-clock deadline.

## Why not something larger

A single continuous encoded stream does not need WebRTC, gRPC, HTTP/2, a message
broker or cloud messaging. TLS 1.3 + mutual auth + a fixed 64-byte frame header is
the narrowest reusable secure transport for this experiment. The framing is
application-specific but contains no cryptographic primitive; OpenSSL provides
TLS and SHA-256.
