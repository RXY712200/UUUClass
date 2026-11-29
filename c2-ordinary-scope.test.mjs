// Roadmap section 67.1: authenticated read-only state poll is non-persistent.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createClassroomAuthority } from "./integration/authority.mjs";
import { startTeacherTransport } from "./integration/teacher-host.mjs";
import { ScopedPendingStore } from "./integration/student-client.mjs";
import { createClassroomTransportClient } from "./modules/classroom-transport/src/transport.mjs";

const require = createRequire(import.meta.url);
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("read-only state works on a full persistent queue and never persists or archives", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-ro2-"));
  const classroom = new Classroom(path.join(dir, "classroom.json"));
  classroom.act("create", { title: "ro" });
  classroom.act("importRoster", { records: [{ id: "001", name: "示例甲" }] });
  classroom.act("publish", { title: "练习", minutes: 30, html: "", css: "" });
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
  const pendingFile = path.join(dir, "pending.json");
  const store = new ScopedPendingStore(pendingFile, 16, 50);
  for (let index = 0; index < 16; index++)
    store.set(`key-${index}`, {
      envelope: { version: 1, requestId: `r${index}`, operationId: `o${index}`, operation: "draft", args: {} },
      status: "uncertain",
      at: Date.now(),
      classroomId,
      identityRef: "x",
    });
  const before = fs.readFileSync(pendingFile, "utf8");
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
    limits: { maxPendingCommands: 16, ackTimeoutMs: 500 },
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
  const state = await client.command({ operation: "state", operationId: "state-ro", args: {} });
  assert.equal(state.ok, true, JSON.stringify(state));
  assert.equal(store.size, 16, "a state read must not add a pending entry");
  assert.equal(store.listArchive().length, 0, "a state read must not archive");
  assert.equal(fs.readFileSync(pendingFile, "utf8"), before, "the durable store is unchanged");
  // A timed-out read also leaves no durable entry.
  await host.close();
  client.connect();
  await sleep(50);
  const timedOut = await client.command({ operation: "state", operationId: "state-timeout", args: {} });
  assert.equal(timedOut.ok, false);
  assert.equal(store.size, 16);
  assert.equal(store.listArchive().length, 0);
  assert.equal(fs.readFileSync(pendingFile, "utf8"), before);
});

test("the ordinary archive view is limited to the current authenticated identity and classroom", async () => {
  const { filterOwnedArchive } = await import("./integration/student-client.mjs");
  const entry = (identityRef, classroomId, html) => ({
    id: identityRef + "-" + classroomId,
    reason: "expired",
    at: 1,
    entry: { envelope: { operation: "draft", args: { html } }, classroomId, identityRef },
  });
  const items = [
    entry("identity-a", "class-1", "A"),
    entry("identity-b", "class-1", "B"),
    entry("", "class-1", "unbound"),
    entry("identity-a", "class-2", "A-other-class"),
  ];
  const owned = filterOwnedArchive(items, { classroomId: "class-1", identityRef: "identity-a" });
  assert.deepEqual(owned.map((item) => item.entry.envelope.args.html), ["A"]);
  assert.deepEqual(filterOwnedArchive(items, { classroomId: "class-1", identityRef: "" }), []);
  assert.equal(filterOwnedArchive(items, { classroomId: "class-1", identityRef: "identity-c" }).length, 0);
});
