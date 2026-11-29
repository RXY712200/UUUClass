const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

test("teacher and student app versions exchange without admission rejection", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-version-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "versions", teacherVersion: "0.1.0" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    const state = gateway.command("student", 1, "state", { id: "001", token: "t1", appVersion: "0.1.0-student" });
    assert.equal(state.teacherVersion, "0.1.0");
    const teacher = gateway.command("teacher", 0, "state", {});
    assert.equal(teacher.classes.at(-1).teacherVersion, "0.1.0");
    assert.equal(teacher.classes.at(-1).studentVersions["001"], "0.1.0-student");
    gateway.command("student", 1, "state", { id: "001", token: "t1", appVersion: "0.1.0-rejoin" });
    assert.equal(gateway.command("teacher", 0, "state", {}).classes.at(-1).studentVersions["001"], "0.1.0-rejoin");
    gateway.command("student", 2, "join", { id: "002", name: "beta", token: "t2" });
    const unknown = gateway.command("student", 2, "state", { id: "002", token: "t2" });
    assert.equal(unknown.teacherVersion, "0.1.0");
    assert.equal(gateway.command("teacher", 0, "state", {}).classes.at(-1).studentVersions["002"], undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
