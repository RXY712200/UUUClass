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
`status` reports the server-owned active scope and observed workers. Worker
ownership remains the S5 scheduler/agent.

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
participant/session/generation/role (`u` + base64url SHA-256), never a shared
subscriber UID. Claims are one-shot; retirement is confirmed only after the
documented BanRoomUser call plus a status query showing the user out of the room
and `localStopped === true`; otherwise the grant/reservation remains uncertain.
Renewal retires the old grant only with a local-stop proof, then issues a new
grant/token for the same binding; no silent extension. `usage` returns provider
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
key. The token tool receives AppKey over stdin only. Formal caps:
`UUUCLASS_FORMAL_MAX_SECONDS` (≤3600) and `UUUCLASS_FORMAL_TOTAL_BUDGET`;
non-formal 60 s/8 min experimental caps are unchanged.

## Remaining gates

Complete 15-slot owner values (rooms, refs, statuses, capacities, budgets),
provider keys/token tool, account allowance, Linux native build/run with the
formal cap changes, vendor rights, and the final 3–5 computer acceptance after
D1 completes the product. Tests use synthetic provider/tool and a serialized
host fixture; no live provider call is made.
