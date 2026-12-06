// C.1 product integration tests: the real A Classroom/Gateway authority behind
// the real Socket.IO transport, over loopback. No mock authority, no second
// classroom domain.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { io } from "socket.io-client";
import { createClassroomAuthority } from "./integration/authority.mjs";
import { startTeacherTransport } from "./integration/teacher-host.mjs";
import {
  createClassroomTransportClient,
  ErrorCode,
} from "./modules/classroom-transport/src/transport.mjs";

const require = createRequire(import.meta.url);
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const adm = (label) => ("adm-" + label).padEnd(40, "x");
async function waitUntil(predicate, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(20);
  }
  return false;
}

class MemoryCredentialStore {
  constructor() {
    this.resumeCredential = "";
    this.admissionId = "";
  }
  getResumeCredential() {
    return this.resumeCredential;
  }
  setResumeCredential(value) {
    this.resumeCredential = value;
  }
  getAdmissionId() {
    return this.admissionId;
  }
  setAdmissionId(value) {
    this.admissionId = value;
  }
  clear() {
    this.resumeCredential = "";
  }
}

async function setup(t, { roster = null, authorityOptions = {}, clock = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c1-"));
  const file = path.join(dir, "classroom.json");
  const classroom = new Classroom(file, clock || Date.now);
  const gateway = new Gateway(classroom);
  classroom.act("create", { title: "C.1 集成课堂" });
  if (roster) classroom.act("importRoster", { records: roster });
  const authority = createClassroomAuthority({
    classroom,
    gateway,
    options: authorityOptions,
  });
  const host = await startTeacherTransport({ authority, port: 0 });
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.close();
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const classroomId = () => classroom.s.classes.at(-1).id;
  function connect() {
    const store = new MemoryCredentialStore();
    const client = createClassroomTransportClient({
      endpoint: host.endpoint,
      credentialStore: store,
      allowLoopbackHttp: true,
    });
    client.connect();
    clients.push(client);
    return { client, store };
  }
  async function join({ admissionId, studentId = "", name = "", operationId }) {
    const { client, store } = connect();
    assert.ok(await waitUntil(() => client.getState().connected), "client connects");
    const response = await client.join({
      classroomId: classroomId(),
      operationId: operationId || `join-${admissionId}`,
      admissionId,
      studentId,
      name,
    });
    return { client, store, response };
  }
  return {
    dir,
    file,
    classroom,
    gateway,
    authority,
    host,
    classroomId,
    connect,
    join,
  };
}

function publish(context, overrides = {}) {
  context.classroom.act("publish", {
    title: "网络练习",
    minutes: 30,
    html: "<h1>题目</h1>",
    css: "",
    ...overrides,
  });
  return context.classroom.s.classes.at(-1).exercises.at(-1).id;
}

async function rawConnect(endpoint) {
  const socket = io(endpoint, {
    auth: { version: 1 },
    transports: ["websocket"],
    reconnection: false,
    timeout: 4000,
  });
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", (error) => reject(new Error(error.message)));
  });
  return socket;
}
function emitAck(socket, event, payload, timeout = 5000) {
  return new Promise((resolve) => {
    socket.timeout(timeout).emit(event, payload, (error, response) =>
      resolve(error ? { transportError: String(error) } : response),
    );
  });
}

test("real teacher authority serves a student over loopback with privacy", async (t) => {
  const context = await setup(t, {
    roster: [
      { id: "001", name: "示例甲" },
      { id: "002", name: "示例乙" },
    ],
  });
  const exercise = publish(context);
  const first = await context.join({
    admissionId: adm("adm-1"),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(first.response.ok, true, JSON.stringify(first.response));
  assert.equal(first.response.result.snapshot.identity.id, "001");
  assert.equal(first.response.result.snapshot.identity.label, null);
  const draft = await first.client.command({
    operation: "draft",
    operationId: "op-draft-1",
    args: { exercise, html: "<h1>甲的草稿</h1>", css: "", version: 1 },
  });
  assert.equal(draft.ok, true, JSON.stringify(draft));
  assert.equal(draft.result.classes[0].exercises[0].drafts["001"].html, "<h1>甲的草稿</h1>");
  const submitted = await first.client.command({
    operation: "submit",
    operationId: "op-submit-1",
    args: { exercise, html: "<h1>甲的作品</h1>", css: "", version: 2 },
  });
  assert.equal(submitted.ok, true);
  assert.equal(
    submitted.result.classes[0].exercises[0].submissions["001"].html,
    "<h1>甲的作品</h1>",
  );
  const second = await context.join({
    admissionId: adm("adm-2"),
    studentId: "002",
    name: "示例乙",
  });
  const view = await second.client.command({
    operation: "state",
    operationId: "op-state-2",
    args: {},
  });
  assert.equal(view.ok, true);
  const text = JSON.stringify(view.result);
  assert.ok(!text.includes("甲的作品"), "no other student submission");
  assert.ok(!text.includes('"001"'), "no other student identity");
  // The teacher-owned authority sees both, from the same single domain state.
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].html,
    "<h1>甲的作品</h1>",
  );
});

