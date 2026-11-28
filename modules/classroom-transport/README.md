# UUUCLASS classroom-local transport foundation (C.1)

Classroom-local Socket.IO transport with an injected authority. Socket.IO
provides ordered delivery, retry and connection recovery; it does **not** provide
durable application commits. This module keeps that boundary explicit.

## Scope

- Teacher-local `createClassroomTransportServer({server, authority, limits})`.
- Student client `createClassroomTransportClient({endpoint, credentialStore, ...})`.
- Versioned NDJSON-like Socket.IO envelopes for `classroom:join`,
  `classroom:command`, `classroom:sync`, `classroom:changed`.
- Opaque classroom/session/participant identities; no student IDs, roster
  matching, passwords or claimed roles over the socket.
- Bounded payloads, rate limits, ACK timeouts, receipt dedup, resume and
  revocation.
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
  server,     // an explicitly supplied http.Server or https.Server
  authority,  // injected authority with admitJoin/command/syncSession
  limits,     // optional overrides; see defaultLimits
});

transport.revokeSession(sessionId, reason, revision);
await transport.close();
```

The authority interface is documented in `docs/INTEGRATION.md`.

### Client

```js
import { createClassroomTransportClient } from "./src/transport.mjs";

const client = createClassroomTransportClient({
  endpoint,       // e.g. "http://127.0.0.1:PORT" or "https://..."
  credentialStore, // { getResumeCredential, setResumeCredential, clear }
  socketOptions,  // Node TLS options such as { ca, rejectUnauthorized }
});

client.connect();
await client.join({ classroomId, operationId, resumeCredential });
await client.command({ operation, args, operationId, expectedRevision });
await client.resync();
client.close();
```

## Protocol

Version 1 envelopes are documented in `schemas/transport-v1.json` and in
`docs/INTEGRATION.md`. Request IDs correlate attempts; operation IDs identify
logical mutations and enable authoritative dedup after a lost ACK.

## Security

- Production uses an HTTPS server and default Node TLS verification. Do not set
  `rejectUnauthorized: false` in production.
- Loopback HTTP is only for tests.
- Teacher commands stay in the privileged local process and are never exposed
  over a student socket.
- The renderer remains untrusted; networking lives in the main process.

## Evidence and limitations

See `docs/LIMITATIONS.md` and `evidence/README.md`. The 120 logical clients and
restart tests use an in-memory fixture authority; they are not physical devices
or a real classroom authority.
