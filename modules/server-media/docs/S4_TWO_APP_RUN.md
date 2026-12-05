# S.4 two-AppId live run plan (not authorized)

## Ignored configuration

```text
D:\Ddoc\deepseek-harness\default-workspace\UUUClass-sm\modules\server-media\.local\s4-app01.env
D:\Ddoc\deepseek-harness\default-workspace\UUUClass-sm\modules\server-media\.local\s4-app02.env
```

Each file uses `APP_ID`, `ROOM_ID`, `PUBLISHER_USER_ID`, `PUBLISHER_TOKEN`,
`SUBSCRIBER_USER_ID`, `SUBSCRIBER_TOKEN`, `MAX_SECONDS`,
`BUDGET_PARTICIPANT_MINUTES` (4 per AppId; aggregate cap 8). Placeholders only.
`APP_01` is the existing application; `APP_02` must be supplied by the owner.
Do not print, commit or transfer these secrets until the owner approves the
scoped run. Run `scripts/s4-two-app-preflight.ps1` with the two paths before any
live command; it validates fields/distinct AppIds/users/budget and prints the
receiver and publisher commands without joining.

## Proposed bounded lifecycle

- One ingress: SSH tunnel/mTLS loopback, no public listener or firewall change.
- One immutable H.264 access-unit source, fanned out to two independent worker
  processes, one documented `createRTCEngine` publisher per AppId.
- One Windows receiver per AppId, or two receivers if both outputs must be
  decoded. Participants: 2 publishers + 2 receivers.
- Maximum 60 seconds per process including join, readiness observation,
  publication, leave/destroy and termination grace.
- Proposed budget: **8 participant-minutes**, not transferable from S.2/S.3.
- One start only. No retry after a media failure, no second room or AppId beyond
  the owner's explicit scope, no purchase.
- Stop on auth/join/worker/queue/measurement failure; healthy worker continues
  only while the failed worker is isolated and cleanup is bounded.
- Do not rely on the hidden multi-engine API in this live path. Use isolated
  worker processes with documented engine lifecycle.

## Exact launch order after authorization

1. Put real values only in the two ignored `.local/s4-app01.env` and
   `.local/s4-app02.env` files. Do not paste tokens into chat/logs.
2. Run the local preflight with the local Windows SDK bin:
   `powershell -ExecutionPolicy Bypass -File scripts\s4-two-app-preflight.ps1 -SdkBin <VolcEngineRTC\bin\x64>`
   It runs `s2_rtc_probe --check` on both configs and must print
   `PREFLIGHT PASS`, 4 joins and ≤8 participant-minutes. No room is joined.
3. Start both Windows receiver roles under the external receiver guard, in two
   terminals; each has a 60 s process-tree deadline and a fresh output path:
   `powershell -ExecutionPolicy Bypass -File scripts\s4-receiver-guard.ps1 -Config <app01.env> -Output .local\s4-live-output\app01.h264 -ReceiverExe <s2_rtc_probe.exe> -SdkBin <sdk-bin> -AllowLive`
   and the same with `app02`.
4. Remove any stale ready file, then start the publisher supervisor **under the
   external guard** on the VPS:
   `./scripts/s4-external-guard.sh --soft 50 --hard 55 --floor-kb 204800 -- ./evidence/build/s4_native_supervisor --allow-live --seconds 55 --ready-file /tmp/s4-live-ready ...`
   The supervisor binds the loopback listener and writes `LISTENER_READY` before
   accepting; live workers start only after mTLS/HELLO.
5. Wait until `/tmp/s4-live-ready` exists; do not open a probe connection.
   Then start the sender through the existing SSH tunnel with
   `--ready-timeout-ms 30000 --seconds 55 --media-seconds 8`. It performs
   mTLS/HELLO, waits for supervisor READY, sends an 8 s media segment, then
   sends STOP.
6. One attempt only. Stop on any join/auth/READY/ACK failure, record every
   attempted join, decode both receiver files, and do not retry automatically.
   Receiver process trees are killed on timeout; supervisor guard/cleanup must
   leave no owned process.

## Admission/retirement during the run

- Memory only: MemTotal/MemAvailable, 1s sampling; 200 MiB absolute floor.
- Start only when >35% available, projected post-start above the reserve; only
  one uncommitted start; wait at least 5s after readiness.
- Below 25% block starts/reclaim confirmed-idle workers after 30s; below 15%
  emergency stop the minimum owned worker and notify the teacher.
- No CPU/network/PSI-based autoscaling. No system OOM changes.
- AppId selection: deterministic normalized remaining allowance, stable AppId
  tie-break; publisher overhead and conservative disconnect intervals charged.
- Viewer presence: if pressure requires reclaiming an occupied worker, issue one
  challenge per targeted viewer; 10s deadline, idempotent response, `yes`
  protects, explicit `no` or timeout may release only that viewer's media
  subscription, undelivered is unknown. Never remove classroom identity,
  attendance, drafts or submitted work. Retire a publisher only after all
  remaining subscriptions are confirmed released/zero.

## Evidence to collect

- Supervisor CSV: timestamp, MemTotal/MemAvailable, worker count, PSS/RSS, CPU,
  status; exits including non-zero/crash.
- Per-worker ingress/push hash and sequence counters; no duplicate encode.
- Receiver/destination encoded frames and decoded stills.
- Actual participant-time ledger and provider usage reconciliation, if available.
- Raw sanitized failing logs; no secrets.

## Preconditions

1. Owner supplies actual `APP_02` AppId and room-bound publisher/subscriber
   credentials, confirms `APP_01` validity and provider multi-application policy.
2. Owner confirms free-package balance and authorizes 8 participant-minutes.
3. SSH tunnel scope remains approved; no public port.
4. No live start until these are explicitly confirmed.
5. Both entrypoints require explicit `--allow-live` and
   `UUUCLASS_S4_LIVE=1`; missing values fail before any SDK room join. The
   supervisor also requires `UUUCLASS_S4_ALLOWED_APP_IDS` containing both
   distinct config `APP_ID` values, `--seconds` in 1–60, a fixed minimum 200 MiB
   floor and two readable worker configs with positive bounded `MAX_SECONDS` and
   `BUDGET_PARTICIPANT_MINUTES`.
