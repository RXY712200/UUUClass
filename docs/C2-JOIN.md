# C.2 secure server-route join and business path

This document records the C.2 join design, the selected upstream for the
production relay, the trust model, what was proven locally, and what remains a
deployment decision requiring owner authorization.

## Topology

```text
teacher host (no student-reachable listener)          relay host (reachable)          student host
┌──────────────────────────────┐                  ┌──────────────────────┐          ┌───────────────┐
│ uuu-class teacher process    │  outbound        │ frps / relay         │ inbound  │ uuu-class     │
│  Classroom + Gateway         │  frpc ─────────▶ │  public port per     │ ◀─────── │ student app   │
│  HTTPS Socket.IO on 127.0.0.1│  (authenticated) │  teacher route       │  TLS     │  transport    │
└──────────────────────────────┘                  └──────────────────────┘          └───────────────┘
        end-to-end teacher TLS (terminates only in the teacher process)
```

- The teacher process binds the classroom transport to `127.0.0.1` only. It never
  needs an inbound campus-reachable port.
- The teacher host runs an outbound authenticated tunnel client (`frpc`) that
  publishes its loopback port on the relay.
- Students connect to `https://<relay>:<route-port>` from the join bundle. The
  relay forwards bytes; TLS terminates in the teacher process, so the relay
  cannot read classroom records or impersonate the teacher without the teacher
  private key.

## Selected production relay: frp v0.72.0 (Apache-2.0)

- Source: https://github.com/fatedier/frp
- Pinned release: `v0.72.0`, published 2026-11-04
- License: Apache-2.0 (`LICENSE` in that repository)
- Why: mature, small single-binary reverse TCP tunnel with token authentication,
  TLS between the tunnel client and relay, and no framework/database/service
  runtime. It is byte-transparent for the proxied port, which preserves
  end-to-end teacher TLS.

No frp binary is bundled, downloaded, installed or deployed by this branch. The
local proof uses `integration/relay-fixture.mjs`, which implements the same
topology (outbound control registration, relay-assigned streams, byte-transparent
forwarding) because the assignment forbids vendor deployment and binary
redistribution is not authorized. The frp configuration below is therefore a
documented deployment plan, not tested frp behavior.

### Deployment configuration sketch (not executed)

```toml
# relay host: /etc/frp/frps.toml
bindPort = 7000
auth.method = "token"
auth.token = "<relay-registration-secret>"
# optionally: allowPorts = [{ start = 45000, end = 45999 }]

# teacher host: frpc.toml
serverAddr = "<relay-host>"
serverPort = 7000
auth.method = "token"
auth.token = "<relay-registration-secret>"
transport.tls.enable = true

[[proxies]]
name = "uuuclass-<teacher>-<route>"
type = "tcp"
localIP = "127.0.0.1"
localPort = 45871            # teacher transport port
remotePort = 45871           # route port students connect to
```

Route scoping, expiry and revocation:

- One proxy per teacher/classroom route; the relay port is assigned from a
  per-teacher range and rotated per classroom/exercise period.
- Revocation = stop `frpc` (closes the route) and rotate the join bundle.
- Scoped registration auth: stock frp's token is instance-wide. If independent
  per-teacher relay credentials are required, run one `frps` per teacher/mesh
  tenant, or use frp's OIDC auth; that choice is a deployment decision, not
  implemented here. The local fixture demonstrates the per-route token model the
  product needs.

Remaining owner authorization for any real deployment: a relay host (existing
VPS or school server), the inbound relay port only, a DNS name or certificate
identity for the relay, and explicit approval to run frps/frpc. No public
listener, firewall change, VPS login or purchase is part of this branch.

## Join information (trust bootstrap)

The teacher exports a JSON bundle (`导出课堂加入信息`):

```json
{
  "version": 1,
  "endpoint": "https://relay.example.edu:45871",
  "classroomId": "<opaque classroom id>",
  "certificatePem": "-----BEGIN CERTIFICATE-----...",
  "fingerprintSha256": "AA:BB:...",
  "route": "uuuclass-teacher-1",
  "joinCapability": "<64 hex chars>",
  "expiresAt": 1790000000000,
  "createdAt": 1790000000000
}
```

- The student imports the file (`导入课堂加入信息`, or `--join-file=<path>`).
- Import validates: version, HTTPS endpoint, classroom id, certificate parse,
  and the declared SHA-256 fingerprint against the certificate. Tampering,
  expiry and non-HTTPS endpoints fail closed with Chinese messages.
- The certificate is used as the only trusted CA for the connection, so a
  substituted teacher or relay fails the TLS handshake. No trust-on-first-use.
- **Trust honesty:** the fingerprint embedded next to the certificate only proves
  internal consistency of the file; it cannot authenticate a wholly replaced
  bundle. Real trust comes from the out-of-band distribution channel (the teacher
  hands the file to the class through a channel students can attribute to the
  teacher). The UI states this ("加入信息须来自教师本人可信渠道"). Do not treat
  arbitrary bundle replacement as detected by the file itself.
