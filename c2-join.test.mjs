// C.2 join and relay tests: teacher-generated join information with pinned
// identity, a local reverse-tunnel relay, and the C.2 authority/retention
// semantics. The production relay is frp v0.72.0 (see docs/C2-JOIN.md); this
// fixture implements the same topology for loopback proof.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createClassroomAuthority } from "./integration/authority.mjs";
import { startTeacherTransport } from "./integration/teacher-host.mjs";
import { startRelay, startRelayAgent } from "./integration/relay-fixture.mjs";
import { createJoinBundle, parseJoinBundle } from "./integration/join-bundle.mjs";
import {
  createClassroomTransportClient,
  ErrorCode,
} from "./modules/classroom-transport/src/transport.mjs";
import {
  ScopedCredentialStore,
  ScopedPendingStore,
} from "./integration/student-client.mjs";

const require = createRequire(import.meta.url);
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

const TLS = "modules/classroom-transport/test/fixtures/tls";
const TEACHER_TLS = "integration/fixtures/tls";
const OTHER_CERT = "integration/fixtures/tls/other-cert.pem";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const secret = (label) => ("adm-" + label).padEnd(40, "x");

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

async function waitUntil(predicate, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(50);
  }
  return false;
}

async function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c2-"));
  const classroom = new Classroom(
    path.join(dir, "classroom.json"),
    Date.now,
    options.classroomOptions || {},
  );
  classroom.act("create", { title: "C.2 课堂" });
  if (!options.noRoster)
    classroom.act("importRoster", {
      records: [{ id: "001", name: "示例甲" }],
    });
  const gateway = new Gateway(classroom);
  const authority = createClassroomAuthority({
    classroom,
    gateway,
    options: { reconnectGraceMs: 300, ...(options.authorityOptions || {}) },
  });
  const tls = {
    key: fs.readFileSync(path.join(TEACHER_TLS, "teacher-key.pem")),
    cert: fs.readFileSync(path.join(TEACHER_TLS, "teacher-cert.pem")),
  };
  const host = await startTeacherTransport({ authority, port: 0, tls });
  const token = "relay-secret";
  const relay = await startRelay({
    routes: {
      "route-1": { token, expiresAt: Date.now() + 5 * 60_000 },
    },
  });
  const agent = await startRelayAgent({
    controlPort: relay.controlPort,
    route: "route-1",
    token,
    targetPort: host.port,
  });
  assert.ok(
    await waitUntil(() => agent.connected, 4000),
    "the teacher agent registers an outbound route with the relay",
  );
  assert.ok(
    await waitUntil(() => relay.routes.get("route-1")?.control, 4000),
    "the relay holds the teacher route",
  );
  const certificatePem = fs.readFileSync(path.join(TEACHER_TLS, "teacher-cert.pem"), "utf8");
  const bundle = createJoinBundle({
    endpoint: `https://127.0.0.1:${relay.publicPort}`,
    classroomId: classroom.s.classes.at(-1).id,
    certificatePem,
    expiresAt: Date.now() + 5 * 60_000,
    route: "route-1",
  });
  t.after(async () => {
    agent.close();
    await relay.close();
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  function connect(joinBundle = bundle, ca = joinBundle.certificatePem) {
    const store = new MemoryCredentialStore();
    const client = createClassroomTransportClient({
      endpoint: joinBundle.endpoint,
      credentialStore: store,
      socketOptions: { ca: [ca] },
    });
    client.connect();
    return { client, store };
  }
  return {
    dir,
    classroom,
    gateway,
    authority,
    host,
    relay,
    agent,
    bundle,
    connect,
    classroomId: classroom.s.classes.at(-1).id,
  };
}

test("join bundles validate the pinned teacher certificate and refuse tampering", () => {
  const certificatePem = fs.readFileSync(path.join(TEACHER_TLS, "teacher-cert.pem"), "utf8");
  const bundle = createJoinBundle({
    endpoint: "https://classroom.example.edu:443",
    classroomId: "classroom-1",
    certificatePem,
    expiresAt: Date.now() + 60_000,
  });
  const parsed = parseJoinBundle(JSON.stringify(bundle));
  assert.equal(parsed.endpoint, "https://classroom.example.edu");
  assert.equal(parsed.classroomId, "classroom-1");
  assert.match(parsed.fingerprintSha256, /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/);
  assert.equal(parsed.certificatePem, new (require("node:crypto").X509Certificate)(certificatePem).toString());

  const tampered = { ...bundle, fingerprintSha256: "AA:".repeat(31) + "AA" };
  assert.throws(() => parseJoinBundle(tampered), /指纹不匹配/);
  assert.throws(
    () =>
      createJoinBundle({
        endpoint: "http://classroom.example.edu",
        classroomId: "c",
        certificatePem,
        expiresAt: Date.now() + 60_000,
      }),
    /HTTPS/,
  );
  assert.throws(
    () =>
      parseJoinBundle({
        ...bundle,
        expiresAt: Date.now() - 1000,
      }),
    /已过期/,
  );
  assert.throws(
    () =>
      parseJoinBundle({
        ...bundle,
        certificatePem: "not a certificate",
      }),
    /无法解析/,
  );
});

test("a student joins and works through the local relay with end-to-end teacher TLS", async (t) => {
  const context = await setup(t);
  context.classroom.act("publish", {
    title: "网络练习",
    minutes: 30,
    html: "<h1>题目</h1>",
    css: "",
  });
  const exercise = context.classroom.s.classes.at(-1).exercises.at(-1).id;
  assert.notEqual(context.relay.publicPort, context.host.port, "student never uses the teacher port");
  const { client } = context.connect();
  t.after(() => client.close());
  assert.ok(await waitUntil(() => client.getState().connected), "connects through the relay");
  const joined = await client.join({
    classroomId: context.classroomId,
    operationId: "join-1",
    admissionId: secret("relay-1"),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(joined.ok, true, JSON.stringify(joined));
  assert.equal(joined.result.snapshot.identity.id, "001");
  const drafted = await client.command({
    operation: "draft",
    operationId: "draft-1",
    args: { exercise, html: "<h1>中继草稿</h1>", css: "", version: 1 },
  });
  assert.equal(drafted.ok, true, JSON.stringify(drafted));
  const submitted = await client.command({
    operation: "submit",
    operationId: "submit-1",
    args: { exercise, html: "<h1>中继提交</h1>", css: "", version: 2 },
  });
  assert.equal(submitted.ok, true);
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].html,
    "<h1>中继提交</h1>",
  );
  context.classroom.act("attendance");
  const round = context.classroom.s.classes.at(-1).attendance.at(-1).id;
  const confirmed = await client.command({
    operation: "confirm",
    operationId: "confirm-1",
    args: { check: round },
  });
  assert.equal(confirmed.ok, true, JSON.stringify(confirmed));
  assert.equal(
    context.classroom.s.classes.at(-1).attendance.at(-1).confirmations["001"] > 0,
    true,
  );
});

test("relay interruption reconnects the student and resumes the session", async (t) => {
  const context = await setup(t);
  context.classroom.act("publish", {
    title: "中断练习",
    minutes: 30,
    html: "<h1>题目</h1>",
    css: "",
  });
  const exercise = context.classroom.s.classes.at(-1).exercises.at(-1).id;
  const { client, store } = context.connect();
  t.after(() => client.close());
  assert.ok(await waitUntil(() => client.getState().connected));
  const joined = await client.join({
    classroomId: context.classroomId,
    operationId: "join-blip",
    admissionId: secret("blip"),
    studentId: "未知",
    name: "旁听",
  });
  assert.equal(joined.ok, true, JSON.stringify(joined));
  assert.equal(typeof joined.result.resumeCredential, "string");
  store.setResumeCredential(joined.result.resumeCredential);
  assert.ok(await waitUntil(() => client.getState().ready));
  context.agent.disconnect();
  assert.ok(
    await waitUntil(() => client.getState().connected === false, 8000),
    "the interrupted relay drops the connection",
  );
  context.agent.resume();
  assert.ok(
    await waitUntil(() => client.getState().connected, 12_000),
    "the student reconnects once the route is back",
  );
  const resumed = await client.resumeAndSync({ classroomId: context.classroomId });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
  assert.equal(client.getState().ready, true);
  const drafted = await client.command({
    operation: "draft",
    operationId: "draft-after-blip",
    args: { exercise, html: "<h1>恢复后草稿</h1>", css: "", version: 1 },
  });
  assert.equal(drafted.ok, true, JSON.stringify(drafted));
});

test("the relay refuses an unregistered route and a wrong teacher identity fails closed", async (t) => {
  const context = await setup(t);
  // Unregistered route: a relay with no live teacher route drops students.
  const bare = await startRelay({ routes: {} });
  t.after(() => bare.close());
  const refused = createClassroomTransportClient({
    endpoint: `https://127.0.0.1:${bare.publicPort}`,
    credentialStore: new MemoryCredentialStore(),
    socketOptions: { ca: [context.bundle.certificatePem] },
  });
  refused.connect();
  await sleep(800);
  assert.equal(refused.getState().connected, false, "no route means no join path");
  refused.close();

  // Wrong teacher certificate: the student pinned a different identity.
  const other = fs.readFileSync(OTHER_CERT, "utf8");
  const { client: wrong } = context.connect(context.bundle, other);
  t.after(() => wrong.close());
  await sleep(1000);
  assert.equal(
    wrong.getState().connected,
    false,
    "a substituted teacher certificate must be refused",
  );
});

test("one admission retry secret cannot resolve two different claim sets", async (t) => {
  const context = await setup(t);
  const first = await context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: secret("claims"),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(first.ok, true);
  const sameClaims = await context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: secret("claims"),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(sameClaims.ok, true);
  assert.equal(sameClaims.sessionId, first.sessionId);
  const otherClaims = await context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: secret("claims"),
    studentId: "002",
    name: "示例乙",
  });
  assert.equal(otherClaims.ok, false);
  assert.equal(otherClaims.error.code, "ADMISSION_CONFLICT");
});

