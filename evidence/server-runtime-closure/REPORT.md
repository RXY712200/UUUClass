# Formal server runtime — closure evidence

Baseline: PR29 `c3662a03d74e619b824f0c8e435b59fbc58a6311`
Branch: `integration/formal-server-runtime` (D2 own paths only)
PR26 remains frozen and untouched.

## Implemented source

| Path | Purpose |
|---|---|
| `integration/media/formal-config.mjs` | Strict 15-slot operator-pool contract, missing-field report, secret references, conversion to the existing S5 15-app config |
| `integration/media/provider-volcengine.mjs` | Verified-provider adapter: official token tool (stdin, no AppKey in argv/logs), signed BanRoomUser `2020-12-01`, GetRoomUsersProperty, ListUsages `2024-03-01`, V4 request signing; injectable transport for offline tests |
| `integration/media/formal-runtime.mjs` | Formal runtime: validates the pool, wires provider + S5 allowance + LiveGrantAuthority, forwards start/demand/renew/retire/status on the existing host path, issues/claims/retires receiver grants with unique per-session ephemeral userId |
| `integration/media/formal-contract.mjs` | Versioned host envelope `uuuclass.media-host/2`, bounded request validation, formal agent adapter |
| `integration/media/server_agent.py`, `linux-agent.mjs`, `server-cli.mjs` | Formal mode gate (`allowLive` + credential map), pass-through to the existing S5 controller, formal runtime construction |
| `modules/server-media/src/s5_controller.py`, `s4_native_supervisor.cpp` | Formal 15-slot requirement, configurable bounded session/allowance caps (`UUUCLASS_FORMAL_MAX_SECONDS`, `UUUCLASS_FORMAL_TOTAL_BUDGET`), experimental 60 s/8 min caps preserved for non-formal mode |
| `config/server-operator.template.json` | Complete 15-slot protected operator template with provider refs and per-slot credential/issuer refs |

## Protected owner inventory (read-only, labels/counts only)

- `C:\Users\rxy71\.uuuclass\operator.uuuconfig`: 15 slots; only slots 01–03 contain `appId`; every other slot empty. Room, publisher/subscriber refs, token issuer refs, publisher credential refs, status, capacity and budget are empty. `allowance.approvedAppIds` empty; conversion/expiry empty; server endpoint/port/route/trust/issuer endpoint empty.
- `C:\Users\rxy71\.uuuclass\owner.uuuconfig`: schema `uuuclass.server-profile/1`, one selected profile, `appIdPool` length 3, endpoint/route/trust empty.
- No values were copied, changed or deleted.

## Verification

Command: `node --test integration/media/tests/formal-config.test.mjs integration/media/tests/provider.test.mjs integration/media/tests/formal-runtime.test.mjs`

Result: **13/13 pass** (raw log: `evidence/server-runtime-closure/focused.log`, 111 ms), including: 15-slot validation and missing labels; owner file read-only counts; S5 config conversion; official token-tool invocation; BanRoomUser/ListUsages request shape and signing; unique per-session receiver identity; confirmed retirement + settlement; versioned host contract refusal.

No live provider/VPS/RTC call, no token minting, no real keys, no native build or installer run.

## §158.2 corrections

1. Contract now includes `stop`, `finishStop`, `command`; responses preserve the existing agent envelope (`TeacherServerLink.start` still reads `result.ingress`); unversioned legacy frames are accepted as v2.
2. Grant issuance no longer accepts client `isCurrent`/approval booleans/functions. Scope, lease, worker and approval come from the server's authenticated start state; the serialized wire test proves functions cannot cross JSON.
3. Per-slot `tokenIssuerRef` is resolved for each AppId; the global key is only a legacy fallback. Receiver ID is a SHA-256-derived ephemeral identity, not a sanitized concatenation.
4. Grant cap is configurable (formal normal duration) while the experimental default remains 60 s; renewal is retire-with-local-stop-proof then a fresh grant/token, not a silent lease extension.
5. Retirement requires BanRoomUser acceptance **and** status evidence of absence **and** local stop; otherwise the result stays uncertain. Usage is marked delayed/reconciled=false and does not release liability.
6. `toS5Config` and `materializeControllerConfig` are consumed by `createFormalRuntime`/`server-cli`: protected S5 apps, credential map and host config are written owner-only and passed to the existing Python controller; explicit approvals are required, no hardcoded readiness.
7. Native C++ formal-cap source remains uncompiled here; the JS runtime is verified with an injected agent/controller double and serialized frames. Linux/native/SDK execution remains external.

