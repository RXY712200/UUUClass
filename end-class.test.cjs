"use strict";
// End-class behavior: the question/buffer stay available for ordinary local
// editing, while submission to the ended exercise is rejected. The GUI window
// cannot run in this environment, so the editor-preservation check is a
// source-level assertion of the exact lock expression.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");

test("after class end the old exercise rejects submission and keeps the draft", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-end-"));
  try {
    let now = 5_000;
    const classroom = new Classroom(path.join(dir, "state.json"), () => now);
    classroom.act("create", { title: "结束课" });
    classroom.act("roster", { text: "001" });
    classroom.act("join", { id: "001", token: "t1" });
    classroom.act("publish", { title: "练习", minutes: 30, html: "", css: "" });
    const exercise = classroom.current().exercises.at(-1);
    classroom.act("draft", {
      id: "001",
      token: "t1",
      exercise: exercise.id,
      html: "<h1>课堂中</h1>",
      css: "",
    });
    classroom.act("end");
    // The ended classroom is no longer "current" but its record remains.
    assert.throws(() => classroom.current(), /active classroom/i);
    const ended = classroom.s.classes.at(-1);
    assert.ok(ended.ended, "the classroom is marked ended");
    assert.throws(
      () =>
        classroom.act("submit", {
          id: "001",
          token: "t1",
          exercise: exercise.id,
          html: "<h1>课后提交</h1>",
          css: "",
        }),
      /closed|ended|active classroom/i,
    );
    const after = classroom.s.classes.at(-1).exercises.at(-1);
    // Existing timed collection may snapshot the draft at end; the post-end
    // content is never recorded and the in-class work is preserved.
    assert.equal(
      after.submissions["001"]?.html ?? after.drafts["001"]?.html,
      "<h1>课堂中</h1>",
      "the in-class work stays with the record",
    );
    assert.notEqual(
      after.submissions["001"]?.html,
      "<h1>课后提交</h1>",
      "post-end content is not accepted",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the editor lock and local save wiring preserve the buffer after class end", () => {
  const ui = fs.readFileSync(path.join(__dirname, "ui.js"), "utf8");
  assert.match(
    ui,
    /const locked = !id \|\| !e \|\| !!e\.submissions\[id\];/,
    "class end must not lock the editors; only an immutable submission does",
  );
  assert.match(ui, /使用“保存到本地”/, "the class-end notice points at manual local save");
  assert.match(ui, /saveLocal\(\{ saveAs: event\.shiftKey \}\)/, "Ctrl+S saves locally");
  assert.match(ui, /saveAndCloseDone/, "the close decision completes the save handshake");
  const main = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8");
  assert.match(main, /local-save-and-close/, "the window close prompt is wired");
  assert.match(main, /statistics-temp/, "temporary statistics snapshots are wired");
});
