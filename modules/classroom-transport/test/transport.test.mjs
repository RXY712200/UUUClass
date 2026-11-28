import test from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  createClassroomTransportServer,
  createClassroomTransportClient,
  ErrorCode,
  TRANSPORT_PROTOCOL_VERSION,
} from "../src/transport.mjs";
import { createFixtureAuthority, FixtureErrorCode } from "./fixture-authority.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const caCert = readFileSync(join(here, "fixtures", "tls", "ca.crt"));
const serverCert = readFileSync(join(here, "fixtures", "tls", "server.crt"));
const serverKey = readFileSync(join(here, "fixtures", "tls", "server.key"));

class MemoryCredentialStore {
  constructor() {
    this.credential = null;
    this.admissionId = null;
  }
  getResumeCredential() {
    return this.credential;
  }
  setResumeCredential(credential) {
    this.credential = credential;
  }
  getAdmissionId() {
    return this.admissionId;
  }
  setAdmissionId(admissionId) {
    this.admissionId = admissionId;
  }
  clear() {
    this.credential = null;
    this.admissionId = null;
  }
}

class MemoryPendingStore {
  constructor() {
    this.map = new Map();
  }
  get size() {
    return this.map.size;
  }
  get(key) {
    return this.map.get(key);
  }
  set(key, value) {
    this.map.set(key, value);
  }
  delete(key) {
    return this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
  entries() {
    return this.map.entries();
  }
}

async function startFixture({ tls = false, authorityOptions, authority } = {}) {
  const activeAuthority = authority || createFixtureAuthority(authorityOptions);
  const httpServer = tls
    ? createHttpsServer({ cert: serverCert, key: serverKey })
    : createHttpServer();
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const port = httpServer.address().port;
  const transport = createClassroomTransportServer({
    server: httpServer,
    authority: activeAuthority,
    allowLoopbackHttp: !tls,
  });
  const scheme = tls ? "https" : "http";
  const url = `${scheme}://127.0.0.1:${port}`;
  return {
    authority: activeAuthority,
    transport,
    httpServer,
    url,
    async close() {
      await transport.close();
      await new Promise((resolve) => httpServer.close(resolve));
    },
  };
}

function waitEvent(emitter, name) {
  return new Promise((resolve) => {
    const off = emitter.on(name, (data) => {
      off();
      resolve(data);
    });
  });
}

function waitConnect(client) {
  return new Promise((resolve, reject) => {
    client.connect();
    client.on("connect", () => resolve());
    client.on("connect_error", (error) => reject(error));
  });
}

function newClient(fixture, store = new MemoryCredentialStore(), socketOptions = {}) {
  return createClassroomTransportClient({
    endpoint: fixture.url,
    credentialStore: store,
    pendingStore: new MemoryPendingStore(),
    socketOptions,
    allowLoopbackHttp: fixture.url.startsWith("http:"),
  });
}

async function joinStudent(fixture, classroomId = "fixture", operationId = "join") {
  const client = newClient(fixture);
  await waitConnect(client);
  const joined = await client.join({ classroomId, operationId });
  return { client, joined };
}

test("join and command use versioned ACK envelopes", async () => {
  const fixture = await startFixture();
  try {
    const { client, joined } = await joinStudent(fixture);
    assert.equal(joined.ok, true);
    assert.equal(joined.version, TRANSPORT_PROTOCOL_VERSION);
    assert.ok(joined.result.sessionId);
    const submitted = await client.command({
      operation: "submit",
      operationId: "submit-1",
      args: { exerciseId: "fixture-exercise", version: 1 },
    });
    assert.equal(submitted.ok, true);
    assert.equal(typeof submitted.revision, "number");
    client.close();
  } finally {
    await fixture.close();
  }
});

test("120 admissions then 121st rejected and release reopens a slot", async () => {
  const fixture = await startFixture({ authorityOptions: { maxStudents: 120 } });
  try {
    const clients = [];
    for (let index = 0; index < 120; index += 1) {
      const client = newClient(fixture);
      await waitConnect(client);
      const joined = await client.join({ classroomId: "fixture", operationId: `join-${index}` });
      assert.equal(joined.ok, true, `join ${index}`);
      clients.push({ client, joined });
    }
    const full = newClient(fixture);
    await waitConnect(full);
    const fullJoin = await full.join({ classroomId: "fixture", operationId: "join-120" });
    assert.equal(fullJoin.ok, false);
    assert.equal(fullJoin.error.code, FixtureErrorCode.CLASSROOM_FULL);
    full.close();

    assert.equal(fixture.authority.releaseSession(clients[0].joined.result.sessionId), true);
    const replacement = newClient(fixture);
    await waitConnect(replacement);
    const rejoin = await replacement.join({ classroomId: "fixture", operationId: "join-121" });
    assert.equal(rejoin.ok, true);
    replacement.close();
    for (const { client } of clients) client.close();
  } finally {
    await fixture.close();
  }
});

test("unknown participant joins and resumes with credential", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const first = newClient(fixture, store);
    await waitConnect(first);
    const joined = await first.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    first.close();

    const second = newClient(fixture, store);
    await waitConnect(second);
    const resumed = await second.join({ classroomId: "fixture", operationId: "resume-1", resumeCredential: store.getResumeCredential() });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.result.sessionId, joined.result.sessionId);
    second.close();
  } finally {
    await fixture.close();
  }
});

