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
# optionally: allowPorts = [{ start = 40000, end = 40999 }]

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
  `ADMISSION_CONFLICT`.
- Session ownership is bound to the transport socket; a replaced or late socket
  cannot command, sync or release the live session.
- Mutation receipts are checked before the revision gate, stored with the
  mutation in the same atomic save, bounded per identity and globally with an
  explicit retry horizon, and fail closed (`COMMIT_UNCONFIRMED`) when the
  retention bound would evict retryable entries.
- Every physical reconnect gets a new connection epoch; late acknowledgements
  from an old connection are rejected, and resync cannot report `ready` against
  a stale connection.
- Client pending/credential stores are scoped by endpoint + teacher fingerprint +
  classroom, never silently evict unconfirmed work, and preserve corrupt files
  instead of resetting silently.
- Deterministic operation IDs make a renderer retry of the same logical payload
  reuse the same logical operation after reconnects and restarts.
- Remote save hints (`pendingSave`/`submitting`) ride the bounded read-only state
  poll so seat protection matches local A behavior; they are not attendance.
- TLS overrides are refused (`rejectUnauthorized:false` at any nesting level,
  custom `checkServerIdentity`).

## Validation status

- Local: `npm test` 89/89 (42 A unit + 26 transport module + 12 C.1 + 9 C.2),
  `npm audit` 0 vulnerabilities; logs in `evidence/c2-join/`.
- Windows CI for head `46dd21418aa2c4f77319d56885aa39713bb824bf`: run
  [46220188760](https://github.com/RXY712200/UUUClass/actions/runs/46220188760) —
  all functional steps passed, including the relay-based two-process smoke
  (`studentJoinedThroughRelay`, `wrongTeacherIdentityRefused`,
  `teacherRevocationFencesStudent`) and packaging. The deferred native-pixel
  step still fails `UnknownVizError` and is non-gating.
- CI infrastructure note: after the C.2 push, runs failed with zero jobs even
  with the previously successful workflow blob. A probe isolated the
  expression-based `concurrency` group as the construct GitHub now rejects for
  this repository; the workflow no longer defines it, so push and pull_request
  runs both execute. This is recorded rather than hidden.

## Limitations

- Not deployed. frp is selected and configured in this document only; the local
  proof uses the fixture relay.
- The fixture relay is a test stand-in, not a hardened production relay: no
  rate limiting on streams, no TLS on the tunnel link (production frp has it),
  no multi-tenant management.
- Route expiry/rotation is demonstrated by the fixture and bundle expiry; a
  production ops procedure is still needed.
- 120-client evidence remains logical loopback clients, not physical devices.
- Visual acceptance remains deferred to the owner.
