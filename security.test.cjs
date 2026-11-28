const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-security-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "data.json");
  const d = new Classroom(file, () => 1000);
  d.act("create", { title: "Private classroom" });
  d.act("importRoster", {
    records: [
      { id: "001", name: "学生001" },
      { id: "002", name: "学生002" },
    ],
  });
  return { d, g: new Gateway(d), file };
}
test("all student operations return only own work and no session tokens", (t) => {
  const { d, g } = fixture(t);
  g.command("student", "a", "join", {
    id: "001",
    name: "学生001",
    token: "secret-a",
  });
  g.command("student", "b", "join", {
    id: "002",
    name: "学生002",
    token: "secret-b",
  });
  d.act("attendance");
  d.act("publish", {
    title: "Task",
    minutes: 1,
    html: "",
    css: "",
    source: { student: "private-source" },
  });
  const exercise = d.current().exercises[0].id;
  g.command("student", "b", "draft", {
    id: "002",
    name: "学生002",
    token: "secret-b",
    exercise,
    html: "PRIVATE ANSWER",
    css: "",
  });
  for (const op of ["state", "join", "confirm", "draft", "submit"]) {
    const r = g.command("student", "a", op, {
      id: "001",
      name: "学生001",
      token: "secret-a",
      exercise,
      html: "own",
      css: "",
    });
    const text = JSON.stringify(r);
    for (const secret of [
      "PRIVATE ANSWER",
      "secret-b",
      "private-source",
      "sessions",
      "roster",
    ])
      assert.ok(!text.includes(secret), op + " leaked " + secret);
  }
});
test("identity rebinding, unauthorized commands and unknown roles fail", (t) => {
  const { g } = fixture(t);
  g.command("student", "a", "join", { id: "001", name: "学生001", token: "a" });
  assert.throws(() =>
    g.command("student", "a", "join", {
      id: "002",
      name: "学生002",
      token: "b",
    }),
  );
  assert.throws(() => g.command("student", "a", "publish", {}));
  assert.throws(() => g.command(undefined, "a", "state"));
  assert.throws(() =>
    g.command("student", "b", "draft", {
      id: "001",
      name: "学生001",
      token: "a",
    }),
  );
});
test("restart clears transient presence while preserving records", (t) => {
  const { d, file } = fixture(t);
  d.act("join", { id: "001", name: "学生001", token: "old" });
  const next = new Classroom(file, () => 1000);
  assert.deepEqual(next.current().sessions, {});
  next.act("join", { id: "001", name: "学生001", token: "new" });
  assert.equal(next.current().roster[0], "001");
});
test("polling and unchanged ticks do not write storage", (t) => {
  const { d } = fixture(t);
  let writes = 0;
  d.save = () => writes++;
  for (let i = 0; i < 100; i++) {
    d.act("state");
    d.tick();
  }
  assert.equal(writes, 0);
});
test("attendance confirmations are idempotent and closed checks reject", (t) => {
  const { d } = fixture(t);
  d.act("join", { id: "001", name: "学生001", token: "a" });
  assert.throws(() =>
    d.act("confirm", { id: "001", name: "学生001", token: "a" }),
  );
  d.act("attendance");
  d.act("confirm", { id: "001", name: "学生001", token: "a" });
  const a = d.current().attendance[0];
  const stamp = a.confirmations["001"];
  d.act("confirm", { id: "001", name: "学生001", token: "a" });
  assert.equal(a.confirmations["001"], stamp);
  d.act("closeAttendance", { check: a.id });
  assert.throws(() =>
    d.act("confirm", { id: "001", name: "学生001", token: "a" }),
  );
});
test("malformed operations do not mutate drafts", (t) => {
  const { d } = fixture(t);
  d.act("join", { id: "001", name: "学生001", token: "a" });
  d.act("publish", { title: "Task", minutes: 1, html: "", css: "" });
  const exercise = d.current().exercises[0].id;
  assert.throws(() =>
    d.act("bogus", {
      id: "001",
      name: "学生001",
      token: "a",
      exercise,
      html: "bad",
      css: "",
    }),
  );
  assert.deepEqual(d.current().exercises[0].drafts, {});
  assert.throws(() =>
    d.act("publish", { title: "", minutes: NaN, html: 1, css: {} }),
  );
});
test("stale draft versions cannot replace newer confirmed content", (t) => {
  const { d } = fixture(t);
  d.act("join", { id: "001", name: "学生001", token: "a" });
  d.act("publish", { title: "Task", minutes: 1, html: "", css: "" });
  const args = {
    id: "001",
    name: "学生001",
    token: "a",
    exercise: d.current().exercises[0].id,
    css: "",
  };
  d.act("draft", { ...args, html: "new", version: 2 });
  assert.throws(() => d.act("draft", { ...args, html: "old", version: 1 }));
  assert.equal(d.current().exercises[0].drafts["001"].html, "new");
});
test("corrupt primary storage recovers last valid backup and preserves corrupt evidence", (t) => {
  const { d, file } = fixture(t);
  d.act("attendance");
  fs.writeFileSync(file, "broken");
  const recovered = new Classroom(file, () => 1000);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.s.classes[0].roster[0], "001");
  assert.equal(fs.readFileSync(file + ".corrupt", "utf8"), "broken");
});

test("failed persistence rolls back in-memory mutation", (t) => {
  const { d } = fixture(t);
  const before = structuredClone(d.s);
  d.save = () => {
    throw Error("Disk unavailable");
  };
  assert.throws(() => d.act("attendance"));
  assert.deepEqual(d.s, before);
});

test("closing revoked old window cannot disconnect replacement session", (t) => {
  const { d, g } = fixture(t);
  g.command("student", "old", "join", {
    id: "001",
    name: "学生001",
    token: "old",
  });
  g.command("teacher", "teacher", "disconnect", { id: "001" });
  g.command("student", "new", "join", {
    id: "001",
    name: "学生001",
    token: "new",
  });
  g.release("old");
  assert.equal(d.current().sessions["001"], "new");
});

test("new classroom permits a new student identity in the same window", (t) => {
  const { g } = fixture(t);
  g.command("student", "window", "join", {
    id: "001",
    name: "学生001",
    token: "a",
  });
  g.command("teacher", "teacher", "end");
  g.command("teacher", "teacher", "create", { title: "Next classroom" });
  g.command("teacher", "teacher", "importRoster", {
    records: [{ id: "002", name: "学生002" }],
  });
  g.command("student", "window", "join", {
    id: "002",
    name: "学生002",
    token: "b",
  });
  assert.equal(g.bindings.get("window").id, "002");
});