- **Teacher-issued scoped capability:** each export creates a fresh 32-byte
  capability, stored only as a hash in the classroom state and bound to the
  classroom and route, with an 8-hour expiry. The teacher-side admission
  (`requireJoinCapability`, enabled by the application) rejects a missing,
  expired, revoked, wrong-classroom or wrong-route capability. The latest four
  capabilities per classroom stay valid; ending the classroom revokes all of
  them. An authenticated resume presents the opaque resume credential instead and
  does not need a capability.
- The teacher identity is intended to be a self-signed teacher certificate (the
  natural fit for out-of-band fingerprint pinning). A publicly CA-issued
  certificate would need its chain published in the bundle; that is a later
  option, not implemented.
- The certificate must name the relay endpoint host (DNS SAN or IP SAN). The
  local proof uses `127.0.0.1` with a test certificate in
  `integration/fixtures/tls/teacher-cert.pem`.
- Normal joining needs no terminal: teacher uses the button/dialog, student uses
  the file picker. `--join-file` exists for automated tests.

## What the local proof covers

`c2-join.test.mjs` (real authority, real Socket.IO, real TLS through the fixture
relay) and `desktop-transport-smoke.cjs` (separate teacher/student Electron
processes):

- Student joins through the relay endpoint while the teacher listens only on
  loopback; publish/draft/submit/attendance work through the relay.
- Relay link loss drops the student, the route returns, the student reconnects
  and resumes the session.
- An unregistered route refuses students; a wrong teacher certificate fails
  closed; teacher revocation fences the relayed student session.
- The student process has no local classroom or teacher authority.

## C.2 correctness fixes carried by this branch

- Admission retry secrets are high-entropy, persisted before the first attempt,
  and bound to the original claims; a retry with different claims is
  `ADMISSION_CONFLICT`. Only an authenticated resume or the same confidential
  admission retry may replace a session; a roster-claim join cannot.
- Session ownership is bound to the transport socket; a replaced or late socket
  cannot command, sync or release the live session. The transport's
  lost-socket-after-admission cleanup passes its socket id, so a late cleanup can
  never release a replacement's seat.
- **Mutation identity is per logical intent, not per payload.** The student
  process assigns one random operation id per user action and persists the
  immutable envelope before sending; the transport retries the stored envelope,
  so distinct actions with identical payloads stay distinct and a retry stays
  the same logical operation across reconnects and restarts.
- **Operation-aware receipt retention** (same atomic save as the mutation):
  - draft receipts are kept for the newest `draftReceiptWindow` (16) per
    identity; older retries are fenced by A's draft version guard and can never
    overwrite a newer draft;
  - submit/confirm/present receipts are kept for the full 30-minute horizon,
    bounded to 64 non-draft receipts per identity (their operations are
    immutable or idempotent);
  - the global bound (6000) never evicts an unexpired receipt to make room: it
    fails closed and the client reports `COMMIT_UNCONFIRMED`;
  - duplicates return the historical commit revision; conflicting payloads on
    the same operation id return `OPERATION_CONFLICT`.
- Pending operations carry an attempt timestamp and a 30-minute retry horizon.
  Reconciliation on every authenticated resume path:
  - fenced after each await by connection epoch and session;
  - expires past-horizon entries into a visible `unresolved.expired` list
    instead of replaying them;
  - records definite rejections in `unresolved.rejected` instead of silently
    dropping the work;
  - is scoped by teacher fingerprint + classroom, so a route refresh keeps the
    student's credential and unconfirmed work.
  The student status line surfaces expired/rejected counts.
- Every physical reconnect gets a new connection epoch; late acknowledgements
  from an old connection are rejected, and resync cannot report `ready` against
  a stale connection.
- Client pending/credential stores are scoped by teacher fingerprint + classroom,
  never silently evict unconfirmed work, and preserve corrupt files instead of
  resetting silently.
- Remote save hints (`pendingSave`/`submitting`) ride the bounded read-only state
  poll so seat protection matches local A behavior; they are not attendance.
- TLS overrides are refused (`rejectUnauthorized:false` at any nesting level,
  custom `checkServerIdentity`).

## Data-safety closure (roadmap section 60.1)

- **Stable identity ownership.** The authority returns a durable teacher-side
  `identityRef` (HMAC of the classroom record key with a salt persisted in the
  classroom state) with every admission. Pending entries are tagged with it and
  reconciliation only replays entries whose ref matches the current authenticated
  identity. Entries left by another identity on a shared device are quarantined
  into the durable archive, never replayed under the new session. Fixture
  authorities without an `identityRef` fall back to the participant id (weaker,
  documented compatibility).
- **Durable unresolved archive.** Expired (past the 30-minute retry horizon),
  definitely rejected and identity-quarantined operations are written with their
  full immutable envelope to a bounded archive file (`transport-pending-*.json.archive.json`,
  50 entries) before leaving the pending store; they are never auto-replayed.
  When the archive is full, archive writes fail and the entry stays pending while
  new pending work is refused (fail closed) instead of deleting history. The
  student app exposes "未确认内容" to view, copy and explicitly dismiss each entry;
  the status line reports the counts.
