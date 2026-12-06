// C.2 correctness closure tests (roadmap section 52.1): durable mutation
// identity, operation-aware receipt retention, ownership fencing and
// teacher-issued join capabilities.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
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
const secret = (label) => ("adm-" + label + randomUUID()).slice(0, 48);

function setup(t, { classroomOptions = {}, authorityOptions = {}, roster = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c2c-"));
  let now = 1_000_000;
  const file = path.join(dir, "classroom.json");
  const classroom = new Classroom(file, () => now, classroomOptions);
  classroom.act("create", { title: "closure" });
  if (roster.length) classroom.act("importRoster", { records: roster });
  const authority = createClassroomAuthority({
    classroom,
    gateway: new Gateway(classroom),
    options: { reconnectGraceMs: 0, ...authorityOptions },
  });
  t.after(() => {
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  });
  return {
    classroom,
    authority,
    dir,
    file,
    classroomId: classroom.s.classes.at(-1).id,
    advance: (ms) => (now += ms),
  };
}
function admit(context, { admissionId, studentId, name, socketId, resumeCredential, joinCapability, route } = {}) {
  return context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: admissionId || secret("join"),
    studentId,
    name,
    socketId,
    resumeCredential,
    joinCapability,
    route,
  });
}
function sessionOf(admitted, classroomId) {
  return {
    sessionId: admitted.sessionId,
    classroomId,
    generation: admitted.generation,
    participantId: admitted.participantId,
  };
}

test("draft retries are fenced by version after receipt pruning and submit stays immutable", async (t) => {
  const context = setup(t, {
    roster: [{ id: "001", name: "示例甲" }],
    classroomOptions: { draftReceiptWindow: 2 },
  });
  context.classroom.act("publish", {
    title: "收据",
    minutes: 30,
    html: "",
    css: "",
  });
  const exercise = context.classroom.s.classes.at(-1).exercises.at(-1).id;
  const admitted = await admit(context, {
    studentId: "001",
    name: "示例甲",
    socketId: "s1",
  });
  assert.equal(admitted.ok, true);
  const session = sessionOf(admitted, context.classroomId);
  const draft = (operationId, html, version) =>
    context.authority.command({
      session,
      socketId: "s1",
      operationId,
      operation: "draft",
      args: { exercise, html, css: "", version },
    });
  const a = await draft("draft-a", "<h1>A</h1>", 1);
  assert.equal(a.ok, true, JSON.stringify(a));
  const b = await draft("draft-b", "<h1>B</h1>", 2);
  assert.equal(b.ok, true);
  // Same latest draft retried: deduplicated, not applied twice.
  const replayA = await draft("draft-a", "<h1>A</h1>", 1);
  assert.equal(replayA.duplicate || replayA.ok, true);
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).drafts["001"].html,
    "<h1>B</h1>",
  );
  // Push the window past draft-a and draft-b (the clock advances per save as
  // it does in a real classroom).
  for (const [index, version] of [
    [3, 3],
    [4, 4],
    [5, 5],
  ]) {
    context.advance(1);
    await draft(`draft-c${index}`, `<h1>C${index}</h1>`, version);
  }
  const pruned = await draft("draft-a", "<h1>A</h1>", 1);
  assert.equal(pruned.ok, false);
  assert.equal(pruned.error.code, ErrorCode.STALE_REVISION);
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).drafts["001"].html,
    "<h1>C5</h1>",
    "an old draft retry can never overwrite a newer draft",
  );
  // Distinct intents with identical payloads are distinct logical actions.
  const same1 = await draft("draft-same-1", "<h1>S</h1>", 6);
  const same2 = await draft("draft-same-2", "<h1>S</h1>", 7);
  assert.equal(same1.ok, true);
  assert.equal(same2.ok, true);
  const version = context.classroom.s.classes.at(-1).exercises.at(-1).drafts["001"].version;
  assert.equal(version, 7);
  // Submit receipts retain the historical outcome; a later submit never
  // replaces the immutable snapshot.
  const submitted = await context.authority.command({
    session,
    socketId: "s1",
    operationId: "submit-1",
    operation: "submit",
    args: { exercise, html: "<h1>提交</h1>", css: "", version: 8 },
  });
  assert.equal(submitted.ok, true);
  const replaySubmit = await context.authority.command({
    session,
    socketId: "s1",
    operationId: "submit-1",
    operation: "submit",
    args: { exercise, html: "<h1>提交</h1>", css: "", version: 8 },
  });
  assert.equal(replaySubmit.ok, true);
  assert.equal(replaySubmit.duplicate, true);
  const conflict = await context.authority.command({
    session,
    socketId: "s1",
    operationId: "submit-1",
    operation: "submit",
    args: { exercise, html: "<h1>不同</h1>", css: "", version: 8 },
  });
  assert.equal(conflict.error.code, ErrorCode.OPERATION_CONFLICT);
  const another = await context.authority.command({
    session,
    socketId: "s1",
    operationId: "submit-2",
    operation: "submit",
    args: { exercise, html: "<h1>另一份</h1>", css: "", version: 9 },
  });
  assert.equal(another.ok, true);
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].html,
    "<h1>提交</h1>",
  );
});

