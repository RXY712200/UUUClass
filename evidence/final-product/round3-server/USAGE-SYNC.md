# Read-only provider usage sync — actual result

- Official RTC OpenAPI `ListUsages 2024-03-01`, read-only, using protected AK/SK.
- Window: 2026-11-01 through 2026-11-30 (RFC3339); 15/15 AppIds queried.
- Daily usage rows observed for 3 slots in the window; the remaining 12 returned no
  daily usage. Aggregate observed usage: 18 minutes (Audio 12, VideoSDM 5,
  other video tiers 0), with the latest daily row 2026-11-29T00:00:00+08:00.
- Slot detail: slot01 11 min, slot02 5 min, slot03 2 min, slots04–15 0.
- Two initial queries timed out and succeeded on bounded retry; no AppIds or
  credentials printed.
- `GetResourcePackNum` (2020-12-01) returned 16 resource-package records; this is
  not treated as a guaranteed real-time free-minute balance.
- Operator allowance populated: all 15 approved AppIds, 1:1 audio/video
  conversion, month-end expiry, overage prohibited, 15 provisioned slots,
  capacity 8, conservative budget 6666 min/slot (total 99990 within existing
  100000 formal cap). These are software-derived conservative limits, not a
  provider-issued real-time balance.
- Usage sync helper added:
  `deployment/server/sync-usage.mjs` + `modules/server-media/src/s5_usage_sync.py`.
  It queries official usage, writes protected observations, and reconciles the
  existing conservative SQLite ledger with covered committed ops. Initial run
  applied 3 observed apps; repeat run was idempotent (`applied:0`).
- Actual ledger: `/opt/uuuclass/private/runtime/usage.sqlite`.
- Controller config still requires approved session `seconds`, explicit
  approvals/`allowLive`; host endpoint/route/TLS/frpc are prepared. No RTC.
## Monthly rollover completion

- `UsageLedger._liability` now scopes provider seconds to the current provider
  month; old month usage cannot consume the new month allowance.
- `server_agent.py` passes the current UTC month to the S5 controller; startup
  `start-server.sh` refreshes usage before accepting traffic.
- `sync-usage.mjs`/`s5_usage_sync.py` use the same month period. VPS run after
  deployment applied 3 observed apps to the current month and a repeat run was
  idempotent (`applied: 0`).
- Systemd service/timer templates prepared for ordinary 3×/day refresh (not
  enabled/started by this assignment).
- Python formal/S5/C6 regression: 44 tests, 42 pass, 2 platform skips.
- Formal controllerConfig remains intentionally ungenerated until approved
  session seconds and all approvals/allowLive are supplied.
