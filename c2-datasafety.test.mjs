// C.2 narrow data-safety closure tests (roadmap section 60.1):
// identity-scoped durable pending work, durable full-payload archive, and
// versioned network drafts with an honest immutable-submit outcome.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createClassroomAuthority } from "./integration/authority.mjs";
import { startTeacherTransport } from "./integration/teacher-host.mjs";
import { createJoinBundle } from "./integration/join-bundle.mjs";
import {
  ScopedPendingStore,
  pendingScopeKey,
  filterOwnedArchive,
} from "./integration/student-client.mjs";
import {
  createClassroomTransportClient,
  ErrorCode,
} from "./modules/classroom-transport/src/transport.mjs";

const require = createRequire(import.meta.url);
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
const CERT = "integration/fixtures/tls/teacher-cert.pem";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const secret = (label) => ("adm-" + label + "x".repeat(40)).slice(0, 48);

function teacher(t, { classroomOptions = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-ds-"));
  const file = path.join(dir, "classroom.json");
  const classroom = new Classroom(file, Date.now, classroomOptions);
  classroom.act("create", { title: "data-safety" });
  classroom.act("importRoster", { records: [{ id: "001", name: "示例甲" }] });
  classroom.act("publish", { title: "练习", minutes: 30, html: "", css: "" });
  const authority = createClassroomAuthority({
    classroom,
    gateway: new Gateway(classroom),
    options: { reconnectGraceMs: 0 },
  });
  t.after(() => {
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  });
  return {
    classroom,
    authority,
    dir,
    exercise: classroom.s.classes.at(-1).exercises.at(-1).id,
    classroomId: classroom.s.classes.at(-1).id,
  };
}
function memoryCredentialStore() {
  return {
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
}
async function connectClient(t, endpoint, store, credentials) {
  const client = createClassroomTransportClient({
    endpoint,
    credentialStore: credentials || memoryCredentialStore(),
    pendingStore: store,
    allowLoopbackHttp: true,
  });
  t.after(() => client.close());
  client.connect();
  const deadline = Date.now() + 5000;
  while (!client.getState().connected && Date.now() < deadline) await sleep(25);
  return client;
}

test("network drafts require an explicit positive version while the local domain path stays legacy-compatible", async (t) => {
  const context = teacher(t);
  const host = await startTeacherTransport({ authority: context.authority, port: 0 });
  t.after(() => host.close());
  const store = new Map();
  const client = createClassroomTransportClient({
    endpoint: `http://127.0.0.1:${host.port}`,
    credentialStore: memoryCredentialStore(),
    pendingStore: store,
    limits: { maxPendingCommands: 1 },
    allowLoopbackHttp: true,
  });
  t.after(() => client.close());
  client.connect();
  const deadline = Date.now() + 5000;
  while (!client.getState().connected && Date.now() < deadline) await sleep(25);
  const joined = await client.join({
    classroomId: context.classroomId,
    operationId: "join-v",
    admissionId: secret("v"),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(joined.ok, true, JSON.stringify(joined));
  const missing = await client.command({
    operation: "draft",
    operationId: "draft-noversion",
    args: { exercise: context.exercise, html: "<h1>x</h1>", css: "" },
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, ErrorCode.MALFORMED_REQUEST);
  const zero = await client.command({
    operation: "draft",
    operationId: "draft-zeroversion",
    args: { exercise: context.exercise, html: "<h1>x</h1>", css: "", version: 0 },
  });
  assert.equal(zero.ok, false);
  assert.equal(zero.error.code, ErrorCode.MALFORMED_REQUEST);
  const versioned = await client.command({
    operation: "draft",
    operationId: "draft-versioned",
    args: { exercise: context.exercise, html: "<h1>ok</h1>", css: "", version: 1 },
  });
  assert.equal(versioned.ok, true, JSON.stringify(versioned));
  // Local/legacy domain behavior is preserved: the domain still accepts an
  // unversioned draft from the trusted local window path.
  const current = context.classroom.s.classes.at(-1);
  const localToken = current.sessions["001"];
  assert.ok(localToken);
  assert.doesNotThrow(() =>
    context.classroom.act("draft", {
      id: "001",
      token: localToken,
      exercise: context.exercise,
      html: "<h1>legacy</h1>",
      css: "",
    }),
  );
});

test("pending work from another authenticated identity is quarantined, never replayed", async (t) => {
  const context = teacher(t);
  const host = await startTeacherTransport({ authority: context.authority, port: 0 });
  t.after(() => host.close());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-ds-pending-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const pendingFile = path.join(dir, "pending.json");
  const sharedStore = new ScopedPendingStore(pendingFile, 16, 50);
  const firstCredentials = memoryCredentialStore();
  const first = await connectClient(
    t,
    `http://127.0.0.1:${host.port}`,
    sharedStore,
    firstCredentials,
  );
  const joinedA = await first.join({
    classroomId: context.classroomId,
    operationId: "join-a",
    admissionId: secret("a"),
    studentId: "unknown-A",
    name: "甲",
  });
  assert.equal(joinedA.ok, true);
  const identityA = joinedA.result.identityRef;
  assert.ok(identityA);
  // A durable uncertain entry belonging to identity A.
  sharedStore.set(`key-a`, {
    envelope: {
      version: 1,
      requestId: "a",
      operationId: "op-a",
      operation: "draft",
      args: { exercise: context.exercise, html: "<h1>A-private</h1>", css: "", version: 1 },
    },
    status: "uncertain",
    at: Date.now(),
    classroomId: context.classroomId,
    identityRef: identityA,
  });
  first.close();
  // A second student on the same device/store authenticates as identity B.
  const secondCredentials = memoryCredentialStore();
  const second = await connectClient(
    t,
    `http://127.0.0.1:${host.port}`,
    sharedStore,
    secondCredentials,
  );
  const joinedB = await second.join({
    classroomId: context.classroomId,
    operationId: "join-b",
    admissionId: secret("b"),
    studentId: "unknown-B",
    name: "乙",
  });
  assert.equal(joinedB.ok, true);
  assert.notEqual(joinedB.result.identityRef, identityA);
  const resumed = await second.resumeAndSync({ classroomId: context.classroomId });
  assert.equal(resumed.ok, true, JSON.stringify(resumed));
  assert.equal(sharedStore.size, 0, "A's pending entry is not left for B to send");
  const archive = sharedStore.listArchive();
  assert.equal(archive.length, 1);
  assert.equal(archive[0].reason, "quarantined-identity");
  assert.equal(archive[0].entry.envelope.args.html, "<h1>A-private</h1>");
  const drafts = context.classroom.s.classes.at(-1).exercises.at(-1).drafts;
  assert.equal(
    Object.values(drafts).some((draft) => draft.html.includes("A-private")),
    false,
    "A's payload was never applied under B's session",
  );
});

test("expired and rejected work is archived with its full payload across restart and explicitly dismissible", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-ds-archive-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const file = path.join(dir, "pending.json");
  const store = new ScopedPendingStore(file, 16, 2);
  const entry = {
    envelope: {
      version: 1,
      requestId: "old",
      operationId: "op-old",
      operation: "draft",
      args: { exercise: "e", html: "<h1>完整内容</h1>", css: "h1{color:red}", version: 3 },
    },
    status: "uncertain",
    at: Date.now() - 1000,
    classroomId: "c",
    identityRef: "ref",
  };
  assert.equal(store.archive(entry, "expired"), true);
  assert.equal(store.archive({ ...entry, at: Date.now() }, "rejected", { message: "stale" }), true);
  assert.equal(store.archive(entry, "expired"), false, "archive is bounded and fails closed");
  store.archiveFull = true;
  // The archived payloads survive a restart with full content.
  const reopened = new ScopedPendingStore(file, 16, 2);
  const archived = reopened.listArchive();
  assert.equal(archived.length, 2);
  assert.equal(archived[0].entry.envelope.args.html, "<h1>完整内容</h1>");
  assert.equal(archived[0].entry.envelope.args.css, "h1{color:red}");
  assert.equal(reopened.dismiss(archived[0].id), true);
  assert.equal(reopened.listArchive().length, 1);
  assert.equal(reopened.dismiss("missing"), false);
});

test("a repeated submit of an immutable snapshot is reported as immutable, not as a new receipt", async (t) => {
  const context = teacher(t);
  const admitted = await context.authority.admitJoin({
    classroomId: context.classroomId,
    admissionId: secret("immutable"),
    studentId: "001",
    name: "示例甲",
  });
  const session = {
    sessionId: admitted.sessionId,
    classroomId: context.classroomId,
    generation: admitted.generation,
  };
  const submit = (operationId, version) =>
    context.authority.command({
      session,
      operationId,
      operation: "submit",
      args: { exercise: context.exercise, html: "<h1>唯一作品</h1>", css: "", version },
    });
  const first = await submit("submit-first", 1);
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.immutable, false);
  const receiptsAfterFirst = Object.values(context.classroom.s.receipts).filter(
    (receipt) => receipt.operation === "submit",
  ).length;
  const second = await submit("submit-second", 2);
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal(second.immutable, true, "the repeated submit is an immutable outcome");
  assert.equal(second.duplicate, false);
  assert.equal(
    Object.values(context.classroom.s.receipts).filter(
      (receipt) => receipt.operation === "submit",
    ).length,
    receiptsAfterFirst,
    "the immutable outcome does not fabricate a new receipt",
  );
  assert.equal(
    context.classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].html,
    "<h1>唯一作品</h1>",
  );
});

test("the pending scope survives a route refresh but separates teacher and classroom", () => {
  const certificatePem = fs.readFileSync(CERT, "utf8");
  const base = {
    version: 1,
    classroomId: "classroom-1",
    certificatePem,
    expiresAt: Date.now() + 60000,
  };
  const bundleA = createJoinBundle({ ...base, endpoint: "https://127.0.0.1:40001" });
  const bundleRefresh = createJoinBundle({ ...base, endpoint: "https://127.0.0.1:40002" });
  const otherClassroom = createJoinBundle({
    ...base,
    classroomId: "classroom-2",
    endpoint: "https://127.0.0.1:40001",
  });
  assert.equal(pendingScopeKey(bundleA), pendingScopeKey(bundleRefresh));
  assert.notEqual(pendingScopeKey(bundleA), pendingScopeKey(otherClassroom));
});
