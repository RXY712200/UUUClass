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
## Round 3 D2 runtime/deployment corrections (post-checkpoint)

- `server-profiles.cjs` readiness no longer always false: it reports configured
  completeness (`15 AppIds`, endpoint, route, hostCapability, liveIngress),
  missing labels, and an explicit `live` field. `server-profile-ipc.cjs` accepts
  an optional `runtimeStatus(profile)` callback so D1 main can make readiness
  reflect actual media-host connection without static stale text.
- `modules/server-media/runtime-assets.json` and
  `integration/media/runtime-assets.mjs` provide exact Linux/Windows native asset
  discovery and rights handoff. Linux requires `SDK` headers+lib, built
  supervisor/worker, optional frp; Windows requires media-runtime manifest,
  FFmpeg, surface and SDK-linked receiver. No SDK/FFmpeg/frp binary is bundled.
- `deployment/server/` adds install/start/stop/token-tool scripts and a private
  bundle workflow. `install-server.sh` installs all 15 AppKeys and protected
  files, builds native supervisor/worker, and does not print secrets; owner does
  not manually copy 15 keys.
- Provider template now uses `/opt/uuuclass/private/bin/token-tool` and an
  explicit blank `accountScope`; account-scope confirmation is an owner input.
- Private bundle created at
  `C:\Users\rxy71\.uuuclass\deployment\private-bundle.tar` (owner-only), containing
  operator, owner profile, 15 AppKeys, publisher refs, provider/host templates
  and the owner handoff. It is not committed.

### Remaining owner inputs (unchanged external boundary)

- Operator: `allowance.approvedAppIds`, `mediaUnitConversion`, `expiryPolicy`,
  slot `status`/`capacity`/`budgetMinutes`, server endpoint/port/route/trust/
  tokenIssuerEndpoint.
- Provider: official token tool executable, AK/SK files, confirmed all-15 same
  account/credential scope.
- Host: controllerConfig, TLS CA/cert/key, hostCapability, endpoint/port/route,
  and explicit approvals.
- Teacher profile endpoint/port/route/trust.
- External: VPS/Linux authorization, vendor SDK redistribution, provider
  entitlement/allowance/rights, bounded trial.

No real provider/VPS/RTC/token, deployment, installer, manual CI, donor merge or
publication was performed.
## §204 operational corrections

- Deployment archive/install paths aligned: the nested `secrets/*` bundle is
  flattened by `install-server.sh` into `/opt/uuuclass/private/{appkeys,
  publisher-credentials,provider}`; README and private bundle match.
- Shell scripts rewritten without UTF-8 BOM before the shebang; `bash -n`
  passes for install/start/stop/token/build scripts.
- Runtime asset manifest now roots Linux native outputs at
  `modules/server-media/evidence/build/...`, matching the actual build script;
  discovery returns those absolute paths.
- `start-server.sh` waits for the controller's authenticated ready file
  (`/run/uuuclass-media.ready`) for a bounded interval, fails if the process exits
  or no connection is confirmed, and does not print a false STARTED.
- `readiness(profile,null)` is now `ready:false, configured:true, live:false`;
  positive readiness requires a connected, authenticated, ready runtime whose
  selected profile matches and carries evidence. User-facing reasons are Chinese.
- `server-cli.mjs` writes/removes the ready file and closes the socket on SIGTERM.
- JSON token-tool adapter added from official QuickStart AccessToken/Packer
  source; offline synthetic-key provider-contract test passes (no live token).
- Provider tokenTool path and accountScope are generated; `accountScope` remains
  blank for owner confirmation that all 15 AppIds share one AK/SK account scope.
- `generate-controller-config.mjs` generates controllerConfig/S5 config/credential
  map after operator completion; TLS/endpoint/route/approvals remain external.
## §207 joint-review corrections

- Installer flattening fixed: operator/templates read from archive root while
  appkeys/publisher/provider come from `secrets/` or flat layout; disposable
  synthetic archive installs 15 keys with no `appkeys/appkeys` nesting.
- Scripts are BOM-free and `bash -n` clean.
- `server-cli.mjs` now keeps the `connectServerAgent` socket, writes the ready
  file only on authenticated connect, removes it on disconnect, and closes the
  socket on SIGTERM/SIGINT. `start-server.sh` waits for that ready file and
  reports failure if the process exits or the bounded wait expires.
- `generate-controller-config.mjs` now writes the actual host wrapper consumed by
  `server_agent.py` (`config`, `allowLive`, `credentialMap`, `ledger`,
  `supervisor`, `worker-binary`, TLS, trace, seconds), not the raw S5 app list.
  Synthetic complete-operator test passes; `allowLive` remains false unless all
  approvals are true.
- AK/SK files verified present, nonempty and owner-only; provider refs and
  accountScope `single-volcengine-account` set. All 15 AppIds are in one account
  per owner report; no API call was made.
- Existing SDK cache contains Linux Server SDK 3.60.107.700 with
  `libVolcEngineRTC.so` and headers; appKeys/token adapter prepared. No VPS SSH
  credentials/authorization were found locally, so no remote action was taken.
## §209 further corrections

- `start-server.sh` no longer trusts a live PID alone: repeated start waits for
  the authenticated ready file and fails honestly if the process is running but
  not connected.
- Production grant failures now retain the actual underlying cause in the error
  for focused diagnosis instead of the former opaque message.
- Installer staging test passed with 15 synthetic keys and no nesting.
- Existing Windows CI regression (`production serialized... Grant refused`) was
  observed on exact 4162c5b; local exact-head run passes. Error detail is retained
  so the next ordinary Windows run reports the concrete failed predicate.
