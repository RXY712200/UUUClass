# Formal media host contract (server side)

Version: `uuuclass.media-host/2`. This extends the existing authenticated
teacher–server link; it does not add a public listener or a second scheduler.

## Request/response

```json
{ "v": "uuuclass.media-host/2", "request": "<bounded id>", "op": "start|demand|renew|retire|status|grantIssue|grantClaim|grantRetire|usage", "body": { } }
```

```json
{ "v": "uuuclass.media-host/2", "ok": true, "result": { } }
{ "v": "uuuclass.media-host/2", "ok": false, "reason": "<bounded, non-secret>" }
```

- `start`: classroom/broadcast/generation/lease; forwards to the existing S5 host
  with formal mode and never pre-starts workers.
- `demand`/`renew`/`retire`/`status`: forwarded to the existing scheduler/agent;
  the number of active workers remains demand-driven.
- `grantIssue`: classroom/broadcast/binding (classroom, session, participant,
  broadcast, generations) + worker/app + role + authority lease. Returns the
  standard LiveGrantAuthority delivery; the provider token is bound to a unique
  ephemeral receiver user ID for that session/generation.
- `grantClaim`: one-shot claim of the delivered grant by the exact binding/role.
- `grantRetire`: stops the local receiver and calls the documented provider
  removal; settlement occurs only on a confirmed retirement, otherwise the
  reservation remains uncertain.
- `usage`: documented `ListUsages` query; the 8-hour provider delay means it is
  reconciliation input, never real-time budget enforcement.

## Configuration

The protected operator file (15 slots, `uuuclass.operator-provisioning/1`) is
server-only. The teacher `.uuuconfig` never contains AppKeys, issuer keys or
allowance data. `formal-config.mjs` converts the pool to the existing S5 15-app
config; all provisioned slots require room, publisher ref, token issuer ref,
publisher credential ref, capacity and budget. `subscriberUserRef` is optional
because each authenticated session gets its own ephemeral receiver identity.

Provider configuration (separate protected file):

```json
{
  "schema": "uuuclass.provider-volcengine/1",
  "tokenTool": "<official token generator executable>",
  "tokenToolArgs": [],
  "appKeyRef": "secret://provider/appkey",
  "accessKeyRef": "secret://provider/ak",
  "secretKeyRef": "secret://provider/sk"
}
```

The token tool receives a JSON request on stdin containing the AppKey; it must
return `{appId,roomId,userId,streamId,token,expiresAtMs,privileges}`. No AppKey
appears in argv or logs. The V4 client signs `BanRoomUser` (2020-12-01),
`GetRoomUsersProperty` (2020-12-01) and `ListUsages` (2024-03-01); tests use a
mock transport.

## Formal caps

- Non-formal/live experimental: unchanged 60-second session and 8-minute
  aggregate caps.
- Formal: 15 provisioned slots required; `--formal` with approved live gate and
  credential map; session/aggregate caps from
  `UUUCLASS_FORMAL_MAX_SECONDS` (≤3600) and `UUUCLASS_FORMAL_TOTAL_BUDGET`;
  per-slot budgets from the protected pool; no cross-AppId transfer.

## Remaining native/provider gates

Linux supervisor build/run with the formal caps, real owner 15-slot values,
fresh provider tokens/AppKeys, account/allowance confirmation, vendor rights and
the final 3–5 computer acceptance. No live call is made by tests.
