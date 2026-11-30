# Authorized VPS deployment — D2 server (2026-11-30)

- Host: previously authorized Ubuntu 24.04 x86-64 VPS `47.94.136.122`, user admin,
  port 22. Existing key `.../UUUClass-sm/modules/server-media/.local/s3-ssh/
  id_ed25519_s3_20261129` and known_hosts reused; fingerprint matched
  `SHA256:k22UFf9zsOEjfvZtIVDwhOXxhddPm2IzpuvYn7J4Cp8`.
- Unrelated existing `/home/admin/uuuclass-s3` data preserved.
- Deployed source: `/opt/uuuclass/app` (candidate exact `2afdffa…` archive).
- Node 24.22.3 installed at `/opt/uuuclass/node`; checksum verified.
- SDK reused: `/home/admin/uuuclass-s3/sdk/VolcEngineRTC_Linux_3.60.107.700_x86_64_Release`.
- Native built successfully:
  `/opt/uuuclass/app/modules/server-media/evidence/build/s4_native_supervisor`
  and `s4_worker`.
- Protected files: `/opt/uuuclass/private` (root:root 0700), 15/15 AppKeys
  nonempty, operator/host/templates, publisher/provider placeholders, TLS
  controller cert/key/CA copied from existing S3 certs, token adapter built at
  `/opt/uuuclass/private/bin/token-tool`.
- Offline token-adapter check on VPS with synthetic AppKey passed; no live token
  or RTC call.
- `host.uuuconfig`: cert/key/ca/caFile technical paths filled; endpoint/route
  blank, seconds 0, controllerConfig blank, approvals false, allowLive false.
  Operator slots remain `unknown`, approvedAppIds 0. No service started.
- Deployment script output: `DEPLOY_OK ... appkeys=15 sdk=... node=v24.22.3`,
  `READY_PENDING owner endpoint/route, approved seconds/allowance/approvals;
  service not started`.
- First missing external input: teacher public endpoint/route (host/port) and
  trusted teacher TLS identity. Approved session duration/allowance/approvals
  required before controller generation/start; RTC requires separate authorization.
- No new purchases, paid usage, live RTC, provider API call, installer or
  publication.
## Runtime follow-up

- `s5_runtime.py` on the VPS updated with the 2-second cross-process clock-skew
  tolerance used only for the charge-start comparison; amount, coverage,
  retirement and grant-binding checks remain strict. This directly addresses the
  Windows CI `S5 allowance operation refused or uncertain` regression.
- `live-grants.mjs` catch binding/conservative uncertain accounting is deployed.
- VPS source remains `/opt/uuuclass/app`; no reinstall/provisioning repeated.
- `host.uuuconfig` still lacks teacher endpoint/route and approved seconds;
  operator slots remain `unknown`, approved IDs 0, approvals false,
  controllerConfig not generated, no service started.
- Private generic-installer profile remains independently retained at
  `C:\Users\rxy71\.uuuclass\owner.uuuconfig` with 15 AppIds, generated host
  capability/liveIngress; endpoint/route/trust are genuinely external.
