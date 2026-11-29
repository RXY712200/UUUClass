// Focused D3 preparation: ordinary authenticated loopback classroom lifecycle.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createClassroomAuthority } from "./integration/authority.mjs";
import { startTeacherTransport } from "./integration/teacher-host.mjs";
import { createJoinBundle } from "./integration/join-bundle.mjs";
import { createClassroomTransportClient } from "./modules/classroom-transport/src/transport.mjs";

const require = createRequire(import.meta.url);
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
const { createMaintenance } = require("./maintenance.cjs");
const { configPath } = require("./maintenance.cjs");

function provision(dir, password) {
  const crypto = require("node:crypto");
  const salt = crypto.randomBytes(16);
  const N = 16384, r = 8, p = 1;
  const hash = crypto.scryptSync(password, salt, 32, { N, r, p, maxmem: 128 * 1024 * 1024 });
  fs.writeFileSync(configPath(dir), JSON.stringify({ enabled: true, salt: salt.toString("base64"), hash: hash.toString("base64"), N, r, p }));
}
async function waitFor(fn, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); }
  return false;
}
test("ordinary two-student lifecycle ends, preserves work, and starts clean", { timeout: 25000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-d3-life-"));
  const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
  classroom.act("create", { title: "lifecycle" });
  classroom.act("importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
  const gateway = new Gateway(classroom);
  const authority = await createClassroomAuthority({ classroom, gateway, options: { requireJoinCapability: true, reconnectGraceMs: 1000 } });
  const tls = { key: fs.readFileSync("integration/fixtures/tls/teacher-key.pem"), cert: fs.readFileSync("integration/fixtures/tls/teacher-cert.pem") };
  const host = await startTeacherTransport({ authority, port: 0, tls });
  const maintenance = createMaintenance({ userData: dir });
  provision(dir, "owner-test-password");
  maintenance.bindClassroom(classroom);
  maintenance.activate("owner-test-password", classroom.current().id);
  const clients = [];
  const makeClient = () => {
    const store = { resumeCredential: "", admissionId: "", getResumeCredential() { return this.resumeCredential; }, setResumeCredential(v) { this.resumeCredential = v; }, getAdmissionId() { return this.admissionId; }, setAdmissionId(v) { this.admissionId = v; }, clear() { this.resumeCredential = ""; } };
    const client = createClassroomTransportClient({ endpoint: host.endpoint, credentialStore: store, socketOptions: { ca: [tls.cert] } });
    clients.push(client); return client;
  };
  async function join(client, id, name, operationId) {
    client.connect();
    assert.ok(await waitFor(() => client.getState().connected));
    const capability = classroom.issueJoinCapability({ classroomId: classroom.current().id, route: "d3", expiresAt: Date.now() + 600000 });
    const bundle = createJoinBundle({ endpoint: host.endpoint, classroomId: classroom.current().id, certificatePem: tls.cert.toString(), expiresAt: Date.now() + 600000, route: "d3", joinCapability: capability });
    const joined = await client.join({ classroomId: bundle.classroomId, operationId, admissionId: id.padEnd(40, "x"), studentId: id, name, joinCapability: capability, route: "d3" });
    assert.equal(joined.ok, true, JSON.stringify(joined));
    return joined;
  }
  try {
    const c1 = makeClient(), c2 = makeClient();
    const j1 = await join(c1, "001", "alpha", "join-1");
    const j2 = await join(c2, "002", "beta", "join-2");
    assert.equal(j1.result.snapshot.identity.id, "001");
    assert.equal(j2.result.snapshot.identity.id, "002");
    gateway.command("teacher", 0, "publish", { title: "work", minutes: 30, html: "<h1>q</h1>", css: "" });
    const exercise = classroom.current().exercises.at(-1).id;
    const token1 = j1.result.sessionToken;
    const draft = await c1.command({ operation: "draft", args: { id: "001", token: token1, exercise, html: "<h1>kept</h1>", css: "", version: 1 }, requestId: "draft-1", operationId: "draft-1" });
    assert.equal(draft.ok, true, JSON.stringify(draft));
    const submit = await c1.command({ operation: "submit", args: { id: "001", token: token1, exercise, html: "<h1>submitted</h1>", css: "", version: 2 }, requestId: "submit-1", operationId: "submit-1" });
    assert.equal(submit.ok, true, JSON.stringify(submit));
    assert.equal(classroom.current().exercises.at(-1).submissions["001"].html, "<h1>submitted</h1>");
    gateway.command("teacher", 0, "end", {});
    assert.equal(maintenance.status().active, false, "direct teacher end clears maintenance");
    const rejected = await c1.command({ operation: "submit", args: { id: "001", token: token1, exercise, html: "<h1>after</h1>", css: "", version: 3 }, requestId: "submit-after", operationId: "submit-after" });
    assert.equal(rejected.ok, false, "ended classroom rejects later submission");
    const endedClass = classroom.s.classes.at(-1);
    assert.equal(endedClass.ended !== undefined, true);
    assert.equal(endedClass.exercises.at(-1).submissions["001"].html, "<h1>submitted</h1>", "committed work unchanged");
    assert.equal(endedClass.exercises.at(-1).submissions["001"]?.html ?? endedClass.exercises.at(-1).drafts["001"]?.html, "<h1>submitted</h1>");
    gateway.command("teacher", 0, "create", { title: "second" });
    gateway.command("teacher", 0, "importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
    assert.equal(maintenance.status().active, false, "new classroom starts without maintenance grant");
    assert.equal(classroom.current().windowPolicy.global, false);
    assert.deepEqual(classroom.current().windowPolicy.overrides, {});
    assert.deepEqual(classroom.current().sessions, {});
    const c3 = makeClient();
    const j3 = await join(c3, "001", "alpha", "join-3");
    assert.equal(j3.result.snapshot.identity.id, "001");
    assert.equal(classroom.current().windowPolicy.global, false);
    assert.deepEqual(classroom.current().maintenanceAudit, []);
  } finally {
    clients.forEach((client) => client.close());
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