- **Versioned network drafts.** The network authority requires a positive safe
  integer `version` for every draft/submit (the local/legacy domain path keeps
  accepting unversioned drafts). Receipt deduplication runs before the version
  gate, so a committed retry still returns its historical receipt (duplicate with
  `historicalRevision`) or a payload conflict. Draft-receipt compaction is
  therefore always fenced by the domain version guard.
- **Immutable submit outcome.** A repeated submit of an already submitted
  snapshot is reported as `immutable: true` and does not fabricate a new receipt;
  it is explicitly distinguished from a historical receipt duplicate.
- **Exact scope fencing.** Command and reconciliation results are fenced after
  every await by connection epoch, socket identity, session id and identity ref
  (epoch alone is insufficient for a same-connection session change). The student
  proxy captures its client/bundle scope across awaits, so a re-configure or
  old recovery can never overwrite the new scope's view.
- **Ordinary archive scope (owner clarification §65).** The student UI's
  "未确认内容" list, counts and dismiss action are filtered to the current
  authenticated identity and classroom; unbound or other-identity archived
  payloads stay on disk untouched and are never shown or deletable from the
  ordinary UI. Mutation-queue/archive limits apply only to mutations: read-only
  state polling and unrelated classroom reads keep working while unconfirmed
  work waits.

## Production provisioning contract (D2/D4 work, not executed here)

- The teacher process needs a private key and certificate whose SAN names the
  relay endpoint host (DNS or IP), supplied as protected files
  (`--tls-cert`/`--tls-key`); the app fails closed without them instead of
  falling back to plaintext.
- The advertised `--public-endpoint` must be the HTTPS relay endpoint, and
  `--route` must match the relay route and the capability.
- The relay needs the selected frp version (v0.72.0), an instance-scoped
  registration token, and a port range consistent with the example
  (`allowPorts 45000–45999`, `remotePort 45871`).
- frpc must run next to the teacher with the pinned config; the app does not
  spawn it in this branch.
- Installer-managed certificate setup, route lifecycle and campus validation
  remain D2/D4 integration gates.

## Validation status

- Local: `npm test` 102/102 (42 A unit + 26 transport module + 12 C.1 + 9 C.2 join
  + 6 closure + 5 data-safety + 2 ordinary-scope), `npm audit` 0 vulnerabilities;
  logs in `evidence/c2-datasafety/`.
- Data-safety tests (`c2-datasafety.test.mjs`): versioned-network-draft
  requirement with the legacy local path preserved; identity-quarantine of
  another student's pending work through the real transport; durable archive with
  full payload across restart, bounded fail-closed archive and explicit dismiss;
  immutable-submit status without a fabricated receipt; pending-scope identity
  across a route refresh and separation across teacher/classroom.
- Closure tests (`c2-closure.test.mjs`): draft A→B→old-A replay after receipt
  pruning; distinct same-payload intents; immutable submit/historical receipt;
  120 identities × 25 autosaves (3000 commits) with bounded receipts, observed
  timing/state size logged; authenticated resume replacing a connected session
  while roster claims are refused; late admission cleanup not releasing a
  replacement; capability expiry/revocation/route/classroom enforcement with
  resume exemption; pending expiry/rejection surfaced and never replayed.
- Windows CI for head `51a04a729321786f978d3753df3f8e3c21cfffc7`: run
  [46225764571](https://github.com/RXY712200/UUUClass/actions/runs/46225764571) —
  job success; 102/102 tests, relay two-process smoke, packaging and portable
  smoke passed; the deferred native-pixel step remains `UnknownVizError` and
  non-gating. Raw evidence in `evidence/c2-datasafety/`.
- CI infrastructure note: after the C.2 push, runs failed with zero jobs even
  with the previously successful workflow blob. A probe isolated the
  expression-based `concurrency` group as the construct GitHub now rejects for
  this repository; the workflow no longer defines it, so push and pull_request
  runs both execute. This is recorded rather than hidden.

## Limitations

- Not deployed. frp v0.72.0 is selected and configured in this document only;
  its binary/config were **not executed**, and the local proof uses the fixture
  relay. Do not describe the local proof as a real frp deployment or as frp
  security/route-expiry validation.
- The fixture relay is a test stand-in, not a hardened production relay: no
  rate limiting on streams, no TLS on the tunnel link (production frp has it),
  no multi-tenant management.
- Route expiry/rotation is demonstrated by the fixture and by teacher-issued
  capability expiry/revocation; a production ops procedure is still needed.
- 120-client evidence remains logical loopback clients, not physical devices;
  autosave workload timing is observed locally, not a performance guarantee.
- Teacher TLS provisioning depends on supplied files and a public endpoint
  (documented contract); the app does not run frpc.
- Visual acceptance remains deferred to the owner.
