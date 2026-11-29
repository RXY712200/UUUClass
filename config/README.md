# Server configuration templates

`server-profile.template.uuuconfig` is a fictional teacher onboarding template.
It uses the public `uuuclass.server-profile/1` schema and contains no secrets.
The teacher imports it through Settings → 服务器配置 and must end any active
classroom before importing/selecting.

`server-operator.template.json` is an operator-side 15-slot provider
provisioning template. It is not the teacher file and must never be shipped in a
public package or committed with real credentials.

## Teacher fields

| Field | Required | Format/location |
|---|---|---|
| name | yes | Human label, ≤80 characters |
| mode | yes | `volcengine-vps` formal; `self-hosted-experimental` unavailable scaffolding |
| endpoint | for formal live | Bare HTTPS origin, no credentials/path/query/fragment; operator supplies |
| port | optional | 0–65535; operator route port |
| route | formal | Operator relay/route name, ≤128 characters |
| appIdPool | optional public identifiers | AppIds are identifiers, never secrets; operator supplies |
| trust | optional reference | Operator trust/deployment reference, not a private key |

## Operator fields

All 15 AppId slots are retained. Fill only the provider-approved values. Keep
token issuer keys, allowance, room credentials and provider secrets on the
server in a protected store; do not put them in the teacher `.uuuconfig`,
renderer, logs, exports or this repository.

Missing values fail closed: local teaching remains available, but media/live
start does not. `self-hosted-experimental` is explicitly unavailable.