## Interface for D1 (read-only)

Contract version: `uuuclass.media-host/2`.

Request: `{v:"uuuclass.media-host/2", request:"<bounded id>", op, body}` with ops `start`, `demand`, `renew`, `retire`, `status`, `grantIssue`, `grantClaim`, `grantRetire`, `usage`.
Response: `{v, ok, result?}` or `{v, ok:false, reason}` (≤300 chars, no secrets).
Grant delivery: existing `LiveGrantAuthority` shape (`id`, `binding`, `role`, `workerId`, `expiresAtMs`, `stopAtMs`, `rtc{appId,roomId,userId,streamId,token,maxSeconds}`); claim is one-shot; retirement uses the documented provider action with uncertain-result retention.
Receiver identity: unique ephemeral `userId` derived from participant/session/generation; no shared subscriber UID.
Readiness: fail closed until the complete 15-slot protected pool, verified provider adapter, allowance adapter and approved flags exist.

## Remaining gates

1. Owner inputs: all 15 slots (room, refs, status, capacity, budget), approved AppIds list, provider access/secret refs, token tool path, allowance conversion/expiry policy, VPS/TLS/ingress.
2. Native runtime: build/pin the Linux supervisor with the formal cap changes, verify on the authorized Ubuntu host; no local Linux/native execution here.
3. Real provider validation: AppKey/token tool and V2/V4 API behavior against the owner account; current tests use synthetic refs/mock transport/real child token tool.
4. Rights: vendor SDK redistribution unresolved; external runtime only until cleared.
5. Full 3–5 computer acceptance after D1 completes the product and the exact candidate is frozen.

## §160.1 corrections

- Full native/S5 policy propagation: Scheduler accepts a formal 15-provisioned pool with normal leases/budgets while the experimental 60 s/8 min caps remain; the controller passes formal flags/limits and env; the native supervisor and S5 ADD path carry the formal policy; the worker accepts formal caps only when UUUCLASS_FORMAL=1 with bounded policy env. ConfigStore now permits an empty legacy subscriberUid placeholder; real receiver identity stays per-session.
- LinuxMediaAgent marks workers assigned only on scheduler workerReady, not on ADD; formal LISTENER_READY reports noRoom=false; loss events clear scope/workers; stop keeps the active scope until finishStop succeeds; top-level retire maps to command release; FormalMediaAgent preserves {ok:false} envelopes.
- Publisher credentials are freshly issued per provisioned slot at start into owner-only files and the credential map is rewritten, so workers receive a bounded per-broadcast token rather than an eternal one.
- grantRenew accepts issued or claimed grants, retires with a local-stop proof, and issues a fresh grant/token with a new issuance identity (break-before-make); no banned-UID rejoin or silent extension.
- Provider contract corrected: BanRoomUser 2020-12-01 accepts Result.message=success; absence uses GET GetRoomUsersProperty Version=2023-11-01 with repeated UserIds query; malformed/unknown status is uncertainty, never confirmed absence; ListUsages remains delayed/reconciled=false.
- Tests: JS 13/13 and Python 41/41 (2 platform skips) with raw logs focused.log/python.log. The JS suite exercises serialized frames, server-derived scope/worker, unique identities, claimed renewal, stop/command and refusal envelopes; the Python suite exercises the real Scheduler/ConfigStore policy. Native compilation/Linux execution remains unavailable here and is explicitly NOT claimed.

## §162.1 corrections