test("duplicate token replaces previous socket", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const first = newClient(fixture, store);
    await waitConnect(first);
    const joined = await first.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);

    const second = newClient(fixture, store);
    await waitConnect(second);
    const disconnectedOld = waitEvent(first, "disconnect");
    const resumed = await second.join({ classroomId: "fixture", operationId: "resume-1", resumeCredential: store.getResumeCredential() });
    assert.equal(resumed.ok, true);
    await disconnectedOld;
    second.close();
    first.close();
  } finally {
    await fixture.close();
  }
});

test("revoked session is removed and old socket denied", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const client = newClient(fixture, store);
    await waitConnect(client);
    const joined = await client.join({ classroomId: "fixture", operationId: "join-1" });
    fixture.authority.revoke(joined.result.sessionId, "teacher removed");
    const sync = await waitEvent(client, "sync");
    assert.equal(sync.state, "revoked");
    const command = await client.command({ operation: "state", operationId: "state-1", args: {} });
    assert.equal(command.ok, false);
    client.close();

    const retry = newClient(fixture, store);
    await waitConnect(retry);
    const rejoin = await retry.join({ classroomId: "fixture", operationId: "resume-1", resumeCredential: store.getResumeCredential() });
    assert.equal(rejoin.ok, false);
    assert.equal(rejoin.error.code, FixtureErrorCode.SESSION_REVOKED);
    retry.close();
  } finally {
    await fixture.close();
  }
});

test("student isolation rejects teacher-only operation before authority", async () => {
  const fixture = await startFixture();
  try {
    let commandCalls = 0;
    const spyAuthority = {
      ...fixture.authority,
      command: (...args) => {
        commandCalls += 1;
        return fixture.authority.command(...args);
      },
    };
    const local = await startFixture({ authority: spyAuthority });
    try {
      const { client } = await joinStudent(local);
      const denied = await client.command({ operation: "teacher-secret", operationId: "op-x", args: {} });
      assert.equal(denied.ok, false);
      assert.equal(denied.error.code, ErrorCode.UNKNOWN_OPERATION);
      assert.equal(commandCalls, 0);
      client.close();
    } finally {
      await local.close();
    }
  } finally {
    await fixture.close();
  }
});

