const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Classroom } = require("./domain.cjs");
test("120 logical sessions, attendance, immutable snapshots, deadlines and restart", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-")),
    file = path.join(dir, "state.json");
  let now = 1000;
  let d = new Classroom(file, () => now);
  d.act("create", { title: "Synthetic" });
  const ids = Array.from({ length: 120 }, (_, i) =>
    String(i + 1).padStart(3, "0"),
  );
  d.act("roster", { text: ids.join("\n") });
  assert.throws(() => d.act("roster", { text: "001,001" }));
  for (const id of ids) d.act("join", { id, token: id });
  assert.throws(() => d.act("join", { id: "001", token: "other" }));
  for (let i = 0; i < 2; i++) {
    d.act("attendance");
    for (const id of ids) d.act("confirm", { id, token: id });
  }
  d.act("publish", { title: "Test", minutes: 1, html: "<h1>Hi", css: "" });
  const e = d.current().exercises[0];
  for (const id of ids)
    d.act("draft", {
      id,
      token: id,
      exercise: e.id,
      html: "<h1>" + id,
      css: "h1{color:red}",
    });
  d.act("submit", {
    id: "001",
    token: "001",
    exercise: e.id,
    html: "immutable",
    css: "",
  });
  d.act("submit", {
    id: "001",
    token: "001",
    exercise: e.id,
    html: "overwrite",
    css: "",
  });
  assert.equal(e.submissions["001"].html, "immutable");
  now += 60001;
  d.tick();
  now += 5001;
  d.tick();
  assert.equal(Object.keys(e.submissions).length, 120);
  d = new Classroom(file, () => now);
  assert.equal(d.current().roster[0], "001");
  assert.equal(d.current().attendance.length, 2);
  d.act("publish", {
    title: "Correction",
    html: e.submissions["001"].html,
    css: "",
    minutes: 1,
  });
  d.act("stop", { exercise: d.current().exercises[1].id });
  assert.equal(d.current().exercises[0].submissions["001"].html, "immutable");
  d.act("end");
  assert.ok(d.s.classes[0].ended);
  fs.rmSync(dir, { recursive: true });
});
