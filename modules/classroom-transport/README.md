# uuu-class classroom-local transport foundation (C.1)

Classroom-local Socket.IO transport with an injected authority. Socket.IO
provides ordered delivery, retry and connection recovery; it does **not** provide
durable application commits. This module keeps that boundary explicit.

## Scope

- Teacher-local `createClassroomTransportServer({server, authority, limits})`.
- Student client `createClassroomTransportClient({endpoint, credentialStore, pendingStore, ...})`.
- Versioned Socket.IO envelopes for `classroom:join`, `classroom:command`,
  `classroom:sync`, `classroom:changed`.
- Opaque classroom/session/participant identities; no student IDs, roster
  matching, passwords or claimed roles over the socket.
- Durable acknowledgements only after the authority confirms a durable mutation
  commit. Read-only operations are distinguished.
- Bounded payloads, rate limits, ACK timeouts, authoritative receipt dedup,
  resume, revocation, session replacement and pending-operation reconciliation.
- Test-only durable authority fixture for restart/dedup regression tests.

This is **not** a teaching application, roster/attendance engine, eviction
policy, production database or P2P media module. Production durability belongs
to the teaching-domain authority.

## Install and test

```powershell
npm install
npm test
```

Dependencies are pinned: `socket.io@4.8.4` and `socket.io-client@4.8.4`, with a
committed lockfile.

## API

### Server

```js
import { createClassroomTransportServer } from "./src/transport.mjs";

const transport = createClassroomTransportServer({
  server,           // an explicitly supplied http.Server (tests only) or https.Server
  authority,        // injected authority with admitJoin/command/syncSession
  limits,           // optional overrides; see defaultLimits
  allowLoopbackHttp, // explicit test-only escape hatch for HTTP on loopback
});

transport.revokeSession(sessionId, reason, revision);
await transport.close();
```

Production requires HTTPS. Loopback HTTP is only accepted with
`allowLoopbackHttp: true` for tests.

### Client

```js
import { createClassroomTransportClient } from "./src/transport.mjs";

const client = createClassroomTransportClient({
  endpoint,        // http://127.0.0.1:PORT in tests, https://... in production
  credentialStore, // { getResumeCredential, setResumeCredential, clear }
  pendingStore,    // optional bounded Map-like adapter for uncertain mutations
  socketOptions,   // Node TLS options such as { ca, rejectUnauthorized }
});

client.connect();
await client.join({ classroomId, operationId, admissionId, studentId, name });
await client.command({ operation, args, operationId, expectedRevision });
await client.resync();
client.close();
```

After a disconnect, ordinary commands are refused until an explicit
`resumeAndSync()` completes authenticated resume and authoritative resync.

## Protocol

Version 1 event envelopes are documented in `schemas/transport-v1.json` and in
`docs/INTEGRATION.md`. Request IDs correlate attempts; operation IDs identify
logical mutations and enable authoritative dedup after a lost ACK. The authority
owns durable receipts; the transport no longer caches committed results.

## Security

- Production uses HTTPS and default Node TLS verification. The client refuses
  `rejectUnauthorized: false` for HTTPS endpoints.
- Loopback HTTP is test-only.
- Teacher commands stay in the privileged local process and are never exposed
  over a student socket.
- The student operation allowlist (`state`, `confirm`, `draft`, `submit`) is
  enforced by the transport before the authority is invoked.
- The renderer remains untrusted; networking lives in the main process.

## Evidence and limitations

See `docs/LIMITATIONS.md` and `evidence/README.md`. The 120 logical clients and
restart tests use an in-memory/temporary-file fixture authority; they are not
physical devices or a real classroom authority.
