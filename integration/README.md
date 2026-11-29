# C.1 product integration — A teaching authority + classroom transport

This branch connects the existing Phase A teaching application to the existing
C.1 classroom transport module. It reuses both implementations; it does not add a
second classroom domain, a new transport, RTC, discovery or campus media.

- Integration branch: `integration/a-c1-transport`
- A donor: `phase-a/local-teaching` at `1442672ab659264e15cf4bc921adbfe59ffd3520`
- C.1 donor: draft PR #3 at `f1277e2cb5b5657870621f017cd02c36febb8d5a`
  (`modules/classroom-transport/`, imported unchanged except the allowlist note
  below)
- Stacked draft PR targets `phase-a/local-teaching`, not `main`.

## Architecture

One authority, one store, two application processes:

```text
teacher process                                student process
┌───────────────────────────────┐              ┌──────────────────────────────┐
│ renderer (untrusted)          │              │ renderer (untrusted)         │
│   classroom.act(...) IPC      │              │   classroom.act(...) IPC     │
│ main.cjs → Gateway → Classroom│              │ main.cjs → student proxy     │
│   ▲ authority (single)        │              │   │                          │
│   └ integration/authority.mjs │              │   └ integration/student-client.mjs
│       ↕ transport contract     │  Socket.IO  │        ↕ transport client    │
│   modules/classroom-transport  │◀────────────▶│   modules/classroom-transport│
│   loopback HTTP(S) server      │   loopback   │   no local Classroom         │
└───────────────────────────────┘              └──────────────────────────────┘
```

- The teacher process owns `Classroom` (roster, admission, identity, sessions,
  exercises, attendance, drafts, submissions, removals, persistence) and
  `Gateway` (per-window session fencing and student view projection).
- `integration/authority.mjs` adapts that authority to the transport contract
  (`admitJoin`, `command`, `syncSession`, change/removal subscriptions). It
  never duplicates teaching state: every student view is produced by
  `Gateway.studentView` from the same `classroom.json` the teacher UI uses.
- `integration/teacher-host.mjs` attaches the transport server to a loopback
  HTTP server (tests) or an HTTPS server (production direction).
- `integration/student-client.mjs` exposes the same `classroom.act` IPC shape to
  the unchanged renderer, but forwards every operation over the transport. The
  student process creates **no** `Classroom`, roster or classroom file.
- The renderer contract is unchanged. The only UI addition is one teacher status
  segment showing the loopback endpoint and classroom code.

## Authority mapping

| A concept | Transport mapping |
| --- | --- |
| `Gateway.admit()` (extracted from the local join path) | `admitJoin`: known roster match, unknown claim, or opaque resume credential |
| `Classroom.act("draft"/"submit"/"confirm")` | `command`, bound server-side to the session identity; client-supplied `id`/`token` are discarded |
| `Classroom.act("state")` / `Gateway.studentView` | read-only `state` command and join/sync snapshots |
| `Classroom.act("present")` (full-room seat challenge) | `present` command; durable because the domain now saves the cleared challenge |
| `Classroom.act("activity")` (ephemeral save hints) | kept local in the student process; never durable authority state |
| domain removal events (`participant-removal`) | `subscribeRemovals` → `transport.revokeSession` (socket revoked and closed) |
| every durable save | monotonic `classroom.revision` + change notification |
| mutation receipt | stored in the same `classroom.json` write as the mutation, keyed by classroom + identity + operation ID |

Identity, admission capacity (120), unknown-record recovery, eviction and
history remain A's rules; the transport cannot grant or revoke seats itself.

## Reliability and security properties implemented

- **Durable mutation receipts.** `Classroom.act(op, args, { receiptKey, digest })`
  writes the receipt into the same atomic `tmp+fsync+rename` file write as the
  mutation. A retry with the same operation ID and payload returns the prior
  outcome without a second mutation; a different payload returns
  `OPERATION_CONFLICT`. Receipts are bounded (`maxReceipts`, default 2000).
- **Ack only after commit.** The authority returns `durableCommit: true` only
  after `Classroom.save()` completed. `state`/`activity` are `readOnly`.
- **Attempt vs logical operation.** `requestId` correlates attempts; the client
  generates a fresh `operationId` per logical mutation and reuses it for the
  transport's pending reconciliation. The pending queue is persisted in the
  student profile (bounded, default 64).
- **Session fencing.** Every command revalidates the classroom, session token
  and transport generation against the authority. A teacher release, classroom
  end or capacity eviction revokes the transport socket; the student process
  never silently re-admits a revoked session.
- **Reconnect.** A 30 s grace window (configurable) keeps a disconnected seat;
  reconnect retries with the same `admissionId`, so a lost join ACK does not
  create a second unknown record. After the grace, the seat is released and
  history is preserved.
