"use strict";
// End-class behavior: the question/buffer stay available for ordinary local
// editing, while submission to the ended exercise is rejected. The window itself
// cannot run here, so the control decisions are tested through the same
// production helpers the renderer uses; a small wiring assertion remains as
// evidence only.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { editorLocked, networkActionsEnabled } = require("./local-document.cjs");

test("after class end the old exercise rejects submission and keeps the in-class work", () => {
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
    assert.equal(
      after.submissions["001"]?.html ?? after.drafts["001"]?.html,
      "<h1>课堂中</h1>",
      "the in-class work stays with the record",
    );
    assert.notEqual(after.submissions["001"]?.html, "<h1>课后提交</h1>");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("end and rejoin control decisions use the production helpers", () => {
  // After the end/revoke, the editor stays available (no exercise lock).
  assert.equal(
    editorLocked({ hasExercise: true, submitted: false }),
    false,
    "class end and identity loss do not lock the local editor",
  );
  assert.equal(
    networkActionsEnabled({
      classroomEnded: true,
      hasExercise: true,
      exerciseClosed: true,
      identity: "",
      submitted: false,
    }),
    false,
    "an ended class with no identity disables network draft/submit",
  );
  // A legitimate later exercise with a live identity re-enables them.
  assert.equal(
    networkActionsEnabled({
      classroomEnded: false,
      hasExercise: true,
      exerciseClosed: false,
      identity: "001",
      submitted: false,
    }),
    true,
  );
  assert.equal(
    editorLocked({ hasExercise: true, submitted: true }),
    true,
    "an immutable submitted snapshot is read-only",
  );
});

test("the renderer and main process wire the tested helpers and scheduler", () => {
  const ui = fs.readFileSync(path.join(__dirname, "ui.js"), "utf8");
  assert.match(ui, /window\.LocalDocument\.editorLocked\(/);
  assert.match(ui, /window\.LocalDocument\.networkActionsEnabled\(/);
  assert.match(ui, /showClassEndPrompt\(\)/);
  assert.match(ui, /classEndPromptedFor !== e\.id/);
  assert.match(ui, /localDocument\.load\(\{ \.\.\.localSnapshot\(\), path: "" \}\)/);
  assert.match(ui, /return b;/);
  const main = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8");
  assert.match(main, /statisticsScheduler\.tick\(currentClassroom\(\)\)/);
  assert.match(main, /decision === "cancel"/);
  assert.match(main, /shouldPromptStatistics\(current\)\) return;/);
  assert.match(main, /hasStatisticsWork\(c\)/);
  assert.equal(
    /if \(!current \|\| current\.ended \|\| !statsPrompted\.shouldPrompt/.test(main),
    false,
    "an ended class whose optional save was cancelled still prompts on close",
  );
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /local-document\.cjs/);
});