test("120 logical students autosave within bounded receipts and without blocking", async (t) => {
  const roster = Array.from({ length: 120 }, (_, index) => ({
    id: String(index + 1).padStart(3, "0"),
    name: `学生${index + 1}`,
  }));
  const context = setup(t, { roster });
  context.classroom.act("publish", {
    title: "自动保存",
    minutes: 60,
    html: "",
    css: "",
  });
  const exercise = context.classroom.s.classes.at(-1).exercises.at(-1).id;
  const sessions = [];
  for (const record of roster) {
    const admitted = await admit(context, {
      studentId: record.id,
      name: record.name,
      socketId: `socket-${record.id}`,
    });
    assert.equal(admitted.ok, true);
    sessions.push({ record, session: sessionOf(admitted, context.classroomId) });
  }
  const started = Date.now();
  const savesPerStudent = 25;
  for (let index = 0; index < savesPerStudent; index++)
    for (const { record, session } of sessions) {
      const result = await context.authority.command({
        session,
        socketId: `socket-${record.id}`,
        operationId: randomUUID(),
        operation: "draft",
        args: {
          exercise,
          html: `<h1>${record.id} v${index + 1}</h1>`,
          css: "",
          version: index + 1,
        },
      });
      assert.equal(result.ok, true, JSON.stringify(result));
    }
  const elapsed = Date.now() - started;
  const receipts = Object.values(context.classroom.s.receipts || {});
  const perIdentity = {};
  for (const receipt of receipts)
    perIdentity[receipt.identityKey] = (perIdentity[receipt.identityKey] || 0) + 1;
  const maxPerIdentity = Math.max(...Object.values(perIdentity), 0);
  assert.ok(
    maxPerIdentity <= 16,
    `draft receipts per identity must stay within the window (got ${maxPerIdentity})`,
  );
  assert.ok(receipts.length < 6000, "global receipt bound respected");
  // Every old draft retry is stale-fenced; newest content survives.
  for (const { record, session } of sessions.slice(0, 10)) {
    const stale = await context.authority.command({
      session,
      socketId: `socket-${record.id}`,
      operationId: `old-${record.id}`,
      operation: "draft",
      args: { exercise, html: "<h1>旧内容</h1>", css: "", version: 1 },
    });
    assert.equal(stale.ok, false);
    assert.equal(stale.error.code, ErrorCode.STALE_REVISION);
  }
  const drafts = context.classroom.s.classes.at(-1).exercises.at(-1).drafts;
  assert.equal(drafts["001"].version, savesPerStudent);
  console.log(
    `observed: 120 identities x ${savesPerStudent} drafts = ${120 * savesPerStudent} commits in ${elapsed} ms; ` +
      `receipts=${receipts.length}, maxPerIdentity=${maxPerIdentity}, ` +
      `stateBytes=${fs.statSync(context.file).size}`,
  );
});