test("teacher operations, unknown operations and malformed envelopes are rejected", async (t) => {
  const context = await setup(t);
  const exercise = publish(context);
  const { client } = await context.join({
    admissionId: adm("adm-deny"),
    studentId: "007",
    name: "学生",
  });
  for (const operation of ["publish", "attendance", "disconnect", "end", "roster"]) {
    const denied = await client.command({
      operation,
      operationId: `op-${operation}`,
      args: {},
    });
    assert.equal(denied.ok, false, operation);
    assert.equal(denied.error.code, ErrorCode.UNKNOWN_OPERATION, operation);
  }
  const oversized = await client.command({
    operation: "draft",
    operationId: "op-big",
    args: { exercise, html: "x".repeat(300 * 1024), css: "" },
  });
  assert.equal(oversized.ok, false);
  assert.equal(oversized.error.code, ErrorCode.PAYLOAD_TOO_LARGE);

  const unauthenticated = createClassroomTransportClient({
    endpoint: context.host.endpoint,
    credentialStore: new MemoryCredentialStore(),
    allowLoopbackHttp: true,
  });
  unauthenticated.connect();
  assert.ok(await waitUntil(() => unauthenticated.getState().connected));
  const noSession = await unauthenticated.command({
    operation: "state",
    operationId: "op-none",
    args: {},
  });
  assert.equal(noSession.ok, false);
  assert.ok(
    [ErrorCode.UNAUTHORIZED, ErrorCode.NOT_READY].includes(noSession.error.code),
    noSession.error.code,
  );
  unauthenticated.close();
});

test("unknown participants resume through the opaque credential over the transport", async (t) => {
  const context = await setup(t);
  const exercise = publish(context);
  const first = await context.join({
    admissionId: adm("adm-unknown"),
    studentId: "not-on-roster",
    name: "旁听",
  });
  assert.equal(first.response.ok, true);
  const identityId = first.response.result.snapshot.identity.id;
  assert.match(first.response.result.snapshot.identity.label, /^未知1号/);
  const credential = first.response.result.resumeCredential;
  assert.equal(typeof credential, "string");
  assert.equal(credential.length, 64);
  await first.client.command({
    operation: "draft",
    operationId: "op-unknown-draft",
    args: { exercise, html: "<h1>未匹配草稿</h1>", css: "", version: 1 },
  });
  first.client.close();
  await sleep(100);
  const resumed = context.connect();
  await waitUntil(() => resumed.client.getState().connected);
  resumed.store.setResumeCredential(credential);
  const response = await resumed.client.join({
    classroomId: context.classroomId(),
    operationId: "join-resume",
    admissionId: adm("adm-resume"),
    studentId: "not-on-roster",
    name: "旁听",
  });
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.equal(response.result.snapshot.identity.id, identityId);
  assert.equal(
    response.result.snapshot.classes[0].exercises[0].drafts[identityId].html,
    "<h1>未匹配草稿</h1>",
  );
  // Claims alone never inherit the old record.
  const copiedClaims = await context.join({
    admissionId: adm("adm-copy"),
    studentId: "not-on-roster",
    name: "旁听",
  });
  assert.notEqual(copiedClaims.response.result.snapshot.identity.id, identityId);
});

test("teacher release revokes the transport session and preserves history", async (t) => {
  const context = await setup(t, { roster: [{ id: "001", name: "示例甲" }] });
  const exercise = publish(context);
  const student = await context.join({
    admissionId: adm("adm-revoke"),
    studentId: "001",
    name: "示例甲",
  });
  await student.client.command({
    operation: "submit",
    operationId: "op-revoke-submit",
    args: { exercise, html: "<h1>已交卷</h1>", css: "", version: 1 },
  });
  context.classroom.act("disconnect", { id: "001" });
  assert.ok(await waitUntil(() => !student.client.getState().ready, 3000));
  const after = await student.client.command({
    operation: "state",
    operationId: "op-after-revoke",
    args: {},
  });
  assert.equal(after.ok, false);
  assert.equal(context.classroom.counts(context.classroom.s.classes.at(-1)).total, 0);
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].html,
    "<h1>已交卷</h1>",
  );
});

