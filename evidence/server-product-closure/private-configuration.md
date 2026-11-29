# Private configuration and generic app handoff

## Local paths

- Generic staged application (Electron runtime + app):
  `C:\Users\rxy71\.uuuclass\UUUCLASS-generic`
  - launch `teacher.cmd` or `student.cmd`
  - no installer, GUI trial or live RTC readiness is claimed.
- Public fictional teacher template:
  `D:\Ddoc\deepseek-harness\default-workspace\UUUClass-server-product\config\server-profile.template.uuuconfig`
- Public operator 15-slot template:
  `D:\Ddoc\deepseek-harness\default-workspace\UUUClass-server-product\config\server-operator.template.json`
- Owner private teacher file (outside all repositories):
  `C:\Users\rxy71\.uuuclass\owner.uuuconfig`
- Private file validation only reports counts/presence: 1 selected formal profile,
  3 verified AppId identifiers prefilled, endpoint and route still empty,
  readiness unavailable. No values are printed here.
- Private server operator inventory (outside all repositories):
  `C:\Users\rxy71\.uuuclass\operator.uuuconfig` — 15 slots, 3 AppId identifiers
  prefilled, 12 blank; no provider token/key/secret values.

## Private file contract

`uuuclass.server-profile/1`: selected formal `volcengine-vps` profile with
teacher connection fields only. It contains no provider token, key, password,
room secret or master credential. The owner private file is not committed,
staged, exported, logged or included in the generic app.

## Missing required information

| Field | Needed for | Format / where to find |
|---|---|---|
| `endpoint` | client + business/media route | Bare HTTPS origin/domain of the operator VPS/reverse proxy; no path/query/credentials |
| `port` | client/public route | Integer 0–65535 from operator VPS/reverse proxy listener |
| `route` | business/media route | Operator relay/public route name, ≤128 chars |
| `trust` | operator trust reference | Deployment reference or CA/hostname identity reference (not a private key) |
| teacher scoped authorization | protected main-only connection authorization | Provisioned by operator for the teacher client; must not be exported in public JSON |
| provider token issuer / key custody | server-side live media | Operator server only; official Volcengine token/removal API and protected key store |
| approved AppId slots 04–15 | operator-side pool | Fill remaining slots in `server-operator.template.json`; AppIds are identifiers only |
| AppId 01–03 room/user/token issuer references | server-side provisioning | Operator server, protected store; not required in teacher file |
| allowance/expiry/overage policy | live media accounting | Operator/provider-approved values and media-unit conversion |
| media-unit conversion | allowance | Official provider contract / account policy |
| actual TLS trust / certificate identity | VPS HTTPS | Operator DNS/certificate and trust reference |
| frps relay host/control port/token | business relay if used | Operator VPS `/etc/frp/frps.toml` or deployment secret store |
| production update feed/signing/mirrors | D2, not this file | D2 owner; not included here |

The teacher `.uuuconfig` is intentionally incomplete until the client endpoint,
port, route, trust and any protected scoped authorization are supplied. The app
fails closed for media but preserves ordinary local teaching. A successful parse
does not prove live server/media operation.

## Verification

- Actual staged teacher/student startup with zero profile settings: pass.
- Actual staged teacher startup with a selected formal profile: pass; profile
  selected and readiness unavailable, no media config invented.
- Profile persistence/schema/import/export/active-class safeguards and main-owned
  chooser: 5/5.
- Shared update hooks (`canUpdate`/one-shot reservation/release/cancel): 1/1.
- Actual staged teacher profile startup and both-role startup: 1/1 each.
- Owner private file parsed offline: 1 profile, 3 AppId identifiers, endpoint
  and route absent, readiness unavailable. No values exposed.
- Server template remains 15 slots with empty values.