- **Admission dedup.** Admission IDs are bounded (512, 10 min TTL); a retry with
  the same admission ID resolves to the same logical participant; a stale
  transport session is superseded only when disconnected or when the same
  admission ID retries.
- **Bounds.** Transport defaults (8 KiB join, 256 KiB command, 1 MiB socket
  buffer, 200 commands/s, 20 admissions/s, 10 s ACK) plus A's 200 KB answer and
  120-student limits.
- **TLS.** HTTPS is required for non-loopback; the client refuses
  `rejectUnauthorized: false`. Loopback HTTP is the explicit test path. Peer
  certificate trust for a real LAN deployment is not yet bootstrapped (see
  limitations).

## Deltas to the donor module

`modules/classroom-transport/src/transport.mjs` is imported as delivered, with
one integration delta: `ALLOWED_STUDENT_OPERATIONS` also permits `present`
(A's full-room seat confirmation, which the local teaching authority owns). No
teacher operation is added. The domain, gateway and renderer contract are
otherwise unchanged from the A candidate.

## Commands

```powershell
npm ci
npm test                                   # A unit tests + C.1 transport tests + integration tests
node desktop-transport-smoke.cjs           # two Electron processes over loopback (Windows CI)
node desktop-smoke.cjs                     # existing A desktop flow (unchanged)
node desktop-recovery-smoke.cjs
node desktop-review-smoke.cjs
node build-demo.cjs; node portable-smoke.cjs
```

Manual loopback run:

```powershell
# teacher (prints the loopback endpoint in the status line; the code is the classroom id)
npx electron . --user-data-dir=<teacher-profile> --transport-port=45871
# student application process (separate profile, separate process)
npx electron . --user-data-dir=<student-profile> --endpoint=http://127.0.0.1:45871 --classroom=<classroom-id>
```

## Validation status

- Local: `npm test` 80/80 (42 A unit + 26 classroom-transport module + 12 C.1
  integration), `npm audit` 0 vulnerabilities; logs in
  `evidence/c1-integration/`.
- Windows CI for the implementation head
  `3cc2a2234cec3b6a6df2fac8da54557ba252ced9`: run
  [46216521344](https://github.com/RXY712200/UUUClass/actions/runs/46216521344) —
  every functional step passed, including the two-process transport smoke and
  packaging. That run covered 79 tests; the presence-confirmation test was added
  afterwards. Head `9fb4769fa01858f1d4e46527d28359f67865e528` ran 80 tests in
  [46216973002](https://github.com/RXY712200/UUUClass/actions/runs/46216973002)
  with the same functional steps passing. The deferred native-pixel step still
  fails `UnknownVizError` and is non-gating. Exact per-head results are recorded
  in `evidence/c1-integration/ci-run.txt`.
- Desktop flows execute in Windows CI because Electron cannot start in this
  implementation window (minimal non-repository app crashes `0xc0000005` before
  `app.whenReady`).

## C.2 server-route join

`docs/C2-JOIN.md` documents the C.2 secure join path: a teacher-generated join
bundle with pinned teacher certificate, an outbound reverse-tunnel relay
topology (production selection: frp v0.72.0, Apache-2.0, not deployed), and the
C.2 authority/retention/ownership fixes. The local proof uses
`integration/relay-fixture.mjs` as a stand-in for the frp data path.

Manual relay proof (fixture):

```powershell
node --test c2-join.test.mjs
node desktop-transport-smoke.cjs
```

## Known limitations and next questions

- This is a functional C.1 integration, not a deployment. Production needs
  HTTPS certificate provisioning and a trust bootstrap for a reachable LAN
  address, plus a usable join/discovery path (C.2 server-route join; no mDNS or
  campus scan was added).
- The teacher UI shows the loopback endpoint; a real deployment must bind a
  reachable address and serve TLS. No public listener, firewall change, cloud or
  VPS action is part of this branch.
- Admissions are held in memory (bounded). A teacher-process restart requires a
  fresh join, matching A's existing restart semantics; mutation receipts are
  durable.
- Activity hints (`pendingSave`/`submitting`) remain local to the student
  process; the authority still protects seats through the 5-minute inactivity
  rule and real draft/submit commands.
- The 120-client test uses 120 logical Socket.IO clients over loopback, not
  physical devices, and reports only observed timings.
- Media is not part of C.1; the `participantId` in the authority mapping is the
  opaque identity a later media adapter can use.
- Visual/native-pixel acceptance remains deferred to the owner; no screenshots
  were generated or judged here.
- The notices inventory lists the two direct Socket.IO packages; regenerating
  the complete transitive inventory remains part of release work (D.5).