test("authenticated resume replaces a connected session but roster claims cannot", async (t) => {
  const context = setup(t);
  const first = await admit(context, {
    studentId: "未匹配",
    name: "旁听",
    socketId: "s1",
  });
  assert.equal(first.ok, true);
  const credential = first.resumeCredential;
  assert.match(credential, /^[a-f0-9]{64}$/);
  const resumed = await admit(context, {
    resumeCredential: credential,
    socketId: "s2",
  });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
  assert.notEqual(resumed.sessionId, first.sessionId);
  const staleCommand = await context.authority.command({
    session: sessionOf(first, context.classroomId),
    socketId: "s1",
    operationId: randomUUID(),
    operation: "state",
    args: {},
  });
  assert.equal(staleCommand.ok, false);
  assert.equal(staleCommand.error.code, "SESSION_REVOKED");
  const liveCommand = await context.authority.command({
    session: sessionOf(resumed, context.classroomId),
    socketId: "s2",
    operationId: randomUUID(),
    operation: "state",
    args: {},
  });
  assert.equal(liveCommand.ok, true);
  assert.equal(context.classroom.counts(context.classroom.s.classes.at(-1)).total, 1);

  // A roster-claim join (no credential) must not take over a connected seat.
  const known = setup(t, { roster: [{ id: "001", name: "示例甲" }] });
  const holder = await admit(known, { studentId: "001", name: "示例甲", socketId: "k1" });
  assert.equal(holder.ok, true);
  const claim = await admit(known, { studentId: "001", name: "示例甲", socketId: "k2" });
  assert.equal(claim.ok, false);
  assert.equal(claim.error.code, "ADMISSION_FAILED");
});

test("a late admission cleanup cannot release a replacement seat", async (t) => {
  const context = setup(t);
  const admissionId = secret("late");
  const first = await admit(context, { studentId: "x", name: "甲", socketId: "s1", admissionId });
  assert.equal(first.ok, true);
  // The same confidential admission retry from a replacement socket rebinds it.
  const second = await admit(context, { studentId: "x", name: "甲", socketId: "s2", admissionId });
  assert.equal(second.ok, true);
  assert.equal(second.sessionId, first.sessionId);
  assert.equal(
    context.authority.releaseSession(first.sessionId, "admission-aborted", "s1"),
    false,
    "an old socket must not release the replacement",
  );
  assert.equal(
    context.classroom.counts(context.classroom.s.classes.at(-1)).total,
    1,
    "the replacement seat is still held",
  );
  const command = await context.authority.command({
    session: sessionOf(second, context.classroomId),
    socketId: "s2",
    operationId: randomUUID(),
    operation: "state",
    args: {},
  });
  assert.equal(command.ok, true);
});

test("teacher-issued join capabilities are scoped, expiring and revocable", async (t) => {
  const context = setup(t, { authorityOptions: { requireJoinCapability: true } });
  const capability = context.classroom.issueJoinCapability({
    classroomId: context.classroomId,
    route: "route-a",
    expiresAt: 2_000_000,
  });
  const valid = await admit(context, {
    studentId: "a",
    name: "甲",
    joinCapability: capability,
    route: "route-a",
  });
  assert.equal(valid.ok, true, JSON.stringify(valid));
  const missing = await admit(context, { studentId: "b", name: "乙" });
  assert.equal(missing.ok, false);
  const wrongRoute = await admit(context, {
    studentId: "c",
    name: "丙",
    joinCapability: capability,
    route: "route-b",
  });
  assert.equal(wrongRoute.ok, false);
  const expiredCapability = context.classroom.issueJoinCapability({
    classroomId: context.classroomId,
    route: "route-a",
    expiresAt: 1_000_100,
  });
  context.advance(200);
  const expired = await admit(context, {
    studentId: "d",
    name: "丁",
    joinCapability: expiredCapability,
    route: "route-a",
  });
  assert.equal(expired.ok, false);
  context.classroom.revokeJoinCapabilities(context.classroomId);
  const revoked = await admit(context, {
    studentId: "e",
    name: "戊",
    joinCapability: capability,
    route: "route-a",
  });
  assert.equal(revoked.ok, false);
  // Authenticated resume does not need a capability.
  const resumed = await admit(context, {
    resumeCredential: valid.resumeCredential,
    socketId: "resume-socket",
  });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
});

