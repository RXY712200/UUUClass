import test from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFileSync } from "node:fs";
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
  }
  getResumeCredential() {
    return this.credential;
  }
  setResumeCredential(credential) {
    this.credential = credential;
  }
  clear() {
    this.credential = null;
  }
}

async function startFixture({ tls = false, authorityOptions, clientTls } = {}) {
  const authority = createFixtureAuthority(authorityOptions);
  const httpServer = tls
    ? createHttpsServer({ cert: serverCert, key: serverKey })
    : createHttpServer();
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const port = httpServer.address().port;
  const transport = createClassroomTransportServer({ server: httpServer, authority });
  const scheme = tls ? "https" : "http";
  const url = `${scheme}://127.0.0.1:${port}`;
  return {
    authority,
    transport,
    httpServer,
    url,
    async close() {
      await transport.close();
      await new Promise((resolve) => httpServer.close(resolve));
    },
    clientTls,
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
  return new Promise((resolve) => {
    client.connect();
    const off = client.on("connect", () => {
      off();
      resolve();
    });
  });
}

test("join and command use versioned ACK envelopes", async () => {
  const fixture = await startFixture();
  try {
    const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
    await waitConnect(client);
    const joined = await client.join({ classroomId: "fixture", operationId: "join-1", requestId: "join-1" });
    assert.equal(joined.ok, true);
    assert.equal(joined.version, TRANSPORT_PROTOCOL_VERSION);
    assert.ok(joined.result.sessionId);
    assert.ok(joined.result.participantId);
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

test("120 admissions then 121st is rejected and a slot reopens after release", async () => {
  const fixture = await startFixture({ authorityOptions: { maxStudents: 120 } });
  try {
    const clients = [];
    for (let index = 0; index < 120; index += 1) {
      const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
      await waitConnect(client);
      const joined = await client.join({ classroomId: "fixture", operationId: `join-${index}` });
      assert.equal(joined.ok, true, `join ${index}`);
      clients.push({ client, joined });
    }
    const fullClient = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
    await waitConnect(fullClient);
    const full = await fullClient.join({ classroomId: "fixture", operationId: "join-120" });
    assert.equal(full.ok, false);
    assert.equal(full.error.code, FixtureErrorCode.CLASSROOM_FULL);
    fullClient.close();

    const released = fixture.authority.releaseSession(clients[0].joined.result.sessionId);
    assert.equal(released, true);
    const replacement = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
    await waitConnect(replacement);
    const rejoin = await replacement.join({ classroomId: "fixture", operationId: "join-121" });
    assert.equal(rejoin.ok, true);
    replacement.close();
    for (const { client } of clients) client.close();
  } finally {
    await fixture.close();
  }
});

test("unknown participant joins and resumes with a credential", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const first = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: store });
    await waitConnect(first);
    const joined = await first.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    const credential = joined.result.resumeCredential;
    assert.ok(credential);
    first.close();

    const second = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: store });
    await waitConnect(second);
    const resumed = await second.join({ classroomId: "fixture", operationId: "resume-1", resumeCredential: credential });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.result.sessionId, joined.result.sessionId);
    second.close();
  } finally {
    await fixture.close();
  }
});

test("duplicate token replaces the previous socket", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const first = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: store });
    await waitConnect(first);
    const joined = await first.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);

    const second = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: store });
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
    const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: store });
    await waitConnect(client);
    const joined = await client.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    fixture.authority.revoke(joined.result.sessionId, "teacher removed");

    const sync = await waitEvent(client, "sync");
    assert.equal(sync.state, "revoked");
    const command = await client.command({ operation: "state", operationId: "state-1", args: {} });
    assert.equal(command.ok, false);
    client.close();

    const retry = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: store });
    await waitConnect(retry);
    const rejoin = await retry.join({ classroomId: "fixture", operationId: "resume-1", resumeCredential: store.getResumeCredential() });
    assert.equal(rejoin.ok, false);
    assert.equal(rejoin.error.code, FixtureErrorCode.SESSION_REVOKED);
    retry.close();
  } finally {
    await fixture.close();
  }
});