test("lost mutation ACK after commit is retried without a second mutation", async (t) => {
  const context = await setup(t, { roster: [{ id: "001", name: "示例甲" }] });
  const exercise = publish(context);
  const classroomId = context.classroomId();
  const admissions = [];
  const socket = await rawConnect(context.host.endpoint);
  t.after(() => socket.close());
  const joinEnvelope = {
    version: 1,
    requestId: "raw-join-1",
    operationId: "raw-join-op-1",
    classroomId,
    admissionId: adm("raw-adm-1"),
    studentId: "001",
    name: "示例甲",
  };
  const joined = await emitAck(socket, "classroom:join", joinEnvelope);
  assert.equal(joined.ok, true, JSON.stringify(joined));
  admissions.push(joined.result.sessionId);
  const commandEnvelope = {
    version: 1,
    requestId: "raw-cmd-1",
    operationId: "raw-op-draft",
    operation: "draft",
    args: { exercise, html: "<h1>一次提交</h1>", css: "", version: 1 },
  };
  // Commit the mutation, but ignore the acknowledgement.
  socket.timeout(5000).emit("classroom:command", commandEnvelope, () => {});
  await sleep(200);
  socket.disconnect();
  const retrySocket = await rawConnect(context.host.endpoint);
  t.after(() => retrySocket.close());
  const rejoined = await emitAck(retrySocket, "classroom:join", {
    ...joinEnvelope,
    requestId: "raw-join-2",
    operationId: "raw-join-op-2",
  });
  assert.equal(rejoined.ok, true);
  const retried = await emitAck(retrySocket, "classroom:command", {
    ...commandEnvelope,
    requestId: "raw-cmd-2",
  });
  assert.equal(retried.ok, true, JSON.stringify(retried));
  const draft = context.classroom.s.classes.at(-1).exercises.at(-1).drafts["001"];
  assert.equal(draft.html, "<h1>一次提交</h1>");
  assert.equal(draft.version, 1, "retry must not apply the mutation twice");
  const conflicting = await emitAck(retrySocket, "classroom:command", {
    ...commandEnvelope,
    requestId: "raw-cmd-3",
    args: { exercise, html: "<h1>不同内容</h1>", css: "" },
  });
  assert.equal(conflicting.ok, false);
  assert.equal(conflicting.error.code, ErrorCode.OPERATION_CONFLICT);
});

test("lost initial join ACK across a reconnect reuses the same seat", async (t) => {
  const context = await setup(t);
  const classroomId = context.classroomId();
  const first = await rawConnect(context.host.endpoint);
  t.after(() => first.close());
  const joinEnvelope = {
    version: 1,
    requestId: "lost-join-1",
    operationId: "lost-join-op",
    classroomId,
    admissionId: adm("lost-adm-1"),
    studentId: "unknown-x",
    name: "旁听甲",
  };
  first.timeout(5000).emit("classroom:join", joinEnvelope, () => {});
  await sleep(250);
  first.disconnect();
  const second = await rawConnect(context.host.endpoint);
  t.after(() => second.close());
  const retried = await emitAck(second, "classroom:join", {
    ...joinEnvelope,
    requestId: "lost-join-2",
  });
  assert.equal(retried.ok, true, JSON.stringify(retried));
  assert.equal(context.classroom.counts(context.classroom.s.classes.at(-1)).total, 1);
  assert.match(retried.result.snapshot.identity.label, /^未知1号/);
});

