# Operator deployment and operations readiness

Status: practical readiness documentation for the frozen server donor
(PR30 `79eae89…`) and existing desktop/business integration. No deployment,
provider call, installer or real classroom was performed. Values in `<...>` are
owner inputs; no credentials or real hostnames belong in this repository.

## 1. Desktop roles (supported local use)

Windows, Node.js 24, from the candidate checkout:

```powershell
npm ci
npm run teacher          # local teacher
npm run student          # explicit remote student role
node desktop-smoke.cjs   # existing automated desktop check
```

Teacher data: `%APPDATA%\uuuclass-teacher`; student data:
`%APPDATA%\uuuclass-student`. Real remote students use the teacher-exported join
bundle; the join file is classroom information, not server/operator
configuration. The current teacher/student GUI behavior and thumbnails are D1
scope; see the current D1 report and `docs/C2-JOIN.md`.

## 2. Business relay (classroom transport)

The supported production direction is teacher loopback HTTPS + outbound `frpc` +
reachable `frps`; students pin the teacher certificate from the join bundle.
The only proven frp path is the existing loopback test
(`deployment/business-relay/README.md`, `frp-relay.e2e.mjs`); a public VPS run is
not verified.

Teacher environment (actual source names in `main.cjs`):

```text
UUUCLASS_ROLE=teacher
UUUCLASS_TRANSPORT_PORT=<port>
UUUCLASS_TRANSPORT_HOST=127.0.0.1
UUUCLASS_TLS_CERT=<teacher cert path>
UUUCLASS_TLS_KEY=<teacher key path>
UUUCLASS_PUBLIC_ENDPOINT=https://<teacher/relay host>:<port>
UUUCLASS_ROUTE=<route name>
UUUCLASS_RELAY_CONFIG=<frpc.toml path>
UUUCLASS_FRPC=<frpc executable path>
```

The TLS certificate must be valid for the endpoint host; the relay config's
`remotePort` must equal the endpoint port and `localPort` the teacher transport
port. Start `frps` with the relay config, allow only the required route port,
then start the teacher application. Stop: end the classroom, quit the teacher,
stop `frps`, remove any temporary firewall rule. Do not expose a plaintext
listener or use a shared public relay without owner authorization.

## 3. Formal media server (Linux, all 15 AppIds)

The server-side runtime is the frozen PR30 donor. It requires the complete
protected 15-slot operator file and provider configuration described in
`modules/server-media/docs/OWNER_PROVISIONING.md`; the teacher `.uuuconfig`
contains only public endpoint/route/AppId identifiers, never AppKeys/tokens.

Build/check the SDK-free native fixture on the authorized Linux host:

```bash
bash modules/server-media/scripts/build-s5-offline.sh
```

Controller start (formal mode requires explicit approvals, all 15 provisioned
slots, credential map and provider references; sample fields only):

```bash
node integration/media/server-cli.mjs <protected-host-config.json>
```

The host config is owner-only (`0600`) and contains `mode:"formal"`,
`operatorFile`, `provider`, `secrets`, `approvals`, `runtimeDir`, `capMs`,
`leaseMs`, `controllerConfig`, `caFile`, plus the authenticated host
`endpoint`/`hostCapability`. The controller validates the operator/provider
schemas, materializes the S5 config/credential map, and fails closed if any slot
or approval is missing. Stop with SIGTERM (the agent fences and stops workers);
do not kill the native supervisor independently. The six-second liveness lease
is not a classroom duration; normal grant expiry is bounded by the approved
broadcast/scheduler deadline.

Do not claim actual RTC: the pinned vendor SDK is external, redistribution is
unresolved (`modules/server-media/docs/RIGHTS.md`), and the SDK-free native
chain does not join a room.

## 4. Diagnostics and backup

- Desktop diagnostics: `<userData>\logs\diagnostics.log`; update logs in
  `%TEMP%\uuuclass-update.log` / installer helper log. Collect only sanitized
  logs; never copy provider tokens or credential files into tickets.
- Relay: `frps`/`frpc` stdout/stderr and the controller trace/ledger; stop the
  service before copying the SQLite ledger and its WAL files.
- Back up teacher/student user data (`classroom.json`, `server-profiles.json`,
  materials/logs) and the protected server operator/provider/credential files
  and TLS keys with owner ACLs. Backups are owner-only; do not commit them.
- Restore only into a stopped service of the same role; preserve immutable
  submission history and never overwrite it with an older copy.

## 5. Verified vs unverified

| Area | Verified | Unverified |
|---|---|---|
| Desktop local teacher/student | existing product tests/build | final D1 GUI and thumbnail integration |
| Business relay | loopback frp test, TLS/join/admission | public VPS/DNS, firewall, real students |
| Server formal pool | 15-slot Scheduler/SQLite synthetic demand/reservation/grant/renewal/stop; SDK-free native build/no-room | native RTC publisher/receiver, provider tokens, memory/network throughput |
| Updates/installers | frozen PR26 source/contract | actual build, install, AtomGit publication |
| Rights | notices/artifacts inventory | vendor SDK redistribution, project license |

Owner inputs and exact field labels are in `OWNER_PROVISIONING.md`,
`config/README.md`, `RUNTIME-MANIFEST.md` (PR26 donor) and the release checklist
`docs/RELEASE-READINESS.md`.