- Native aggregate cap fixed: the supervisor uses the formal total budget when `formal_mode`, not unconditional 8; per-app/total policy is enforced in Scheduler (`UUUCLASS_FORMAL_MAX_BUDGET_PER_APP`, `UUUCLASS_FORMAL_TOTAL_BUDGET`) and the worker uses the same bounded env. Experimental 60 s/8 min remains unchanged.
- Formal grant coverage is bounded by `UUUCLASS_FORMAL_GRANT_COVERAGE_MS` (default 3,600,000 ms); non-formal stays 100,000 ms.
- Renewal now issues a fresh receiver identity (issuance counter folded into the hash); the mock provider tracks bans and refuses the old UID, and the test asserts different UIDs.
- Scope state is explicit: active/stopping/lost/finalized; stop no longer clears scope, finishStop finalizes after success, loss (including teacherLeaseExpired/serverEnded) fences grants; workers are added only on `workerReady`.
- Publisher credentials are bootstrapped owner-only before demand and refreshed after successful start; a failed start aborts the scope. Provider JSON body is read before clearing the deadline timer.
- Raw JS 13/13 and Python 41/41 (2 skips) logs updated. Native C++ remains uncompiled; no Linux SDK/supervisor execution on this Windows host, so the representative cross-language native fixture remains the exact external prerequisite.

## §162.1 verification

- JS focused: 13/13 (`focused.log`). Python: 41 tests, 39 passed, 2 platform skips (`python.log`).
- Native worker syntax check with the locally available MSYS2 g++ 16.2.0 and -DUUUCLASS_NO_SDK: exit 0 (`native-worker-syntax.log`). The supervisor cannot be compiled on Windows because it requires Linux headers (arpa/inet.h, sys/prctl.h, sys/socket.h); no Linux/WSL native environment is available here.
- No representative serialized host-to-real Python scheduler/controller fixture was executed; the Python scheduler/config tests and JS serialized host tests are separate. The exact remaining prerequisite is an authorized Linux (or WSL) environment with the existing SDK-free native fixture to compile/run supervisor + worker and drive the serialized host through start/demand/ready/claim/renew/stop/finishStop/loss.

## §163.1 corrections

- server-cli now awaits the async formal runtime factory before constructing FormalMediaAgent (actual startup blocker).
- Runtime adds workers only on workerReady events; the test emits the actual event instead of seeding the Set. Claim is fenced by the active scope; stop/finishStop may finalize after lease expiry/process end while other operations cannot.
- Publisher credentials are generated before the native controller starts, so the controller's credential map is loaded with fresh bounded per-broadcast tokens instead of racing the 6 s readiness lease; failed start aborts.
- Added .github/workflows/formal-server-runtime.yml: ordinary push-triggered ubuntu-24.04 job that builds the SDK-free supervisor/worker, runs the existing real no-room host/controller/native chain, the serialized formal JS tests and the real Python scheduler/config tests. No manual dispatch, paid runner, credentials or provider call.
- Native worker syntax passed locally; supervisor remains Linux-only. The workflow result is the actual native integration evidence.

## §165.1 corrections

- Renewal ledger: Scheduler now allocates a fresh bounded viewer reservation/charge on `renewal:true`; LiveGrantAuthority forwards the renewal flag; the new grant binds the new charge. The actual SQLite test verifies old charge/grant retired and new charge/grant reserved (no second grant on one charge).
- Receiver grants target the publisher stream identity issued per slot (asserted in the formal runtime test); publisher credentials are issued in parallel before the controller starts, with owner-only placeholders and a publisher stream id in the env.
- Start remains bounded: 15 token operations run concurrently before the native controller's readiness lease; failure aborts the scope; scope state fences claim/renew/stop/loss.
- Owner provisioning handoff added: modules/server-media/docs/OWNER_PROVISIONING.md with exact 15-slot fields, console-vs-generated values, protected refs, VPS/SDK prerequisites, allowance/rights and bounded pretrial sequence.
- CI workflow includes the real SQLite renewal test alongside the existing native no-room build/chain and serialized formal/Python policy tests.

## §167 S.5 closure

- Renewal now uses the JS request fromMs as the new charge start (fixing the cross-process timestamp rejection); old charge must be retired; new charge is bound only on success, failure marks it uncertain and blocks the slot; grant_charge makes retries idempotent without a second reservation.
- Actual JS grant -> LinuxMediaAgent private command -> real Python Scheduler/SQLite claimed-renewal fixture passed (new charge, old retired/new reserved, distinct UID), replacing the prior mock-only renewal assertion.
- mediaAssignment now includes scheduler-owned appId; FormalPoolRuntime derives viewer appId/worker/generation from that assignment and status returns sanitized readiness/assignments for D1.
- Publisher stream identity is used for viewer grants (asserted); native worker still does not consume PUBLISHER_STREAM_ID, so the pinned SDK publisher stream contract remains an explicit SDK/live proof, not claimed.
- Focused JS 17/17 (formal 13 + real cross-language 4), Python 42 (40 pass/2 skips). Ordinary push CI rerun after commit.

