# Round 3 D2 — private provisioning/server readiness evidence

Baseline: exact PR33 `c8b167aa7f713894f56d19c30d4802777ebc605f`.
No private values were printed, copied into the repository, or committed.

## Validated owner inputs

- Operator `C:\Users\rxy71\.uuuclass\operator.uuuconfig`: 15 slots, 15
  AppIds present and unique, 15 `tokenIssuerRef` entries (`secret://issuer/01`–`15`).
- AppKeys `C:\Users\rxy71\.uuuclass\secrets\appkeys\appkey-01.txt`–`appkey-15.txt`:
  15/15 nonempty and mapped; ACL owner-only.
- Windows token mapping `...\secrets\token-issuer-references.json`: 15/15 target
  the corresponding AppKey files.
- AppIds preserved exactly across edits; owner.uuuconfig profile `appIdPool`
  now contains the same 15 public AppIds; all other owner fields preserved.

## Generated software-derived configuration

- Stable per-slot `room` and `publisherUserRef`; `publisherCredentialRef`
  `secret://publisher/01`–`15`; status truthfully `unknown` (no authorization
  to mark provisioned).
- Empty protected publisher credential placeholders
  `...\secrets\publisher-credentials\credential-01.env`–`credential-15.env`.
- Windows maps: `token-issuer-references.json`,
  `publisher-credential-references.json`.
- Linux map: `...\secrets\linux-reference-map.json` targeting
  `/opt/uuuclass/private/appkeys/appkey-NN.txt`,
  `/opt/uuuclass/private/publisher-credentials/credential-NN.env`,
  `/opt/uuuclass/private/provider/access-key.txt`,
  `/opt/uuuclass/private/provider/secret-key.txt`.
- Protected provider template `...\provider.uuuconfig.template` and formal host
  template `...\host.uuuconfig.template` (Linux reference map, approvals false).
- TLS/frp placeholder templates under `...\deployment\`.
- Owner handoff `...\ROUND3-D2-OWNER-INPUTS.md`; backups created before edits.

## Runtime contract check

`loadProtected(allowIncomplete)` accepted the 15-slot shape; `missingFields`
reports only true owner authorization/server inputs:
`allowance.approvedAppIds`, `allowance.mediaUnitConversion`,
`allowance.expiryPolicy`, `server.endpoint`, `server.port`, `server.route`,
`server.trustReference`, `server.tokenIssuerEndpoint`.
Zero slots are `provisioned`; capacity/budget/status and approvals remain owner
inputs, so the formal runtime correctly refuses to start. No provider call,
token generation, VPS/deployment action, installer or private commit occurred.

## Shared interface handoff

- D1: owner.uuuconfig profile now carries 15 public AppIds but endpoint/port/
  route/trust remain blank; server status must remain fail-closed. No client
  files were modified.
- D3: do not package operator/provider/host/AppKey/publisher files. Vendor
  SDK/FFmpeg binaries remain unbundled; native media asset inventory/rights
  remain external.
