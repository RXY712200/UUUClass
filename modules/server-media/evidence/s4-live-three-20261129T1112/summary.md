# S.4 three-AppId live experiment — 2026-11-29T11:12+08:00

Result: **PASS for the bounded three-AppId standalone media experiment.**
One attempt, no retry. No credentials/AppIds/tokens are recorded here.

## Scope and joins

- 3 publishers + 3 receivers; all six roles joined/confirmed.
- 3 publisher workers READY live=1; 3 receivers reported room state 0 or
  produced decodable encoded output.
- Aggregate planned budget 6 participant-minutes; nominal 45 s/role (4.5
  participant-minutes), hard role cap 60 s.
- No audio, recording, public listener, firewall change, purchase or new app.

## Media

- Sender fixture: 60 AUs, 4 IDR, 1920x1080; sent **117** frames; explicit STOP.
- Supervisor: ccepted=117 worker1=117 worker2=117 worker3=117;
  drops 0, recoveries 0, protocol_failed 0, worker exits 0/0/0, stop=1.
- Receivers: each **1,568,148 bytes**, **109 decoded 1920x1080 frames**,
  **0 decoder errors**; all three H.264 files are byte-identical:
  9262AF5096DCB53540A0D831D72B93ED4ADCA62E2A12980C666D62DDC5A40AE6.
- Frame stills are byte-identical:
  24C06477D37C02ABB14010DCFAC1418C0D833BB50540D92D4C857AB2F5A218F7.
- Receiver guard elapsed 45.14/45.17/45.18 s, 	imed_out=False,
  survivors=False: receivers left before the 55 s external guard.
- app03 receiver stdout omitted its room/frame summary, but its output file is
  byte-identical to app01/app02 and decoded 109 frames; treat the stdout omission
  as a logging limitation, not a media failure.

## Resources

- Worker RSS: 48,248 / 47,832 / 48,276 KiB.
- Worker CPU ticks: 133 / 105 / 74.
- PSS: unavailable (sampled 0).
- Network eth0 delta: RX **2,151,603** bytes, TX **6,350,146** bytes.
- MemAvailable trace: **unavailable** for this run (the refactored supervisor
  did not emit the prior memory_gate lines); no fabricated value is reported.
- No supervisor/worker/listener survived; remote temporary publisher configs
  and ready files were removed.

## Limitations

- No provider usage/billing reconciliation available; no zero-cost claim.
- PSS and continuous MemAvailable were unavailable in this run.
- 109 decoded frames versus 117 pushed is not attributed to loss versus tail
  cleanup.
- This is three-AppId feasibility only. It does not prove 5/8/13/14/15
  capacity, endurance, production quota aggregation, or S.5/S.6 readiness.

## Source

- PR5 head before this run: be8e7b3dc3a2c856f742df7d38baaaf8528176f2
- Supervisor SHA256: B1448B6DC8C22B2D0011C2686EFBE7288990201C765E182D14C1618A2AE485B2
- Worker SHA256: 151E3EB4B306E8C8702D0EF074A2B87EBB6B190C97650212B57C373ECF1AEB68