## §168 S.5 closure

- Real readiness replaces the hardcoded `approved:true`: 15 configured/provisioned slots, 15 approved AppIds, explicit approvals and verified provider are checked; status exposes scopeState/readiness/missing conditions without secrets.
- Assignment cache is cleared on stop/new scope/loss/mediaStopRequired; viewer issue/claim/renew require exact assignment generation and worker; stale claims are refused. Scheduler replay of an existing grant only succeeds when the charge is the viewer's current reservation; stale/conflicting retries do not repoint or charge.
- Start now enters a pending/preparing state before credential issuance, rejects duplicate starts, aborts on loss/refusal, and only marks active after successful native start; credentials are still parallel and pre-controller. Grant lifetime is bounded by the active host lease and scheduler assignment, not an independent rolling horizon.
- No viewer-stream fallback: a missing publisher stream identity refuses viewer issuance.
- Full focused JS 17/17 and Python 42 (40 pass/2 skip), including the actual JS→Python Scheduler/SQLite claimed renewal fixture. Native SDK publisher stream consumption remains external proof.

## §170 corrections

- Removed the duplicate legacy readiness key from wire status; the single response carries ready/configured/provisioned/approved count, grantCapMs, missing and scopeState. Serialized status test asserts the actual returned object.
- start() uses a per-request pending identity, 7 s preparation bound, identity checks after each await, aborts on loss/refusal, stops a late native ACK, and clears preparing/pending on any throw; a failed start is retried successfully in test.
- stop during preparing cancels pending start; finish/loss clears assignments; claim/issue/renew check the exact assignment worker/generation; no viewer grant without a publisher stream.
- Active lease uses the native-returned lease expiry when present (default bounded 6 s), and grants are capped by the active lease.
- JS focused 18/18 (formal 14 + cross-language 4), Python 42 (40 pass/2 skip). A formal 15-slot advancing-clock fixture is still not provided; the accepted cross-language SQLite renewal fixture remains non-formal/fixed-clock, so that specific integrated fixture requirement remains open.

## §174 heartbeat/grant separation and formal fixture

- Causal initial-grant defect: Scheduler.grant_request passed the worker id as the ledger AppId (`grant_bind(q,charge,w['id'],...)`), so every formal grant refused. It now passes `w['app']['app_id']`; both initial and renewal binds are corrected.
- The 6 s native liveness lease is separate from the fixed approved broadcast deadline: Linux start returns `leaseExpiresAt` (liveness) and `broadcastDeadlineMs` (config seconds); the Scheduler emits assignment `deadlineEpochMs`; grants are bounded by the broadcast deadline and reserved allowance, not the heartbeat. Heartbeat renew extends only liveness; no rolling of the approved session end.
- Restored formal 15-slot real Scheduler/SQLite fixture with advancing clock: initial grant, claim, retirement, renewal with new charge/UID, charges≥2, old retired/new reserved. Failing diagnostics retained during development; test now passes and is not deleted.
- JS focused 18/18; formal test adds a fifth readiness test -> 19/19. Python 42 (40 pass/2 skip).

## §177 actual demand-to-grant closure

- Restored formal fixture no longer seeds worker/viewer/charge: it runs a real 15-slot formal Scheduler, actual demand, synthetic credential resolver/control, 16 ticks to worker READY, actual mediaAssignment and viewer reservation; fixture reports appId/worker/reservation.
- Actual serialized JS grant path consumes that assignment: grant >240 s (239000 ms observed), claim, retire, advance clock, renewal with new charge/UID; charges3, old retired/new reserved; stop command leaves workers0. No manual worker/viewer/reservation.
- Added deadline bound `min(scheduler assignment deadlineEpochMs, native broadcastDeadlineMs, now+capMs)`; heartbeat remains 6 s liveness only. JS 19/19? (focused tests) and Python 42.