test("a replaced socket cannot command or release the live session", async (t) => {
  const context = await setup(t);
  const admitted = await context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: secret("socket"),
    studentId: "001",
    name: "示例甲",
    socketId: "socket-a",
  });
  assert.equal(admitted.ok, true);
  const session = {
    sessionId: admitted.sessionId,
    classroomId: context.classroomId,
    generation: admitted.generation,
    participantId: admitted.participantId,
  };
  const stale = await context.authority.command({
    session,
    socketId: "socket-b",
    operationId: "stale-command",
    operation: "state",
    args: {},
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "SESSION_REVOKED");
  context.authority.onTransportDisconnect({ session, socketId: "socket-b" });
  assert.equal(
    context.authority.sessionFor(context.classroomId, "001")?.connected,
    true,
    "a stale socket must not mark the live session disconnected",
  );
});

test("bounded receipts: retry horizon, immutable submit and fail-closed pressure", async (t) => {
  const context = await setup(t, {
    authorityOptions: {},
    classroomOptions: { maxReceiptsPerIdentity: 2, maxReceipts: 100 },
  });
  context.classroom.act("publish", {
    title: "收据练习",
    minutes: 30,
    html: "",
    css: "",
  });
  const exercise = context.classroom.s.classes.at(-1).exercises.at(-1).id;
  const admitted = await context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: secret("receipts"),
    studentId: "001",
    name: "示例甲",
  });
  const session = {
    sessionId: admitted.sessionId,
    classroomId: context.classroomId,
    generation: admitted.generation,
  };
  const submit = (operationId, html) =>
    context.authority.command({
      session,
      operationId,
      operation: "submit",
      args: { exercise, html, css: "", version: 1 },
    });
  const first = await submit("receipt-1", "<h1>第一次</h1>");
  assert.equal(first.ok, true);
  const replay = await submit("receipt-1", "<h1>第一次</h1>");
  assert.equal(replay.ok, true);
  assert.equal(replay.duplicate, true);
  assert.equal(
    typeof replay.historicalRevision,
    "number",
    "a duplicate reports its durable commit revision",
  );
  const conflict = await submit("receipt-1", "<h1>不同</h1>");
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, ErrorCode.OPERATION_CONFLICT);
  // A submission is immutable, so a replay whose receipt was pruned cannot
  // create a second作品记录 either.
  const before = context.classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].at;
  await submit("receipt-2", "<h1>第二次</h1>");
  await submit("receipt-3", "<h1>第三次</h1>");
  const pruned = await submit("receipt-1", "<h1>第一次</h1>");
  assert.equal(pruned.ok, true);
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].at,
    before,
    "the immutable snapshot is not replaced",
  );
  // Global receipt pressure fails closed as uncertainty, never as a silent
  // success or a definite rejection. A separate authority with a one-entry
  // ledger exercises the hard limit.
  const tight = await setup(t, {
    classroomOptions: { maxReceiptsPerIdentity: 10, maxReceipts: 2 },
  });
  tight.classroom.act("publish", {
    title: "压力练习",
    minutes: 30,
    html: "",
    css: "",
  });
  const tightExercise = tight.classroom.s.classes.at(-1).exercises.at(-1).id;
  const tightAdmitted = await tight.authority.admitJoin({
    classroomId: tight.classroomId,
    admissionId: secret("pressure"),
    studentId: "001",
    name: "示例甲",
  });
  const tightSession = {
    sessionId: tightAdmitted.sessionId,
    classroomId: tight.classroomId,
    generation: tightAdmitted.generation,
  };
  const firstPressure = await tight.authority.command({
    session: tightSession,
    operationId: "pressure-1",
    operation: "draft",
    args: { exercise: tightExercise, html: "<h1>一</h1>", css: "", version: 1 },
  });
  assert.equal(firstPressure.ok, true);
  const pressured = await tight.authority.command({
    session: tightSession,
    operationId: "pressure-2",
    operation: "draft",
    args: { exercise: tightExercise, html: "<h1>二</h1>", css: "", version: 2 },
  });
  assert.equal(pressured.ok, false);
  assert.equal(pressured.error.code, "COMMIT_UNCONFIRMED");
});

