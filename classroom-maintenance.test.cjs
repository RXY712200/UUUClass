const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
const { createMaintenance, configPath } = require("./maintenance.cjs");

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
    maintenance.deactivate();
    assert.throws(() => maintenance.requireActive("class-1"), /not active/);
    provision(dir, "owner-test-password", false);
    assert.equal(createMaintenance({ userData: dir }).status().provisioned, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("authorized corrections persist before/after audit on synthetic records", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-domain-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "maintenance" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    gateway.command("teacher", 0, "attendance", {});
    const attendance = domain.current().attendance.at(-1);
    gateway.command("teacher", 0, "check", { trigger: "manual" });
    const check = domain.current().checks.at(-1);
    gateway.command("teacher", 0, "adminWindow", { studentId: "001", mode: "exempt", reason: "teacher approved" });
    gateway.command("teacher", 0, "adminConnection", { studentId: "001", status: "disconnected", reason: "record correction" });
    gateway.command("teacher", 0, "adminAttendance", { studentId: "001", check: attendance.id, value: true, reason: "verified" });
    gateway.command("teacher", 0, "adminCheck", { studentId: "001", check: check.id, outcome: "confirmed", reason: "verified" });
    const current = domain.current();
    assert.equal(current.windowPolicy.overrides["001"], "exempt");
    assert.equal(current.adminConnection["001"].status, "disconnected");
    assert.ok(current.attendance.at(-1).confirmations["001"]);
    assert.equal(current.checks.at(-1).outcomes["001"], "confirmed");
    assert.equal(current.maintenanceAudit.length, 4);
    assert.deepEqual(
      current.maintenanceAudit.map((item) => [item.action, item.before, item.after]),
      [["adminWindow", "follow", "exempt"], ["adminConnection", null, { status: "disconnected", at: current.adminConnection["001"].at }], ["adminAttendance", false, true], ["adminCheck", null, "confirmed"]],
    );
    assert.throws(() => gateway.command("student", 1, "adminWindow", { studentId: "001", mode: "exempt", reason: "x" }), /Teacher operation/);
    const reloaded = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    assert.equal(reloaded.current().maintenanceAudit.length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
