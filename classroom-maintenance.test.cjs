const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
const { createMaintenance, configPath } = require("./maintenance.cjs");
const { buildStatistics, renderStatisticsHtml, statusText } = require("./statistics.cjs");
const { maintenancePayload } = require("./maintenance-payload.js");
const { registerMaintenanceIpc } = require("./maintenance-ipc.cjs");

function provision(dir, password, enabled = true) {
  const salt = crypto.randomBytes(16);
  const N = 16384, r = 8, p = 1;
  const hash = crypto.scryptSync(password, salt, 32, { N, r, p, maxmem: 128 * 1024 * 1024 });
  fs.writeFileSync(configPath(dir), JSON.stringify({ enabled, salt: salt.toString("base64"), hash: hash.toString("base64"), N, r, p }));
}

test("maintenance requires owner provisioning, correct password and current classroom", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-"));
  try {
    const maintenance = createMaintenance({ userData: dir });
    assert.equal(maintenance.status().provisioned, false);
    assert.throws(() => maintenance.activate("x", "class-1"), /not provisioned/);
    provision(dir, "owner-test-password");
    assert.equal(maintenance.status().provisioned, true);
    assert.throws(() => maintenance.activate("wrong", "class-1"), /authentication failed/);
    maintenance.activate("owner-test-password", "class-1");
    assert.equal(maintenance.status().active, true);
    assert.throws(() => maintenance.requireActive("class-2"), /not active/);
    maintenance.requireActive("class-1");
    fs.unlinkSync(configPath(dir));
    assert.throws(() => maintenance.requireActive("class-1"), /provisioning was removed/);
    provision(dir, "owner-test-password");
    maintenance.activate("owner-test-password", "class-1");
    maintenance.deactivate("owner-test-password");
    assert.throws(() => maintenance.requireActive("class-1"), /not active/);
    provision(dir, "owner-test-password", false);
    assert.equal(createMaintenance({ userData: dir }).status().provisioned, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("maintenance module is staged in the portable build", () => {
  assert.match(fs.readFileSync(path.join(__dirname, "build-demo.cjs"), "utf8"), /"maintenance\.cjs"/);
});

test("authorized corrections persist before/after audit on synthetic records", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-domain-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "maintenance" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const gateway = new Gateway(domain);
    const maintenance = createMaintenance({ userData: dir });
    provision(dir, "owner-test-password");
    maintenance.activate("owner-test-password", domain.current().id);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    gateway.command("teacher", 0, "attendance", {});
    const attendance = domain.current().attendance.at(-1);
    gateway.command("teacher", 0, "check", { trigger: "manual" });
    const check = domain.current().checks.at(-1);
    check.until = Date.now() - 1;
    domain.tick();
    maintenance.applyCorrection({ classroom: domain, classroomId: domain.current().id, action: "window", payload: { studentId: "001", mode: "exempt", reason: "teacher approved" } });
    maintenance.applyCorrection({ classroom: domain, classroomId: domain.current().id, action: "connection", payload: { studentId: "001", status: "disconnected", reason: "record correction" } });
    maintenance.applyCorrection({ classroom: domain, classroomId: domain.current().id, action: "attendance", payload: { studentId: "001", check: attendance.id, value: true, reason: "verified" } });
    maintenance.applyCorrection({ classroom: domain, classroomId: domain.current().id, action: "check", payload: { studentId: "001", check: check.id, outcome: "confirmed", reason: "verified" } });
    const current = domain.current();
    assert.equal(current.windowPolicy.overrides["001"], "exempt");
    assert.equal(current.adminConnection["001"].status, "disconnected");
    assert.ok(current.attendance.at(-1).confirmations["001"]);
    assert.equal(current.checks.at(-1).outcomes["001"], "confirmed");
    assert.equal(current.maintenanceAudit.length, 4);
    assert.deepEqual(
      current.maintenanceAudit.map((item) => [item.action, item.before, item.after]),
      [["adminWindow", "follow", "exempt"], ["adminConnection", null, { status: "disconnected", at: current.adminConnection["001"].at }], ["adminAttendance", false, true], ["adminCheck", "unknown", "confirmed"]],
    );
    assert.throws(() => gateway.command("teacher", 0, "adminWindow", { studentId: "001", mode: "exempt", reason: "x" }), /owner-authorized/);
    const stats = buildStatistics(domain.current());
    assert.equal(stats.students.find((s) => s.identityId === "001").recordedStatus, "corrected-disconnected");
    assert.equal(stats.students.find((s) => s.identityId === "001").actualStatus, "online");
    maintenance.deactivate("owner-test-password");
    const reloaded = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    assert.equal(reloaded.current().maintenanceAudit.length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("renderer payloads and authorized IPC result use one unambiguous path", () => {
  const confirm = maintenancePayload("attendance", { studentId: "001", reason: "r", value: "round-1", decision: "confirm" });
  const undo = maintenancePayload("attendance", { studentId: "001", reason: "r", value: "round-1", decision: "undo" });
  assert.equal(confirm.check, "round-1");
  assert.equal(confirm.value, true);
  assert.equal(undo.check, "round-1");
  assert.equal(undo.value, false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-ipc-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "ipc" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    gateway.command("teacher", 0, "attendance", {});
    const round = domain.current().attendance.at(-1);
    confirm.check = round.id;
    provision(dir, "owner-test-password");
    const maintenance = createMaintenance({ userData: dir });
    maintenance.activate("owner-test-password", domain.current().id);
    const result = maintenance.correct({ classroom: domain, classroomId: domain.current().id, action: "attendance", payload: confirm });
    assert.equal(result.ok, true);
    assert.equal(result.action, "attendance");
    assert.equal(result.audit.after, true);
    assert.ok(result.result.classes.at(-1).attendance.at(-1).confirmations["001"]);
    assert.notEqual(result.audit, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("production maintenance IPC boundary denies, persists and revokes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-ipc-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "ipc" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    gateway.command("teacher", 0, "attendance", {});
    const round = domain.current().attendance.at(-1);
    const handlers = new Map();
    const roles = new Map([[9, "teacher"], [10, "student"]]);
    registerMaintenanceIpc({ ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, roles, classroom: domain, maintenance: createMaintenance({ userData: dir }) });
    const frame = {};
    const event = (id) => ({ senderFrame: frame, sender: { id, mainFrame: frame } });
    assert.throws(() => handlers.get("maintenance-correct")(event(9), "attendance", { studentId: "001", check: round.id, value: true, reason: "x" }), /not active|not provisioned|provisioning was removed/);
    assert.throws(() => handlers.get("maintenance-toggle")(event(9), "x", true), /not provisioned/);
    provision(dir, "owner-test-password");
    assert.throws(() => handlers.get("maintenance-toggle")(event(9), "wrong", true), /authentication failed/);
    const active = handlers.get("maintenance-toggle")(event(9), "owner-test-password", true);
    assert.equal(active.active, true);
    const confirm = maintenancePayload("attendance", { studentId: "001", reason: "ipc", value: round.id, decision: "confirm" });
    const result = handlers.get("maintenance-correct")(event(9), "attendance", confirm);
    assert.equal(result.ok, true);
    assert.equal(result.audit.after, true);
    const undo = maintenancePayload("attendance", { studentId: "001", reason: "ipc", value: round.id, decision: "undo" });
    assert.equal(handlers.get("maintenance-correct")(event(9), "attendance", undo).audit.after, false);
    assert.throws(() => handlers.get("maintenance-correct")(event(10), "attendance", confirm), /Teacher only/);
    fs.unlinkSync(configPath(dir));
    assert.throws(() => handlers.get("maintenance-correct")(event(9), "attendance", confirm), /provisioning was removed/);
    assert.equal(handlers.get("maintenance-toggle")(event(9), "owner-test-password", false).active, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test("stageApplication includes maintenance and media closure", () => {
  const { stageApplication } = require("./build-demo.cjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-stage-"));
  try {
    stageApplication(dir);
    for (const file of ["maintenance.cjs", "maintenance-ipc.cjs", "maintenance-payload.js", "media-ui.js"]) {
      assert.ok(fs.existsSync(path.join(dir, file)), `missing staged ${file}`);
    }
    assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /maintenance-payload\.js[\s\S]*ui\.js/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("direct classroom end clears grant and offline status keeps correction separate", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-end-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "end" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    provision(dir, "owner-test-password");
    const maintenance = createMaintenance({ userData: dir });
    maintenance.bindClassroom(domain);
    maintenance.activate("owner-test-password", domain.current().id);
    domain.act("end");
    assert.equal(maintenance.status().active, false);
    assert.throws(() => maintenance.requireActive(domain.s.classes.at(-1).id), /not active/);
    domain.act("create", { title: "next" });
    assert.equal(maintenance.status().active, false);
    const snapshot = { recordedStatus: "corrected-disconnected", actualStatus: "online" };
    assert.equal(statusText(snapshot), "维护记录：离线（快照实际：在线）");
    const old = { recordedStatus: "corrected-disconnected" };
    assert.equal(statusText(old), "维护记录：离线");
    const html = renderStatisticsHtml({ schema: 1, generatedAt: "t", classroom: { title: "x", id: "c", ended: true }, students: [{ identityId: "001", label: "alpha", recordedStatus: "corrected-disconnected", actualStatus: "online", attendance: { confirmedRounds: 0, totalRounds: 0 }, exerciseSummary: { submitted: 0, total: 0 }, checks: { manual: { delivered: 0, confirmed: 0, missed: 0, declined: 0, unknown: 0 }, automatic: { delivered: 0, confirmed: 0, missed: 0, declined: 0, unknown: 0 }, total: { delivered: 0, confirmed: 0, missed: 0, declined: 0, unknown: 0 } } }] });
    assert.match(html, /维护记录：离线（快照实际：在线）/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