test("pending operations past the retry horizon are expired, surfaced and never replayed", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c2c-pending-"));
  const file = path.join(dir, "classroom.json");
  const classroom = new Classroom(file);
  classroom.act("create", { title: "pending" });
  classroom.act("importRoster", { records: [{ id: "001", name: "示例甲" }] });
  classroom.act("publish", { title: "练习", minutes: 30, html: "", css: "" });
  const exercise = classroom.s.classes.at(-1).exercises.at(-1).id;
  const authority = createClassroomAuthority({
    classroom,
    gateway: new Gateway(classroom),
    options: { reconnectGraceMs: 0 },
  });
  const host = await startTeacherTransport({ authority, port: 0 });
  t.after(async () => {
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  });
  const store = new Map();
  const credentials = {
    resumeCredential: "",
    admissionId: "",
    getResumeCredential() {
      return this.resumeCredential;
    },
    setResumeCredential(value) {
      this.resumeCredential = value;
    },
    getAdmissionId() {
      return this.admissionId;
    },
    setAdmissionId(value) {
      this.admissionId = value;
    },
  };
  const client = createClassroomTransportClient({
    endpoint: `http://127.0.0.1:${host.port}`,
    credentialStore: credentials,
    pendingStore: store,
    limits: { pendingRetentionMs: 1000 },
    allowLoopbackHttp: true,
  });
  t.after(() => client.close());
  client.connect();
  const deadline = Date.now() + 5000;
  while (!client.getState().connected && Date.now() < deadline) await sleep(25);
  const joined = await client.join({
    classroomId: classroom.s.classes.at(-1).id,
    operationId: "join-1",
    admissionId: "adm-" + "x".repeat(40),
    studentId: "unknown-1",
    name: "旁听",
  });
  assert.equal(joined.ok, true, JSON.stringify(joined));
  assert.match(credentials.resumeCredential, /^[a-f0-9]{64}$/);
  // Seed an old uncertain mutation that must not be replayed.
  store.set(`pending-old:1`, {
    envelope: {
      version: 1,
      requestId: "old",
      operationId: "old",
      operation: "draft",
      args: { exercise, html: "<h1>过期</h1>", css: "", version: 1 },
    },
    status: "uncertain",
    at: Date.now() - 5000,
    classroomId: classroom.s.classes.at(-1).id,
    identityRef: client.getState().identityRef,
  });
  // Seed a definite rejection: unknown exercise.
  store.set(`pending-bad:1`, {
    envelope: {
      version: 1,
      requestId: "bad",
      operationId: "bad",
      operation: "draft",
      args: { exercise: "missing", html: "<h1>x</h1>", css: "", version: 1 },
    },
    status: "uncertain",
    at: Date.now(),
    classroomId: classroom.s.classes.at(-1).id,
    identityRef: client.getState().identityRef,
  });
  const resumed = await client.resumeAndSync({
    classroomId: classroom.s.classes.at(-1).id,
  });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
  const unresolved = client.getUnresolved();
  assert.equal(unresolved.expired.length, 1, JSON.stringify(unresolved));
  assert.ok(unresolved.rejected.length >= 1, JSON.stringify(unresolved));
  assert.equal(store.size, 0);
  assert.deepEqual(
    classroom.s.classes.at(-1).exercises.at(-1).drafts,
    {},
    "expired or rejected pending work is never silently applied",
  );
});