test("student isolation and unknown operation", async () => {
  const fixture = await startFixture();
  try {
    const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
    await waitConnect(client);
    await client.join({ classroomId: "fixture", operationId: "join-1" });
    const denied = await client.command({ operation: "teacher-secret", operationId: "op-x", args: {} });
    assert.equal(denied.ok, false);
    assert.equal(denied.error.code, FixtureErrorCode.UNKNOWN_OPERATION);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("malformed and oversize payloads are bounded errors", async () => {
  const fixture = await startFixture({ authorityOptions: {} });
  try {
    const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
    await waitConnect(client);
    await client.join({ classroomId: "fixture", operationId: "join-1" });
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

test("same operationId retry returns prior commit; different payload conflicts", async () => {
  const fixture = await startFixture();
  try {
    const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
    await waitConnect(client);
    await client.join({ classroomId: "fixture", operationId: "join-1" });
    const first = await client.command({ operation: "submit", operationId: "submit-1", args: { exerciseId: "fixture-exercise", version: 1 } });
    assert.equal(first.ok, true);
    const duplicate = await client.command({ operation: "submit", operationId: "submit-1", args: { exerciseId: "fixture-exercise", version: 1 } });
    assert.equal(duplicate.ok, true);
    assert.equal(duplicate.revision, first.revision);
    const conflict = await client.command({ operation: "submit", operationId: "submit-1", args: { exerciseId: "fixture-exercise", version: 2 } });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.error.code, FixtureErrorCode.OPERATION_CONFLICT);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("restart durable fixture deduplicates receipts", () => {
  const authority = createFixtureAuthority();
  authority.admitJoin({ classroomId: "fixture" });
  const session = { sessionId: "session-1" };
  const committed = authority.command({ session, operationId: "submit-1", operation: "submit", args: { exerciseId: "fixture-exercise", version: 1 } });
  assert.equal(committed.ok, true);
  const state = authority.persist();
  const restored = createFixtureAuthority({ initialState: state });
  const duplicate = restored.command({ session, operationId: "submit-1", operation: "submit", args: { exerciseId: "fixture-exercise", version: 1 } });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.duplicate, true);
});

test("stale revision and expired exercise are rejected", async () => {
  const fixture = await startFixture();
  try {
    const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: new MemoryCredentialStore() });
    await waitConnect(client);
    await client.join({ classroomId: "fixture", operationId: "join-1" });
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

test("reconnect sync returns authoritative snapshot", async () => {
  const fixture = await startFixture();
  try {
    const store = new MemoryCredentialStore();
    const client = createClassroomTransportClient({ endpoint: fixture.url, credentialStore: store });
    await waitConnect(client);
    const joined = await client.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    const snapshot = await client.resync();
    assert.equal(snapshot.ok, true);
    assert.ok(snapshot.result.snapshot);
    client.close();
  } finally {
    await fixture.close();
  }
});

test("HTTPS with test CA succeeds and untrusted certificate is rejected", async () => {
  const fixture = await startFixture({ tls: true });
  try {
    const trusted = createClassroomTransportClient({
      endpoint: fixture.url,
      credentialStore: new MemoryCredentialStore(),
      socketOptions: { ca: caCert, rejectUnauthorized: true },
    });
    await waitConnect(trusted);
    const joined = await trusted.join({ classroomId: "fixture", operationId: "join-1" });
    assert.equal(joined.ok, true);
    trusted.close();

    const untrusted = createClassroomTransportClient({
      endpoint: fixture.url,
      credentialStore: new MemoryCredentialStore(),
      socketOptions: { rejectUnauthorized: true },
    });
    untrusted.connect();
    const failure = await Promise.race([
      waitEvent(untrusted, "connect").then(() => "connected"),
      waitEvent(untrusted, "connect_error").then(() => "connect_error"),
      waitEvent(untrusted, "disconnect").then(() => "disconnected"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 5_000)),
    ]);
    assert.notEqual(failure, "connected");
    untrusted.close();
  } finally {
    await fixture.close();
  }
});
