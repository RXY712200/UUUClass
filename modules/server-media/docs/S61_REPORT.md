# Section 61.1 implementation report

Roadmap: `8329711cf531ecec8e8e5ca3c06d367d0fcb0286`.
Base: `419acb01b54d9e76396b9ffda02af7bfbc23838a`.
Implementation/source revision: `7c4d6265f6bca4b4a38846622e6698a94d116d75`.
Delivery: existing draft PR5, `module/server-media`, separate Codex-owned checkout.
The later evidence/report commit does not change this executable source.

## Delivered operational path

`src/s5_controller.py` is the actual entrypoint. It accepts host demand through an
inherited authenticated private capability, samples real Linux memory continuously,
reserves durable per-AppId liability, and runs one scheduling state machine in
`src/s5_scheduler.py`. One native supervisor owns all media worker processes.
The old scripted ADD/sleep/DRAIN demonstration and unbounded file IPC are replaced;
legacy file-control flags are rejected. Existing S1–S4 research and accepted raw
evidence are retained; no scale/live research is repeated.

A bounded run-scoped SOCK_SEQPACKET channel binds exact request/operation/worker/
generation receipts, rejects replay/conflicts, reports actual READY and reaped
exit outcomes, and isolates lifecycle work from US31 TLS ingress. Queue/hash/IDR,
spawn and STOP handling reuse the existing C++ supervisor/worker. Slot retirement
reclaims capacity, and renewed generation reuses the same configured ID. Unknown
RPC outcomes remain charged and cannot silently reuse a slot. The native host
lease also interrupts a partially delivered frame; remaining workers terminate
concurrently instead of serially exceeding reserved grace. Forced cleanup is
reported as failure, not graceful STOPPED.

The memory-only policy enforces default35/25/15% thresholds,200MiB floor,40MiB
minimum projected startup cost plus headroom,5s continuous healthy/5s post-READY,
10s pressure and30s after pressure clearance. It evaluates a sample once, fails
closed on invalid/stale/gapped telemetry, recovers continuity after gaps, rolls
back uncommitted starts first and learns a conservative startup delta/margin.
Optional protected policy settings can only tighten defaults. One pending lifecycle
operation and bounded health polling prevent both restart oscillation and demand
starvation. A ledger lock rejects a duplicate local scheduler.

Protected atomic configuration supports at most15 existing AppId slots. Strict
status/type/range/reference validation prevents partial reload, stale removed
slots and coerced booleans/NaN. The trusted live reference resolver verifies
AppId/room/publisher UID before passing the protected existing configuration to
the same native spawn path. All live gates remain explicit. The pinned SDK path
is retained and syntax-checked; no real credential was opened or RTC join made.
The documented Linux room-state2 callback is required for successful live leave;
missing acknowledgment/abnormal room state cannot yield a normal worker exit.

SQLite transactions include outstanding reservations, full lease+40s cleanup per
publisher/viewer, uncertain/failed/overlap liability, immutable app/kind/period/
amount/budget identities, independent per-app caps and restart recovery. Previous
liability cannot disappear by changing a period label. Synthetic provider
observations bind exact full-operation coverage, monotonic watermark/usage and
non-double-counting reconciliation; unknown/unattributed costs remain charged.
No provider API or signing scheme is invented. Host budgets are explicit approved
conservative allocations, not asserted live provider balances.

Selection prefers eligible ready capacity, then unused normalized remaining
allowance/stable ID. Retirement orders confirmed zero/fewest affected, consumed
fraction and stable ID. Viewer/session generations, unknown occupancy, draining,
30s idle retirement and authenticated delivery-aware10s prompts are integrated.
Yes protects; no/delivered timeout requests media release; actual host confirmation
is required before ordinary zero/retirement. Partial yes/unknown is preserved.
Emergency notifies the teacher and remeasures after one minimum interruption.
No classroom identity, enrollment, attendance, draft or submission is modified.

## Reproduction

```sh
bash modules/server-media/scripts/run-s5-offline.sh
```

