"use strict";
// Verify the seeded synthetic teaching record survived the installer upgrade.
const fs = require("node:fs");

function arg(name, fallback = "") {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const file = arg("file");
const expectedPath = arg("expected");
if (!file || !expectedPath) {
  console.error("usage: check-teaching-record.cjs --file <classroom.json> --expected <expected.json>");
  process.exit(2);
}
const expected = JSON.parse(fs.readFileSync(expectedPath, "utf8"));
const state = JSON.parse(fs.readFileSync(file, "utf8"));
const classroom = (state.classes || []).find((item) => item.id === expected.classroomId);
const problems = [];
if (!classroom) problems.push("classroom record missing");
else {
  if (classroom.title !== expected.title) problems.push("classroom title changed");
  for (const id of expected.roster)
    if (!(classroom.roster || []).includes(id))
      problems.push("roster entry missing: " + id);
  const confirmed = (classroom.attendance || []).reduce(
    (count, round) => count + (round.confirmations?.["001"] ? 1 : 0),
    0,
  );
  if (confirmed !== expected.attendanceConfirmed)
    problems.push("attendance confirmation changed: " + confirmed);
  const exercise = (classroom.exercises || []).find(
    (item) => item.title === expected.exerciseTitle,
  );
  if (!exercise) problems.push("exercise missing");
  else if (exercise.submissions?.["001"]?.html !== expected.submissionHtml)
    problems.push("submission content changed");
}
if (problems.length) {
  console.error("teaching record check failed: " + problems.join("; "));
  process.exit(1);
}
console.log(
  JSON.stringify({
    ok: true,
    classroomId: expected.classroomId,
    roster: expected.roster.length,
    attendanceConfirmed: expected.attendanceConfirmed,
  }),
);
