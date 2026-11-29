# S.4 replacement authorized live run — 2026-11-29T10:54+08:00

Result: **native two-AppId media path delivered frames to both receivers**.
No retry was performed.

## Scope and joins

- Owner replacement authorization; UUUCLASS01/02 credentials only.
- Publisher roles attempted/confirmed: 2. Both workers reported READY live=1.
- Receiver roles attempted/confirmed: 2. Both captured encoded H.264.
- Total attempted joins: 4.
- No audio, public listener, firewall change, new app or purchase.

## Media path

- Sender fixture: 60 access units, 4 IDR, 1920x1080.
- Sender sent **114** frames through mTLS/HELLO; explicit STOP.
- Supervisor: ccepted=114 worker1=114 worker2=114;
  dropped=0, exit1=0 exit2=0, stop=1, protocol_failed=0.
- Receiver app01: 1,515,520 bytes; FFmpeg decoded **105** frames at 1920x1080.
- Receiver app02: 1,503,232 bytes; FFmpeg decoded **104** frames at 1920x1080.
- Both frame-000 stills show readable UUUCLASS S2 FRAME 0 and are byte-identical
  (SHA256 24C06477D37C02ABB14010DCFAC1418C0D833BB50540D92D4C857AB2F5A218F7).
- H.264 SHA256:
  - app01: E4BD07BFD116B17B6DF675BA1666BF6ECC6D34A74F8B4D1306091FDE4611823D
  - app02: 376B1FD2FE12C7628150655547835A6F6E59DDBA103F2DFCB7CED610FBD593F0
- FFmpeg reported trailing H.264 decode errors attributable to receiver guard
  termination; the readable frames and stills are present.

## Timing and resources

- Receiver guard elapsed: 55.14 s (app01) / 55.13 s (app02).
- Both receiver guards reported 	imed_out=True, survivors=False; the receiver
  harness internal MAX_SECONDS=60 was not reached before the 55 s external guard.
- Supervisor MemTotal 916,060 KiB; MemAvailable before worker-1 555,504 KiB,
  after worker-2 502,896 KiB; runtime minimum observed **499,176 KiB**
  (54.5%), above the 200 MiB floor.
- Supervisor memory samples: 119.
- No supervisor/worker/listener survived; remote temp publisher configs and
  ready files removed.

## Limitations

- Receiver roles were force-terminated at the 55 s external guard rather than
  leaving gracefully inside the 60 s limit; outputs have a truncated tail.
- No provider usage/billing was available during this run; no zero-cost claim.
- No PSS/RSS/CPU per worker was sampled in this run; VPS MemAvailable is the
  resource trace.
- This is a two-AppId compatibility/media test, not 13/14/15 capacity proof or
  production quota-aggregation authorization.

## Source

- PR5 head before run: 2e67019e57d571a5a1e5c9b1db8bd49cf595b415
- Runtime supervisor/worker were built from that source plus the publisher-only
  config correction committed after the failed attempt.
