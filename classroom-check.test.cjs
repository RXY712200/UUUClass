const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
const { createDiagnostics } = require("./diagnostics.cjs");

test("teacher classroom check records delivery, confirmation and decline", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-check-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "check" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const gateway = new Gateway(domain);
    const joined = gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    assert.equal(joined.identity.id, "001");
    const teacherView = gateway.command("teacher", 0, "check", { trigger: "manual" });
    const check = teacherView.classes.at(-1).checks.at(-1);
    assert.equal(check.trigger, "manual");
    assert.equal(check.until > check.started, true);
    const asked = gateway.command("student", 1, "state", { id: "001", token: "t1" });
    assert.equal(asked.check.id, check.id);
    gateway.command("student", 1, "checkAck", { id: "001", token: "t1", check: check.id });
    gateway.command("student", 1, "checkRespond", { id: "001", token: "t1", check: check.id, decision: "confirm" });
    const current = domain.s.classes.at(-1).checks.at(-1);
    assert.ok(current.delivered["001"]);
    assert.ok(current.confirmed["001"]);
    assert.equal(domain.act("state").classes.at(-1).checks.length, 1);
    current.until = Date.now() - 1;
    assert.throws(
      () => gateway.command("student", 1, "checkRespond", { id: "001", token: "t1", check: check.id, decision: "confirm" }),
      /expired/,
    );
    const auto = gateway.command("teacher", 0, "check", { trigger: "automatic", participants: ["001", "missing"] });
    const autoCheck = auto.classes.at(-1).checks.at(-1);
    assert.deepEqual(autoCheck.participants, ["001"]);
    gateway.command("student", 1, "checkRespond", { id: "001", token: "t1", check: autoCheck.id, decision: "decline" });
    gateway.command("student", 1, "checkRespond", { id: "001", token: "t1", check: autoCheck.id, decision: "confirm" });
    const after = domain.s.classes.at(-1).checks.at(-1);
    assert.ok(after.declined["001"]);
    assert.equal(after.confirmed["001"], undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("diagnostics persist metadata, redact unknown fields and rotate", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-diag-"));
  try {
    const log = createDiagnostics({ userData: dir, role: "teacher", version: "0.1.0" });
    log.log("info", "app", "startup", { phase: "ready", studentName: "secret" });
    const text = fs.readFileSync(log.file, "utf8");
    assert.match(text, /"component":"app"/);
    assert.doesNotMatch(text, /secret/);
    fs.writeFileSync(log.file, "x".repeat(600 * 1024));
    log.log("warn", "relay", "stopped", { relayReady: false });
    assert.ok(fs.existsSync(log.file + ".1"));
    const exportFile = path.join(dir, "export.log");
    log.exportTo(exportFile);
    assert.ok(fs.existsSync(exportFile));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("check outcomes freeze at deadline and survive disconnect", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-check-freeze-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "freeze" });
    domain.act("importRoster", { records: [{ id: "001", name: "a" }, { id: "002", name: "b" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "a", token: "t1" });
    gateway.command("student", 2, "join", { id: "002", name: "b", token: "t2" });
    gateway.command("teacher", 0, "check", { trigger: "manual" });
    const check = domain.current().checks.at(-1);
    gateway.command("student", 1, "checkAck", { id: "001", token: "t1", check: check.id });
    check.until = Date.now() - 1;
    domain.tick();
    assert.equal(check.outcomes["001"], "missed");
    assert.equal(check.outcomes["002"], "unknown");
    const frozen = structuredClone(check.outcomes);
    gateway.command("teacher", 0, "disconnect", { id: "001", token: domain.current().sessions["001"] });
    gateway.command("teacher", 0, "disconnect", { id: "002", token: domain.current().sessions["002"] });
    domain.tick();
    assert.deepEqual(domain.current().checks.at(-1).outcomes, frozen);
    const reloaded = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    assert.deepEqual(reloaded.current().checks.at(-1).outcomes, frozen);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("manual check crosses the local transport", { timeout: 15000 }, async () => {
  const { createClassroomAuthority } = await import("./integration/authority.mjs");
  const { startTeacherTransport } = await import("./integration/teacher-host.mjs");
  const { createClassroomTransportClient } = await import("./modules/classroom-transport/src/transport.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-check-transport-"));
  const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
  domain.act("create", { title: "check transport" });
  domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
  const gateway = new Gateway(domain);
  const authority = await createClassroomAuthority({ classroom: domain, gateway, options: { requireJoinCapability: false } });
  const host = await startTeacherTransport({ authority, port: 0, tls: null });
  const store = { resumeCredential: "", admissionId: "", getResumeCredential() { return this.resumeCredential; }, setResumeCredential(v) { this.resumeCredential = v; }, getAdmissionId() { return this.admissionId; }, setAdmissionId(v) { this.admissionId = v; }, clear() { this.resumeCredential = ""; } };
  const client = createClassroomTransportClient({ endpoint: host.endpoint, credentialStore: store, allowLoopbackHttp: true });
  try {
    client.connect();
    const deadline = Date.now() + 5000;
    while (!client.getState().connected && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    assert.equal(client.getState().connected, true);
    const joined = await client.join({ classroomId: domain.current().id, operationId: "j1", admissionId: "a".repeat(40), studentId: "001", name: "alpha" });
    assert.equal(joined.ok, true, JSON.stringify(joined));
    const token = joined.result.sessionToken;
    const teacher = gateway.command("teacher", 0, "check", { trigger: "manual" });
    const check = teacher.classes.at(-1).checks.at(-1);
    const state = await client.command({ operation: "state", args: {}, requestId: "req-state", operationId: "op-state" });
    assert.equal(state.result.check.id, check.id);
    const ack = await client.command({ operation: "checkAck", args: { id: "001", token, check: check.id }, requestId: "req-ack", operationId: "op-ack" });
    assert.equal(ack.ok, true, JSON.stringify(ack));
    const reply = await client.command({ operation: "checkRespond", args: { id: "001", token, check: check.id, decision: "confirm" }, requestId: "req-reply", operationId: "op-reply" });
    assert.equal(reply.ok, true, JSON.stringify(reply));
    assert.ok(domain.current().checks.at(-1).confirmed["001"]);
  } finally {
    client.close();
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
