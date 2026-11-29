const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
const { windowPolicyFor } = require("./window-policy-client.js");

test("classroom window policy follows global and explicit overrides", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-window-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "windows" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    gateway.command("student", 2, "join", { id: "002", name: "beta", token: "t2" });
    let view = gateway.command("student", 1, "state", { id: "001", token: "t1" });
    assert.equal(view.windowPolicy.active, false);
    gateway.command("teacher", 0, "windowPolicy", { global: true, onTop: true });
    view = gateway.command("student", 1, "state", { id: "001", token: "t1" });
    assert.equal(view.windowPolicy.active, true);
    assert.equal(view.windowPolicy.onTop, true);
    gateway.command("teacher", 0, "windowPolicy", { studentId: "001", mode: "exempt" });
    view = gateway.command("student", 1, "state", { id: "001", token: "t1" });
    assert.equal(view.windowPolicy.active, false);
    gateway.command("teacher", 0, "windowPolicy", { global: false, onTop: false });
    gateway.command("teacher", 0, "windowPolicy", { studentId: "002", mode: "enable" });
    view = gateway.command("student", 2, "state", { id: "002", token: "t2" });
    assert.equal(view.windowPolicy.active, true);
    assert.throws(
      () => gateway.command("student", 1, "windowPolicy", { global: true }),
      /Teacher operation/,
    );
    gateway.command("teacher", 0, "end", {});
    const ended = gateway.command("student", 2, "state", { id: "002", token: "t2" });
    assert.equal(ended.windowPolicy.active, false);
    const reloaded = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    assert.equal(reloaded.s.classes.at(-1).windowPolicy.global, false);
    assert.deepEqual(reloaded.s.classes.at(-1).windowPolicy.overrides, {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("final policy selection releases cached enabled state after authority loss", () => {
  const enabled = { identity: { id: "001" }, classes: [{ ended: false }], windowPolicy: { active: true, onTop: true } };
  assert.deepEqual(windowPolicyFor({ result: enabled, joinInfo: { phase: "disconnected" }, hasJoinStatus: true }), { active: false, onTop: false });
  assert.deepEqual(windowPolicyFor({ result: { ...enabled, identity: null }, hasJoinStatus: true, joinInfo: { phase: "ready" } }), { active: false, onTop: false });
  assert.deepEqual(windowPolicyFor({ result: { ...enabled, classes: [{ ended: true }] }, joinInfo: { phase: "ready" }, hasJoinStatus: true }), { active: false, onTop: false });
  assert.deepEqual(windowPolicyFor({ result: enabled, joinInfo: { phase: "ready" }, hasJoinStatus: true }), { active: true, onTop: true });
  assert.deepEqual(windowPolicyFor({ result: enabled, hasJoinStatus: false }), { active: true, onTop: true });
  assert.deepEqual(windowPolicyFor({ result: { ...enabled, windowPolicy: undefined }, joinInfo: { phase: "ready" }, hasJoinStatus: true }), { active: false, onTop: false });
});
