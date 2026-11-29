// Roadmap section 65.1: ordinary-student archive ownership filter and
// read-only state not blocked by mutation-queue limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createClassroomAuthority } from "./integration/authority.mjs";
import { startTeacherTransport } from "./integration/teacher-host.mjs";
import { filterOwnedArchive } from "./integration/student-client.mjs";
import {
  createClassroomTransportClient,
  ErrorCode,
} from "./modules/classroom-transport/src/transport.mjs";

const require = createRequire(import.meta.url);
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("the ordinary archive view/dismiss is limited to the current authenticated identity and classroom", () => {
  const entry = (identityRef, classroomId, html) => ({
    id: identityRef + "-" + classroomId,
    reason: "expired",
    at: 1,
    entry: {
      envelope: { operation: "draft", args: { html } },
      classroomId,
      identityRef,
    },
  });
  const items = [
    entry("identity-a", "class-1", "A"),
    entry("identity-b", "class-1", "B"),
    entry("", "class-1", "unbound"),
    entry("identity-a", "class-2", "A-other-class"),
  ];
  const owned = filterOwnedArchive(items, {
    classroomId: "class-1",
    identityRef: "identity-a",
  });
  assert.deepEqual(owned.map((item) => item.entry.envelope.args.html), ["A"]);
  assert.deepEqual(filterOwnedArchive(items, { classroomId: "class-1", identityRef: "" }), []);
  assert.equal(
    filterOwnedArchive(items, { classroomId: "class-1", identityRef: "identity-c" }).length,
    0,
  );
});

test("read-only state is not blocked by a full pending queue or archive", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-ro-"));
  const classroom = new Classroom(path.join(dir, "classroom.json"));
  classroom.act("create", { title: "ro" });
  classroom.act("importRoster", { records: [{ id: "001", name: "示例甲" }] });
  classroom.act("publish", { title: "练习", minutes: 30, html: "", css: "" });
  const exercise = classroom.s.classes.at(-1).exercises.at(-1).id;
  const classroomId = classroom.s.classes.at(-1).id;
  const authority = createClassroomAuthority({
    classroom,
    gateway: new Gateway(classroom),
    options: { reconnectGraceMs: 0 },
  });
  const host = await startTeacherTransport({ authority, port: 0 });
  t.after(async () => {
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const store = new Map();
  store.set("blocker", {
    envelope: { version: 1, requestId: "b", operationId: "b", operation: "draft", args: {} },
    status: "uncertain",
    at: Date.now(),
    classroomId,
    identityRef: "x",
  });
  store.archiveFull = true;
  const client = createClassroomTransportClient({
    endpoint: `http://127.0.0.1:${host.port}`,
    credentialStore: {
      getResumeCredential: () => "",
      setResumeCredential: () => {},
      getAdmissionId: () => "",
      setAdmissionId: () => {},
    },
    pendingStore: store,
    limits: { maxPendingCommands: 1 },
    allowLoopbackHttp: true,
  });
  t.after(() => client.close());
  client.connect();
  const deadline = Date.now() + 5000;
  while (!client.getState().connected && Date.now() < deadline) await sleep(25);
  const joined = await client.join({
    classroomId,
    operationId: "join-ro",
    admissionId: "adm-" + "y".repeat(40),
    studentId: "001",
    name: "示例甲",
  });
  assert.equal(joined.ok, true, JSON.stringify(joined));
  const state = await client.command({
    operation: "state",
    operationId: "state-ro",
    args: {},
  });
  assert.equal(state.ok, true, JSON.stringify(state));
  const mutation = await client.command({
    operation: "draft",
    operationId: "draft-blocked",
    args: { exercise, html: "<h1>x</h1>", css: "", version: 1 },
  });
  assert.equal(mutation.ok, false);
  assert.equal(mutation.error.code, ErrorCode.RATE_LIMITED);
});