test("mutation receipts are durable across authority restart and reject conflicting payloads", async (t) => {
  const context = await setup(t, { roster: [{ id: "001", name: "示例甲" }] });
  const exercise = publish(context);
  const classroomId = context.classroomId();
  const admitted = await context.authority.admitJoin({
    classroomId,
    admissionId: adm("restart-adm"),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(admitted.ok, true);
  const session = {
    sessionId: admitted.sessionId,
    classroomId,
    generation: admitted.generation,
    participantId: admitted.participantId,
  };
  const first = await context.authority.command({
    session,
    operationId: "restart-op",
    operation: "draft",
    args: { exercise, html: "<h1>重启前</h1>", css: "", version: 1 },
  });
  assert.equal(first.ok, true, JSON.stringify(first));
  const version = context.classroom.s.classes.at(-1).exercises.at(-1).drafts["001"].version;
  await context.host.close();
  context.authority.close();
  const reopened = new Classroom(context.file);
  const restarted = createClassroomAuthority({
    classroom: reopened,
    gateway: new Gateway(reopened),
  });
  t.after(() => restarted.close());
  const stale = await restarted.command({
    session,
    operationId: "restart-op",
    operation: "draft",
    args: { exercise, html: "<h1>旧会话</h1>", css: "", version: 1 },
  });
  assert.equal(stale.ok, false, "pre-restart session must be fenced");
  const readmitted = await restarted.admitJoin({
    classroomId,
    admissionId: adm("restart-adm-2"),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(readmitted.ok, true);
  const newSession = {
    sessionId: readmitted.sessionId,
    classroomId,
    generation: readmitted.generation,
    participantId: readmitted.participantId,
  };
  const replay = await restarted.command({
    session: newSession,
    operationId: "restart-op",
    operation: "draft",
    args: { exercise, html: "<h1>重启前</h1>", css: "", version: 1 },
  });
  assert.equal(replay.ok, true, JSON.stringify(replay));
  assert.equal(replay.duplicate, true);
  assert.equal(
    reopened.s.classes.at(-1).exercises.at(-1).drafts["001"].version,
    version,
    "replayed receipt must not mutate again",
  );
  const conflict = await restarted.command({
    session: newSession,
    operationId: "restart-op",
    operation: "draft",
    args: { exercise, html: "<h1>不同</h1>", css: "", version: 1 },
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, "OPERATION_CONFLICT");
});

test("120 mixed logical clients, 121st rejection, release and re-entry", async (t) => {
  const roster = Array.from({ length: 100 }, (_, index) => ({
    id: String(index + 1).padStart(3, "0"),
    name: `学生${index + 1}`,
  }));
  const context = await setup(t, {
    roster,
    authorityOptions: { reconnectGraceMs: 0 },
  });
  publish(context);
  const started = Date.now();
  const joined = [];
  for (const record of roster)
    joined.push(
      await context.join({
        admissionId: adm(`seat-${record.id}`),
        studentId: record.id,
        name: record.name,
      }),
    );
  for (let index = 0; index < 20; index++)
    joined.push(
      await context.join({
        admissionId: adm(`unknown-${index}`),
        studentId: `unknown-${index}`,
        name: `未知${index}`,
      }),
    );
  const elapsed = Date.now() - started;
  assert.equal(
    context.classroom.counts(context.classroom.s.classes.at(-1)).total,
    120,
  );
  const overflow = await context.join({
    admissionId: adm("seat-121"),
    studentId: "unknown-121",
    name: "第121位",
  });
  assert.equal(overflow.response.ok, false);
  assert.ok(
    ["ADMISSION_FAILED", "CLASSROOM_FULL"].includes(
      overflow.response.error.code,
    ),
    overflow.response.error.code,
  );
  assert.equal(
    context.classroom.counts(context.classroom.s.classes.at(-1)).total,
    120,
  );
  context.classroom.act("disconnect", { id: roster[0].id });
  const reentry = await context.join({
    admissionId: adm("seat-reentry"),
    studentId: "unknown-121",
    name: "第121位",
  });
  assert.equal(reentry.response.ok, true, JSON.stringify(reentry.response));
  assert.equal(
    context.classroom.counts(context.classroom.s.classes.at(-1)).total,
    120,
  );
  console.log(
    `observed: 120 logical clients joined over loopback in ${elapsed} ms`,
  );
});

test("ending the classroom revokes admitted sockets and a new classroom fences them", async (t) => {
  const context = await setup(t);
  const student = await context.join({
    admissionId: adm("adm-end"),
    studentId: "end-x",
    name: "旁听",
  });
  assert.equal(student.response.ok, true);
  context.classroom.act("end");
  assert.ok(await waitUntil(() => !student.client.getState().ready, 3000));
  context.classroom.act("create", { title: "下一课堂" });
  const later = await student.client.command({
    operation: "state",
    operationId: "op-later",
    args: {},
  });
  assert.equal(later.ok, false);
});

test("concurrent admissions with one admissionId create exactly one seat", async (t) => {
  const context = await setup(t);
  const classroomId = context.classroomId();
  const envelopes = [1, 2].map((index) => ({
    classroomId,
    admissionId: adm("concurrent-adm"),
    operationId: `concurrent-${index}`,
    studentId: "concurrent",
    name: "并发",
  }));
  const results = await Promise.all(
    envelopes.map((envelope) => context.authority.admitJoin(envelope)),
  );
  assert.ok(results.every((result) => result.ok), JSON.stringify(results));
  assert.equal(results[0].sessionId, results[1].sessionId);
  assert.equal(context.classroom.counts(context.classroom.s.classes.at(-1)).total, 1);
});

test("full-room presence confirmation is an authority operation over the transport", async (t) => {
  let now = 1_000_000;
  const context = await setup(t, { clock: () => now });
  const classroomId = context.classroomId();
  const first = await context.join({
    admissionId: adm("presence-1"),
    studentId: "p-1",
    name: "甲",
  });
  assert.equal(first.response.ok, true);
  const firstId = first.response.result.snapshot.identity.id;
  for (let index = 2; index <= 120; index++) {
    const admitted = await context.authority.admitJoin({
      classroomId,
      admissionId: adm(`presence-${index}`),
      studentId: `p-${index}`,
      name: `学生${index}`,
    });
    assert.equal(admitted.ok, true, JSON.stringify(admitted));
  }
  assert.equal(context.classroom.counts(context.classroom.s.classes.at(-1)).total, 120);
  now += 300_001;
  // All seats are still connected (liveness only) but have no meaningful
  // activity, so the authority must ask for an explicit presence response
  // instead of silently reclaiming a seat.
  for (const [identityId, token] of Object.entries(
    context.classroom.s.classes.at(-1).sessions,
  ))
    context.classroom.act("heartbeat", { id: identityId, token });
  const overflow = await context.authority.admitJoin({
    classroomId,
    admissionId: adm("presence-121"),
    studentId: "p-121",
    name: "第121位",
  });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.error.message, "Attendance confirmation pending");
  const challenge = context.classroom.s.classes.at(-1).challenges[firstId];
  assert.ok(challenge, "the oldest inactive session receives the presence chance");
  const state = await first.client.command({
    operation: "state",
    operationId: "op-presence-state",
    args: {},
  });
  assert.equal(state.ok, true);
  assert.equal(state.result.challenge, challenge.id);
  const presented = await first.client.command({
    operation: "present",
    operationId: "op-present",
    args: { challenge: challenge.id },
  });
  assert.equal(presented.ok, true, JSON.stringify(presented));
  assert.equal(context.classroom.s.classes.at(-1).challenges[firstId], undefined);
  const retry = await context.authority.admitJoin({
    classroomId,
    admissionId: adm("presence-122"),
    studentId: "p-122",
    name: "第122位",
  });
  assert.equal(retry.ok, false, "a confirmed seat must not be reclaimed");
  assert.ok(
    Object.keys(context.classroom.s.classes.at(-1).challenges).length > 0,
    "another candidate is offered the presence chance instead",
  );
});

test("HTTPS transport verifies the certificate and refuses an untrusted CA", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c1-tls-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const classroom = new Classroom(path.join(dir, "classroom.json"));
  classroom.act("create", { title: "TLS" });
  const authority = createClassroomAuthority({
    classroom,
    gateway: new Gateway(classroom),
  });
  const fixture = "modules/classroom-transport/test/fixtures/tls";
  const host = await startTeacherTransport({
    authority,
    tls: {
      key: fs.readFileSync(path.join(fixture, "server.key")),
      cert: fs.readFileSync(path.join(fixture, "server.crt")),
    },
  });
  let trusted, untrusted;
  t.after(async () => {
    trusted?.close();
    untrusted?.close();
    await host.close();
    authority.close();
  });
  assert.match(host.endpoint, /^https:\/\/127\.0\.0\.1:/);
  trusted = createClassroomTransportClient({
    endpoint: host.endpoint,
    credentialStore: new MemoryCredentialStore(),
    socketOptions: { ca: fs.readFileSync(path.join(fixture, "ca.crt")) },
  });
  trusted.connect();
  assert.ok(await waitUntil(() => trusted.getState().connected, 5000), "trusted TLS connect");
  const joined = await trusted.join({
    classroomId: classroom.s.classes.at(-1).id,
    operationId: "tls-join",
    admissionId: adm("tls-adm"),
    studentId: "tls",
    name: "TLS 学生",
  });
  assert.equal(joined.ok, true, JSON.stringify(joined));
  trusted.close();
  untrusted = createClassroomTransportClient({
    endpoint: host.endpoint,
    credentialStore: new MemoryCredentialStore(),
  });
  untrusted.connect();
  await sleep(600);
  assert.equal(untrusted.getState().connected, false);
  untrusted.close();
  assert.throws(
    () =>
      createClassroomTransportClient({
        endpoint: host.endpoint,
        credentialStore: new MemoryCredentialStore(),
        socketOptions: { rejectUnauthorized: false },
      }),
    /refusing to disable TLS/,
  );
});
