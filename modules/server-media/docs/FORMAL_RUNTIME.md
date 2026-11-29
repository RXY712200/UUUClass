# Formal media host contract (server side) — v2

Version `uuuclass.media-host/2`. Existing unversioned frames are accepted as v2;
an explicit different `v` is refused. This extends the authenticated
teacher–server link; there is no public listener, second scheduler or hardcoded
approval.

## Frames

```json
{ "v": "uuuclass.media-host/2", "request": "<bounded id>", "op": "...", "body": { } }
```

Ops: `start`, `demand`, `renew`, `retire`, `stop`, `finishStop`, `command`,
`status`, `grantIssue`, `grantClaim`, `grantRenew`, `grantRetire`, `usage`.

Responses preserve the existing agent envelope so `TeacherServerLink.start`
still reads `result.ingress`:

- lifecycle/command/stop: `{ v, ok: true, ingress?, result?, workersStopped? }`
- grant issue/claim/renew: `{ v, ok: true, result: <LiveGrantAuthority delivery> }`
- refusal: `{ ok: false, reason: "<bounded, non-secret>" }` (legacy) or
  `{ v, ok: false, reason }`.

`demand` is forwarded as the existing `command` with `body.op="demand"`;
`status` returns one readiness object (ready/configured/provisioned/approved count,
grantCapMs, missing, scopeState); there is no duplicate/legacy approval key.
`status` reports the server-owned active scope/scopeState, observed workers,
current scheduler assignments (viewer/app/worker/generation/lease) and sanitized
pool readiness (`ready`, configured/provisioned/approved counts, missing
conditions, grant cap); no false approval, no secrets. Assignment cache is
cleared on stop/new scope/loss/mediaStopRequired; claim/issue/renew require the
exact current assignment generation and worker. A terminal SDK stream mapping
that lacks a publisher stream is refused, never silently replaced by a viewer
stream.
Viewer grants derive appId/worker from the exact current assignment; caller
mismatches/stale generations are refused. Top-level
`retire` maps to the existing command `release`. `stop` keeps the active scope
until `finishStop` succeeds, so stop-then-finish is valid; loss events
(`serverEnded`, `teacherLost`, `mediaHostFailed`) clear scope/workers. Workers
are considered assigned only on the scheduler's `workerReady` event, never on
the ADD request. Worker ownership remains the S5 scheduler/agent.

## Authorization and scope

The server derives all authorization from its authenticated host session and
active start lease. A `grantIssue` body contains only
`{binding, workerId, appId, role, authorityUntilMs}`; it may not contain
`isCurrent`, approval booleans or functions. The runtime requires:

- an active `start` scope whose classroom/broadcast/generation match the binding;
- a non-expired host lease;
- a worker currently observed as added for that broadcast;
- a provisioned 15-slot AppId and an explicit `authorityUntilMs` within the lease.

Receiver identity is a collision-resistant hash of
participant/session/generation/role/subscription generation (`u` + base64url SHA-256), never a shared
subscriber UID. Claims are one-shot; retirement is confirmed only after the
documented BanRoomUser call plus a status query showing the user out of the room
and `localStopped === true`; otherwise the grant/reservation remains uncertain.
Renewal accepts an issued or already-claimed receiver grant, retires it only
with a local-stop proof, then issues a new grant/token with a fresh issuance
identity (break-before-make); no silent extension and no rejoin of a banned UID.
The Scheduler grant bind uses the actual worker AppId (not the worker id); the
formal 15-slot fixture exercises the real Scheduler/SQLite with advancing clock.
The Scheduler allocates a fresh bounded viewer reservation/charge for the
renewal (`renewal:true`), using the request's bounded `fromMs` as the charge
start so JS-origin timestamps are accepted; the old charge/grant must already
be retired. The new charge is bound only on success; a bind failure marks the
new charge uncertain and blocks the slot, never stranding or refunding
liability. Replayed/retired operation IDs cannot repoint the current assignment;
conflicting retries leave assignment and liability unchanged. Actual JS→Python Scheduler/SQLite fixture verifies a claimed grant
renewal allocates a new charge and a new grant (charges=3, old retired/new
reserved). Receiver
grants target the publisher stream identity issued for the slot, not an
independent viewer stream. Publisher credentials are issued in parallel before
the controller starts. `usage` returns provider
data marked `delayed:true, reconciled:false` (8-hour provider delay) and never
auto-releases liability.

## Configuration

Server-only operator file (15 slots, `uuuclass.operator-provisioning/1`) with
per-slot `tokenIssuerRef` and `publisherCredentialRef` secret references. The
runtime materializes the existing S5 15-app config and a credential map into a
protected directory, writes the host config (`mode:"formal"`, `allowLive:true`,
`config`, `credentialMap`, `seconds`), and passes it to the existing Python
controller/native supervisor. `createFormalRuntime` requires explicit approvals:

```json
{ "ownerApproved": true, "providerContractApproved": true,
  "accountPolicyApproved": true, "assetRightsApproved": true, "approvalId": "..." }
```

Provider config: `tokenTool`/`tokenToolArgs`, `appKeyRef`, `accessKeyRef`,
`secretKeyRef`; per-slot `issuerRef` is resolved for each AppId, never a global
key. The token tool receives AppKey over stdin only. Before the native controller starts, the runtime
freshly issues publisher credentials per provisioned slot into owner-only
files and rewrites the credential map/host config; the controller therefore
loads fresh bounded per-broadcast tokens before its 6 s readiness lease, and no
15-token sequence consumes that lease. Failed start aborts the scope.
`claim` is fenced by the same active scope; stop keeps scope until finishStop;
workers become eligible only on the scheduler `workerReady` event. BanRoomUser 2020-12-01
accepts `Result.message="success"`; absence confirmation uses the documented
GET `GetRoomUsersProperty` Version=2023-11-01 with repeated UserIds query, and
malformed/unrecognized status is uncertainty, never confirmed absence. Formal caps:
`UUUCLASS_FORMAL_MAX_SECONDS` (≤3600) and `UUUCLASS_FORMAL_TOTAL_BUDGET`;
non-formal 60 s/8 min experimental caps are unchanged. Formal per-app/total
budgets are bounded by `UUUCLASS_FORMAL_MAX_BUDGET_PER_APP` and
`UUUCLASS_FORMAL_TOTAL_BUDGET`; formal grant coverage is bounded by
`UUUCLASS_FORMAL_GRANT_COVERAGE_MS` (default 3600000) while non-formal keeps
100000 ms. Publisher credential placeholders are bootstrapped owner-only and
replaced by freshly issued per-broadcast tokens after a successful start; a
failed start aborts the host scope.

## Python/native policy

The existing S5 Scheduler accepts `formal=True` only with a live 15-provisioned
pool; formal leases may exceed 60 s and per-app budgets may exceed 8 within the
configured total. The non-formal path keeps the 60 s/8 min experiment caps. The
S5 ConfigStore allows an empty legacy `subscriber_uid` placeholder; real
receiver identities are issued per session. The controller passes formal flags
and limits; the native worker accepts formal caps only when
`UUUCLASS_FORMAL=1` and the bounded policy env is set. Native compilation and
Linux execution remain external here.

## Remaining gates

Complete 15-slot owner values (rooms, refs, statuses, capacities, budgets),
provider keys/token tool, account allowance, Linux native build/run with the
formal cap changes, vendor rights, and the final 3–5 computer acceptance after
D1 completes the product. Tests use synthetic provider/tool and a serialized
host fixture; no live provider call is made.