Required already-available Linux tools: g++, pkg-config/OpenSSL development headers,
OpenSSL, Python3 and Node. No vendor SDK, FFmpeg install or provider credentials.
The small checked fixture is synthetic Annex-B H.264 generated locally; the script
checks its SHA256 and creates disposable distinct mTLS server/client certificates.
All listening is loopback. No package/system installation, VPS, public endpoint,
paid runner, SDK redistribution, deployment, merge/tag/release or S6 composition.

The Windows host has no WSL (recorded exit1). The owner explicitly authorized
standard free public Ubuntu runner validation. The first run stopped before
compilation because the runner lacked FFmpeg; the corrected self-contained fixture
removed that dependency. Its failure log is retained. The earlier corrected pass
is at c003bb2 and is preserved separately from final-source validation.

Final Linux job: https://github.com/RXY712200/UUUClass/actions/runs/46237325998
Exact job source: `7c4d6265f6bca4b4a38846622e6698a94d116d75`.
See committed `evidence/s5-61/ci-result.json`, `linux-ci.log`, `linux-summary.json`,
`linux-controller.jsonl` and `validation-manifest.json` for exact outcomes/hashes.

## Final observed results

- Standard Ubuntu24.04 job46237325998: success at the exact implementation
  revision above. No executable source changed after this run.
- Linux policy suite:22/22 pass, no skips. Windows final suite:20 pass and the two
  Linux/POSIX-only checks skip. Prior JS S4 regression:20/20 pass, separately
  labeled as retained-component regression, not new scale/live research.
- Actual controller: zero workers before demand; two distinct native workers;
  three assignments including same-slot generation reuse;43 real memory samples;
 635 accepted H.264 AUs while lifecycle operations progressed. Controller/native/
  sender exit0, explicit wire STOP and zero remaining controller workers.
- Three exact DRAIN receipts:254,301 and151 acknowledged AUs respectively, all
  STOPPED with exit0. These are per-worker intervals, not an all-frame fanout
  equivalence claim during zero-worker/start/drain windows.
- Native replay/stale generation stays isolated and succeeds; stall, crash and
  oversized IPC produce expected supervisor exit16, never a false graceful success.
- Partial-frame lease expiry with two stopped workers finishes in15.363s and
  reports supervisor16 / worker137 failures. This is bounded cleanup, not STOPPED.
- All ten recorded owned native worker PIDs were absent under /proc after the
  focused tests. This is observed cleanup evidence, not a promise about arbitrary
  future kernel failures or all possible descendants.
- `validation-manifest.json` verifies every src/tests/scripts hash against the
  successful final Linux job. The later commit adds documentation/evidence only.

## Limits retained

- Offline real process/encoded ingress proof is not a live RTC/provider/remote
  playback result. The SDK-enabled branch has actual-header syntax proof; no new
  Linux SDK link/load or engine/room run occurred in this task. Existing finite
  live experiment gates remain; class-length live token renewal and S6 composition
  are not claimed.
- Host session issuance/authentication and release delivery are the future S6/C
  authority's responsibility. The capability contract is executable locally; no
  student prompt UI or network subscription-control implementation is added here.
- Provider observations are synthetic, and conservative full-lease accounting can
  overcharge local allowance after early disconnect. This sacrifices availability
  instead of manufacturing credit. Real billing/rounding/period allocation requires
  the trusted provider/owner adapter; no zero-cost guarantee.
- Default memory values remain provisional. System available-memory deltas are not
  isolated per-worker measured peaks; CPU/network/PSS/RSS never drive scheduling.
  This is not a new capacity, long-duration or old-hardware acceptance matrix.
- The future host must drain controller events and provision credential config
  paths without whitespace for this bounded positional IPC contract. Real secret
  issuance/rotation/SDK redistribution and main application composition remain gated.

All source/report/evidence changes are under server-media, except the one dedicated
owner-authorized standard-runner workflow. No active Harness checkout or PR7/8/9,
root handoff/roadmap/main application or other workflow was modified. Coordinator
acceptance is separate from this implementation report.
