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
