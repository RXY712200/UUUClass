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
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});

test("teacher countdown duration applies to attendance and both check triggers", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-duration-"));
  try {
    let now = 1000000;
    const domain = new Classroom(path.join(dir, "classroom.json"), () => now, {});
    const gateway = new Gateway(domain);
    domain.act("create", { title: "duration" });
    assert.equal(domain.act("state").classes.at(-1).checkDurationSeconds, 10);
    for (const seconds of [0, -5, 1.5, "10", 86401])
      assert.throws(() => domain.act("setCheckDuration", { seconds }), /Invalid check duration/);
    gateway.command("teacher", 0, "setCheckDuration", { seconds: 25 });
    assert.equal(domain.act("state").classes.at(-1).checkDurationSeconds, 25);
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const joined = gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    assert.equal(joined.identity.id, "001");

    const started = now;
    gateway.command("teacher", 0, "attendance", {});
    const round = domain.s.classes.at(-1).attendance.at(-1);
    assert.equal(round.until, started + 25000);
    const studentState = gateway.command("student", 1, "state", { id: "001", token: "t1" });
    assert.equal(studentState.classes.at(-1).attendance.at(-1).until, round.until);
    gateway.command("student", 1, "confirm", { id: "001", token: "t1", check: round.id });
    now = round.until;
    domain.act("state");
    assert.equal(domain.s.classes.at(-1).attendance.at(-1).closed, round.until);
    assert.throws(
      () => gateway.command("student", 1, "confirm", { id: "001", token: "t1", check: round.id }),
      /expired|No open attendance check/,
    );

    const manualStarted = now;
    gateway.command("teacher", 0, "check", { trigger: "manual" });
    const manual = domain.s.classes.at(-1).checks.at(-1);
    assert.equal(manual.until, manualStarted + 25000);
    now = manual.until;
    domain.act("state");
    const autoStarted = now;
    gateway.command("teacher", 0, "check", { trigger: "automatic", participants: ["001"] });
    const automatic = domain.s.classes.at(-1).checks.at(-1);
    assert.equal(automatic.trigger, "automatic");
    assert.equal(automatic.until, autoStarted + 25000);

    gateway.command("teacher", 0, "setCheckDuration", { seconds: 5 });
    const nextStarted = now;
    gateway.command("teacher", 0, "attendance", {});
    assert.equal(domain.s.classes.at(-1).attendance.at(-1).until, nextStarted + 5000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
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
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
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
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});

test("manual check crosses the local transport with two students", { timeout: 15000 }, async () => {
  const { createClassroomAuthority } = await import("./integration/authority.mjs");
  const { startTeacherTransport } = await import("./integration/teacher-host.mjs");
  const { createClassroomTransportClient } = await import("./modules/classroom-transport/src/transport.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-check-transport-"));
  const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
  domain.act("create", { title: "check transport" });
  domain.act("importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
  const gateway = new Gateway(domain);
  const authority = await createClassroomAuthority({ classroom: domain, gateway, options: { requireJoinCapability: false } });
  const host = await startTeacherTransport({ authority, port: 0, tls: null });
  const makeStore = () => ({ resumeCredential: "", admissionId: "", getResumeCredential() { return this.resumeCredential; }, setResumeCredential(v) { this.resumeCredential = v; }, getAdmissionId() { return this.admissionId; }, setAdmissionId(v) { this.admissionId = v; }, clear() { this.resumeCredential = ""; } });
  const store1 = makeStore(), store2 = makeStore();
  const client1 = createClassroomTransportClient({ endpoint: host.endpoint, credentialStore: store1, allowLoopbackHttp: true });
  const client2 = createClassroomTransportClient({ endpoint: host.endpoint, credentialStore: store2, allowLoopbackHttp: true });
  const waitConnected = async (client) => {
    const deadline = Date.now() + 5000;
    while (!client.getState().connected && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    assert.equal(client.getState().connected, true);
  };
  try {
    client1.connect(); client2.connect();
    await waitConnected(client1); await waitConnected(client2);
    const j1 = await client1.join({ classroomId: domain.current().id, operationId: "j1", admissionId: "a".repeat(40), studentId: "001", name: "alpha" });
    const j2 = await client2.join({ classroomId: domain.current().id, operationId: "j2", admissionId: "b".repeat(40), studentId: "002", name: "beta" });
    assert.equal(j1.ok, true, JSON.stringify(j1));
    assert.equal(j2.ok, true, JSON.stringify(j2));
    store1.setResumeCredential(j1.result.resumeCredential || "");
    store2.setResumeCredential(j2.result.resumeCredential || "");
    const teacher = gateway.command("teacher", 0, "check", { trigger: "manual" });
    const check = teacher.classes.at(-1).checks.at(-1);
    for (const [client, id, token, op] of [[client1, "001", j1.result.sessionToken, "a"], [client2, "002", j2.result.sessionToken, "b"]]) {
      const ack = await client.command({ operation: "checkAck", args: { id, token, check: check.id }, requestId: `req-ack-${op}`, operationId: `op-ack-${op}` });
      assert.equal(ack.ok, true, JSON.stringify(ack));
    }
    client1.close();
    await new Promise((r) => setTimeout(r, 150));
    const still = await client2.command({ operation: "state", args: {}, requestId: "req-state-2", operationId: "op-state-2" });
    assert.equal(still.ok, true, JSON.stringify(still));
    const live = domain.current().checks.at(-1);
    live.until = Date.now() - 1;
    domain.tick();
    assert.equal(live.outcomes["001"], "unknown");
    assert.equal(live.outcomes["002"], "missed");
    const frozen = structuredClone(live.outcomes);
    client1.connect();
    await waitConnected(client1);
    domain.tick();
    assert.deepEqual(domain.current().checks.at(-1).outcomes, frozen);
  } finally {
    client1.close(); client2.close();
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});