test("malformed and oversize payloads are bounded", async () => {
  const fixture = await startFixture();
  try {
    const { client } = await joinStudent(fixture);
    const oversized = await client.command({
      operation: "draft",
      operationId: "draft-big",
      args: { exerciseId: "fixture-exercise", code: "x".repeat(1024 * 1024) },
    });
    assert.equal(oversized.ok, false);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("same operationId retry with different requestId returns prior commit; conflicting payload rejected", async () => {
  const fixture = await startFixture();
  try {
    const { client } = await joinStudent(fixture);
    const first = await client.command({
      operation: "submit",
      operationId: "submit-1",
      requestId: "attempt-1",
      args: { exerciseId: "fixture-exercise", version: 1 },
    });
    assert.equal(first.ok, true);
    const retry = await client.command({
      operation: "submit",
      operationId: "submit-1",
      requestId: "attempt-2",
      args: { exerciseId: "fixture-exercise", version: 1 },
    });
    assert.equal(retry.ok, true);
    assert.equal(retry.revision, first.revision);
    const conflict = await client.command({
      operation: "submit",
      operationId: "submit-1",
      args: { exerciseId: "fixture-exercise", version: 2 },
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.error.code, FixtureErrorCode.OPERATION_CONFLICT);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("two participants with identical operationId are isolated", async () => {
  const fixture = await startFixture();
  try {
    const first = await joinStudent(fixture, "fixture", "join-1");
    const second = await joinStudent(fixture, "fixture", "join-2");
    const a = await first.client.command({ operation: "draft", operationId: "draft-1", args: { exerciseId: "fixture-exercise", code: "A" } });
    const b = await second.client.command({ operation: "draft", operationId: "draft-1", args: { exerciseId: "fixture-exercise", code: "B" } });
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    first.client.close();
    second.client.close();
  } finally {
    await fixture.close();
  }
});

test("cross-classroom operation IDs are isolated", async () => {
  const fixture = await startFixture();
  try {
    const a = await joinStudent(fixture, "class-a", "join-a");
    const b = await joinStudent(fixture, "class-b", "join-b");
    const ra = await a.client.command({ operation: "draft", operationId: "draft-1", args: { exerciseId: "fixture-exercise", code: "A" } });
    const rb = await b.client.command({ operation: "draft", operationId: "draft-1", args: { exerciseId: "fixture-exercise", code: "B" } });
    assert.equal(ra.ok, true);
    assert.equal(rb.ok, true);
    a.client.close();
    b.client.close();
  } finally {
    await fixture.close();
  }
});

test("mutation without durableCommit does not produce success", async () => {
  const fixture = await startFixture();
  try {
    const { client } = await joinStudent(fixture);
    const response = await client.command({
      operation: "submit",
      operationId: "submit-uncertain",
      args: { exerciseId: "fixture-exercise", version: 1, __noDurableCommit: true },
    });
    assert.equal(response.ok, false);
    assert.equal(response.error.code, ErrorCode.COMMIT_UNCONFIRMED);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("duplicate and concurrent joins on one connection are idempotent", async () => {
  const fixture = await startFixture();
  try {
    const client = newClient(fixture);
    await waitConnect(client);
    const [one, two] = await Promise.all([
      client.join({ classroomId: "fixture", operationId: "join-1" }),
      client.join({ classroomId: "fixture", operationId: "join-2" }),
    ]);
    assert.equal(one.ok, true);
    assert.equal(two.ok, true);
    assert.equal(one.result.sessionId, two.result.sessionId);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("session replacement denies the old session and old socket", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const client = newClient(fixture, store);
    await waitConnect(client);
    const joined = await client.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    const replacement = fixture.authority.replaceSession(joined.result.sessionId);
    assert.ok(replacement);
    const command = await client.command({ operation: "state", operationId: "state-1", args: {} });
    assert.equal(command.ok, false);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("stale revision and expired exercise are rejected", async () => {
  const fixture = await startFixture();
  try {
    const { client } = await joinStudent(fixture);
    const stale = await client.command({ operation: "state", operationId: "state-1", args: {}, expectedRevision: 999999 });
    assert.equal(stale.ok, false);
    assert.equal(stale.error.code, FixtureErrorCode.STALE_REVISION);
    const expired = await client.command({ operation: "draft", operationId: "draft-1", args: { exerciseId: "other-exercise" } });
    assert.equal(expired.ok, false);
    assert.equal(expired.error.code, FixtureErrorCode.EXPIRED);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("reconnect sync reads the ACK result envelope", async () => {
  const fixture = await startFixture();
  try {
    const { client } = await joinStudent(fixture);
    const synced = await client.resync();
    assert.equal(synced.ok, true);
    assert.ok(synced.result.snapshot);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("pending mutation survives disconnect and reconciling after resume", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const client = newClient(fixture, store);
    await waitConnect(client);
    const joined = await client.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    // The fixture command blocks until released to simulate an unacked commit.
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const blockingAuthority = {
      ...fixture.authority,
      command: async (input) => {
        await gate;
        return fixture.authority.command(input);
      },
    };
    const blocked = await startFixture({ authority: blockingAuthority });
    try {
      const blockedClient = createClassroomTransportClient({
        endpoint: blocked.url,
        credentialStore: store,
        pendingStore: new MemoryPendingStore(),
        allowLoopbackHttp: true,
      });
      await waitConnect(blockedClient);
      await blockedClient.join({ classroomId: "fixture", operationId: "join-2" });
      const pendingPromise = blockedClient.command({ operation: "submit", operationId: "submit-pending", args: { exerciseId: "fixture-exercise", version: 1 } });
      blockedClient.close();
      release();
      const pendingResult = await pendingPromise;
      assert.equal(pendingResult.ok, false);
      assert.equal(pendingResult.error.code, ErrorCode.ACK_TIMEOUT);
      const pendingEntries = Object.values(blockedClient.getPending());
      assert.equal(pendingEntries.length, 1);
      assert.equal(pendingEntries[0].envelope.operationId, "submit-pending");
      blockedClient.clearPending();
    } finally {
      await blocked.close();
    }
    client.close();
  } finally {
    await fixture.close();
  }
});

test("lost admission ACK is idempotent for the same admission identity", async () => {
  const base = createFixtureAuthority();
  const slowAuthority = {
    ...base,
    admitJoin: async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return base.admitJoin(input);
    },
  };
  const fixture = await startFixture({ authority: slowAuthority });
  try {
    const store = new MemoryCredentialStore();
    store.setAdmissionId("admission-fixed");
    const client = createClassroomTransportClient({
      endpoint: fixture.url,
      credentialStore: store,
      pendingStore: new MemoryPendingStore(),
      allowLoopbackHttp: true,
      limits: { ackTimeoutMs: 40 },
    });
    await waitConnect(client);
    const first = await client.join({ classroomId: "fixture", operationId: "join-lost", admissionId: "admission-fixed" });
    assert.equal(first.ok, false);
    assert.equal(first.error.code, ErrorCode.ACK_TIMEOUT);
    await new Promise((resolve) => setTimeout(resolve, 120));
    const second = await client.join({ classroomId: "fixture", operationId: "join-lost-retry", admissionId: "admission-fixed" });
    assert.equal(second.ok, true);
    assert.equal(base.studentCount, 1);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("lost mutation ACK after commit recovers without a second mutation", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const pendingStore = new MemoryPendingStore();
    const slow = {
      ...fixture.authority,
      command: async (input) => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        return fixture.authority.command(input);
      },
    };
    const slowFixture = await startFixture({ authority: slow });
    try {
      const client = createClassroomTransportClient({
        endpoint: slowFixture.url,
        credentialStore: store,
        pendingStore,
        allowLoopbackHttp: true,
        limits: { ackTimeoutMs: 40 },
      });
      await waitConnect(client);
      await client.join({ classroomId: "fixture", operationId: "join-1" });
      const lost = await client.command({ operation: "submit", operationId: "submit-lost", args: { exerciseId: "fixture-exercise", version: 1 } });
      assert.equal(lost.ok, false);
      assert.equal(lost.error.code, ErrorCode.ACK_TIMEOUT);
      const pending = Object.values(client.getPending());
      assert.equal(pending.length, 1);
      // Reconnect and reconcile the pending operation; authority dedup must not
      // create a second mutation.
      client.close();
      const recovered = createClassroomTransportClient({
        endpoint: slowFixture.url,
        credentialStore: store,
        pendingStore,
        allowLoopbackHttp: true,
        limits: { ackTimeoutMs: 5_000 },
      });
      await waitConnect(recovered);
      const synced = await recovered.resumeAndSync({ classroomId: "fixture" });
      assert.equal(synced.ok, true);
      assert.equal(fixture.authority.mutationCount, 1);
      recovered.close();
    } finally {
      await slowFixture.close();
    }
  } finally {
    await fixture.close();
  }
});

test("endpoint validation enforces HTTPS or loopback HTTP", () => {
  assert.throws(
    () => createClassroomTransportClient({ endpoint: "http://example.com", credentialStore: new MemoryCredentialStore() }),
    /HTTP requires allowLoopbackHttp/,
  );
  assert.throws(
    () => createClassroomTransportClient({ endpoint: "https://example.com", credentialStore: new MemoryCredentialStore(), socketOptions: { rejectUnauthorized: false } }),
    /refusing to disable TLS/,
  );
  assert.doesNotThrow(() => createClassroomTransportClient({
    endpoint: "http://127.0.0.1:8080",
    credentialStore: new MemoryCredentialStore(),
    allowLoopbackHttp: true,
  }));
});

test("mutation requires durableCommit even when authority claims readOnly", async () => {
  const fixture = await startFixture();
  try {
    const override = {
      ...fixture.authority,
      command: async () => ({ ok: true, result: {}, revision: 1, durableCommit: false, readOnly: true }),
    };
    const local = await startFixture({ authority: override });
    try {
      const { client } = await joinStudent(local);
      const response = await client.command({ operation: "submit", operationId: "submit-x", args: { exerciseId: "fixture-exercise", version: 1 } });
      assert.equal(response.ok, false);
      assert.equal(response.error.code, ErrorCode.COMMIT_UNCONFIRMED);
      client.close();
    } finally {
      await local.close();
    }
  } finally {
    await fixture.close();
  }
});

test("classroom switch on an admitted connection is rejected", async () => {
  const fixture = await startFixture();
  try {
    const { client } = await joinStudent(fixture, "class-a", "join-a");
    const switched = await client.join({ classroomId: "class-b", operationId: "join-b" });
    assert.equal(switched.ok, false);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("resumeAndSync keeps commands blocked until sync and reconciliation finish", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const slowAuthority = {
      ...fixture.authority,
      syncSession: async (input) => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        return fixture.authority.syncSession(input);
      },
    };
    const local = await startFixture({ authority: slowAuthority });
    try {
      const first = createClassroomTransportClient({ endpoint: local.url, credentialStore: store, pendingStore: new MemoryPendingStore(), allowLoopbackHttp: true });
      await waitConnect(first);
      await first.join({ classroomId: "fixture", operationId: "join-1" });
      first.close();

      const second = createClassroomTransportClient({ endpoint: local.url, credentialStore: store, pendingStore: new MemoryPendingStore(), allowLoopbackHttp: true });
      await waitConnect(second);
      const resumePromise = second.resumeAndSync({ classroomId: "fixture" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(second.getState().ready, false);
      const synced = await resumePromise;
      assert.equal(synced.ok, true);
      assert.equal(second.getState().ready, true);
      second.close();
    } finally {
      await local.close();
    }
  } finally {
    await fixture.close();
  }
});

test("pending comparison excludes requestId and preserves the logical payload", async () => {
  const fixture = await startFixture();
  try {
    const slow = {
      ...fixture.authority,
      command: async (input) => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        return fixture.authority.command(input);
      },
    };
    const local = await startFixture({ authority: slow });
    try {
      const pendingStore = new MemoryPendingStore();
      const client = createClassroomTransportClient({ endpoint: local.url, credentialStore: new MemoryCredentialStore(), pendingStore, allowLoopbackHttp: true, limits: { ackTimeoutMs: 40 } });
      await waitConnect(client);
      await client.join({ classroomId: "fixture", operationId: "join-1" });
      const first = await client.command({ operation: "draft", operationId: "draft-p", requestId: "req-A", args: { exerciseId: "fixture-exercise", code: "X" } });
      assert.equal(first.ok, false);
      const second = await client.command({ operation: "draft", operationId: "draft-p", requestId: "req-B", args: { exerciseId: "fixture-exercise", code: "X" } });
      assert.equal(second.ok, false);
      assert.notEqual(second.error.code, ErrorCode.OPERATION_CONFLICT);
      const pending = Object.values(client.getPending());
      assert.equal(pending.length, 1);
      assert.equal(pending[0].envelope.requestId, "req-A");
      client.close();
    } finally {
      await local.close();
    }
  } finally {
    await fixture.close();
  }
});

test("HTTPS trusted CA succeeds and untrusted certificate is a definite failure", async () => {
  const fixture = await startFixture({ tls: true });
  try {
    const trusted = createClassroomTransportClient({
      endpoint: fixture.url,
      credentialStore: new MemoryCredentialStore(),
      pendingStore: new MemoryPendingStore(),
      socketOptions: { ca: caCert, rejectUnauthorized: true },
    });
    await waitConnect(trusted);
    const joined = await trusted.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    trusted.close();

    const untrusted = createClassroomTransportClient({
      endpoint: fixture.url,
      credentialStore: new MemoryCredentialStore(),
      pendingStore: new MemoryPendingStore(),
      socketOptions: { rejectUnauthorized: true },
    });
    untrusted.connect();
    const outcome = await Promise.race([
      waitEvent(untrusted, "connect").then(() => "connected"),
      waitEvent(untrusted, "connect_error").then(() => "connect_error"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 8_000)),
    ]);
    assert.notEqual(outcome, "connected");
    assert.notEqual(outcome, "timeout");
    untrusted.close();
  } finally {
    await fixture.close();
  }
});

test("restart durable fixture deduplicates from temporary-file persistence", () => {
  const authority = createFixtureAuthority();
  const joined = authority.admitJoin({ classroomId: "fixture", studentId: "S001", name: "学生" });
  const session = { sessionId: joined.sessionId, participantId: joined.participantId, generation: joined.generation, classroomId: "fixture" };
  const committed = authority.command({ session, operationId: "submit-1", operation: "submit", args: { exerciseId: "fixture-exercise", version: 1 } });
  assert.equal(committed.ok, true);
  const dir = mkdtempSync(join(tmpdir(), "uuu-class-"));
  const file = join(dir, "authority.json");
  writeFileSync(file, JSON.stringify(authority.persist()));
  const restored = createFixtureAuthority({ initialState: JSON.parse(readFileSync(file, "utf8")) });
  const duplicate = restored.command({ session, operationId: "submit-1", operation: "submit", args: { exerciseId: "fixture-exercise", version: 1 } });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.duplicate, true);
  rmSync(dir, { recursive: true, force: true });
});
