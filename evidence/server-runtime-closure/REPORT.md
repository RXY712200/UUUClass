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

Result: **10/10 pass**, including: 15-slot validation and missing labels; owner file read-only counts; S5 config conversion; official token-tool invocation; BanRoomUser/ListUsages request shape and signing; unique per-session receiver identity; confirmed retirement + settlement; versioned host contract refusal.

No live provider/VPS/RTC call, no token minting, no real keys, no native build or installer run.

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