test("remote activity hints protect a seat without pretending to be attendance", async (t) => {
  const context = await setup(t);
  const admitted = await context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: secret("hints"),
    studentId: "001",
    name: "示例甲",
  });
  const session = {
    sessionId: admitted.sessionId,
    classroomId: context.classroomId,
    generation: admitted.generation,
  };
  const state = await context.authority.command({
    session,
    operationId: "hint-state",
    operation: "state",
    args: { activity: { pendingSave: true, submitting: false } },
  });
  assert.equal(state.ok, true);
  assert.equal(state.readOnly, true);
  const presence = context.classroom.s.classes.at(-1).presence["001"];
  assert.equal(presence.pendingSave, true);
  assert.equal(presence.submitting, false);
  assert.equal(
    context.classroom.s.classes.at(-1).attendance.length,
    0,
    "a save hint is not attendance",
  );
});

test("student stores are scoped, never silently drop work and preserve corruption", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c2-store-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const credentialFile = path.join(dir, "cred.json");
  const credentials = new ScopedCredentialStore(credentialFile);
  const first = credentials.ensureAdmissionId("claim-a");
  assert.match(first, /^[A-Za-z0-9_-]{32,128}$/);
  assert.equal(credentials.ensureAdmissionId("claim-a"), first);
  assert.notEqual(credentials.ensureAdmissionId("claim-b"), first);

  const pendingFile = path.join(dir, "pending.json");
  const pending = new ScopedPendingStore(pendingFile, 2);
  pending.set("k1", { envelope: 1 });
  pending.set("k2", { envelope: 2 });
  assert.throws(
    () => pending.set("k3", { envelope: 3 }),
    /未确认内容不会被丢弃|待确认操作已满/,
  );
  assert.equal(pending.size, 2);

  fs.writeFileSync(pendingFile, "{not json");
  const corrupt = new ScopedPendingStore(pendingFile, 2);
  assert.ok(corrupt.corruptFile, "a corrupt store is preserved, not silently reset");
  assert.ok(fs.existsSync(corrupt.corruptFile));
  assert.equal(corrupt.size, 0);
});
