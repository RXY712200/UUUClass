"use strict";
// Seed a small representative synthetic teaching record into the isolated
// installed-app data directory. Uses the production domain so the file format is
// the real one; no live data or credentials.
const fs = require("node:fs");
const path = require("node:path");
const { Classroom } = require(path.resolve(__dirname, "../../domain.cjs"));

function arg(name, fallback = "") {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const file = arg("file");
const expectedOut = arg("expected-out");
if (!file) {
  console.error("usage: seed-teaching-record.cjs --file <classroom.json> [--expected-out <json>]");
  process.exit(2);
}

const clock = () => 1_700_000_000_000;
const classroom = new Classroom(file, clock);
classroom.act("create", { title: "验证课堂" });
classroom.act("roster", { text: "001\n002" });
classroom.act("join", { id: "001", token: "t1" });
classroom.act("attendance");
classroom.act("confirm", { id: "001", token: "t1" });
classroom.act("publish", { title: "验证练习", minutes: 30, html: "<h1>题目</h1>", css: "" });
const exercise = classroom.current().exercises.at(-1);
classroom.act("draft", {
  id: "001",
  token: "t1",
  exercise: exercise.id,
  html: "<h1>验证草稿</h1>",
  css: "",
});
classroom.act("submit", {
  id: "001",
  token: "t1",
  exercise: exercise.id,
  html: "<h1>验证作品</h1>",
  css: "",
});

const expected = {
  classroomId: classroom.s.classes.at(-1).id,
  title: "验证课堂",
  roster: ["001", "002"],
  attendanceConfirmed: 1,
  exerciseTitle: "验证练习",
  submissionHtml: "<h1>验证作品</h1>",
};
if (expectedOut) fs.writeFileSync(expectedOut, JSON.stringify(expected, null, 2));
console.log(JSON.stringify({ seeded: expected.classroomId, file }));
