"use strict";
// Focused tests for teacher student-statistics files: readable JSON, ten-minute
// snapshots (deterministic clock), rotation only after a fourth successful save,
// manual files untouched, and offline historical reading.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const {
  buildStatistics,
  saveTempSnapshot,
  saveManualSnapshot,
  readStatisticsFile,
  renderStatisticsHtml,
  createStatisticsScheduler,
  createPromptBookkeeper,
  hasStatisticsWork,
  SCHEMA,
} = require("./statistics.cjs");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-stats-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 60 }));
  return dir;
}

function sampleClassroom(dir) {
  const file = path.join(dir, "classroom.json");
  let now = 1_000_000;
  const classroom = new Classroom(file, () => now);
  classroom.act("create", { title: "统计课" });
  classroom.act("roster", { text: "001\n002" });
  classroom.act("join", { id: "001", token: "t1" });
  classroom.act("joinUnknown", { token: "u1", claimedId: "099", claimedName: "旁听" });
  classroom.act("attendance");
  classroom.act("confirm", { id: "001", token: "t1" });
  classroom.act("publish", { title: "练习一", minutes: 30, html: "<h1>x</h1>", css: "" });
  const exercise = classroom.current().exercises.at(-1);
  classroom.act("draft", {
    id: "001",
    token: "t1",
    exercise: exercise.id,
    html: "<h1>草稿</h1>",
    css: "",
  });
  classroom.act("submit", {
    id: "001",
    token: "t1",
    exercise: exercise.id,
    html: "<h1>提交</h1>",
    css: "",
  });
  classroom.act("check", { trigger: "manual" });
  const check = classroom.current().checks.at(-1);
  classroom.act("checkRespond", { id: "001", token: "t1", check: check.id, decision: "confirm" });
  return { classroom, dir, file };
}

test("the statistics record contains the unified student fields including unknown identities", (t) => {
  const { classroom } = sampleClassroom(tempDir(t));
  const stats = buildStatistics(classroom.current(), { now: 2_000_000 });
  assert.equal(stats.schema, SCHEMA);
  assert.equal(stats.kind, "student-statistics");
  assert.equal(stats.classroom.title, "统计课");
  const known = stats.students.find((student) => student.studentId === "001");
  assert.ok(known);
  assert.equal(known.known, true);
  assert.equal(known.name, "");
  assert.ok(known.label.includes("学号 001"));
  assert.equal(known.attendance.confirmedRounds, 1);
  assert.ok(known.exerciseSummary.total >= 1);
  assert.equal(known.exerciseSummary.submitted, 1);
  assert.equal(known.exercises.some((item) => item.submitted), true);
  assert.ok(known.checks.manual.delivered >= 0);
  const unknown = stats.students.find((student) => student.known === false);
  assert.ok(unknown, "unknown identities are included");
  assert.match(unknown.label, /未知\d+号/);
  assert.equal(unknown.claimedId, "099");
  assert.equal(unknown.claimedName, "旁听");
  assert.ok(["online", "joined", "offline-after-join", "never-joined"].includes(unknown.recordedStatus));
});

test("ten-minute snapshots keep at most three files and rotate only after a fourth success", (t) => {
  const { classroom } = sampleClassroom(tempDir(t));
  const dir = path.join(tempDir(t), "snapshots");
  const base = Date.UTC(2026, 0, 1, 8, 0, 0);
  const first = saveTempSnapshot(dir, classroom.current(), { now: base });
  const second = saveTempSnapshot(dir, classroom.current(), { now: base + 10 * 60_000 });
  const third = saveTempSnapshot(dir, classroom.current(), { now: base + 20 * 60_000 });
  assert.equal(fs.readdirSync(dir).length, 3);
  assert.deepEqual(third.removed, []);
  const manual = path.join(dir, "manual-record.json");
  saveManualSnapshot(manual, classroom.current(), { now: base + 25 * 60_000 });
  const fourth = saveTempSnapshot(dir, classroom.current(), { now: base + 30 * 60_000 });
  assert.equal(fourth.removed.length, 1);
  assert.equal(fourth.removed[0], path.basename(first.file));
  assert.equal(fs.existsSync(first.file), false);
  assert.equal(fs.existsSync(second.file), true);
  assert.equal(fs.existsSync(manual), true, "manual files are never rotated away");
  assert.equal(
    fs.readdirSync(dir).filter((name) => name.startsWith("statistics-temp-")).length,
    3,
  );
});

test("a manual statistics file is readable offline and renders a read-only table", (t) => {
  const { classroom } = sampleClassroom(tempDir(t));
  const dir = tempDir(t);
  const manual = path.join(dir, "manual.json");
  saveManualSnapshot(manual, classroom.current(), { now: Date.UTC(2026, 0, 1) });
  // The live classroom state is irrelevant and may be gone: reading is offline.
  fs.rmSync(classroom.file, { force: true });
  const stats = readStatisticsFile(manual);
  assert.equal(stats.schema, SCHEMA);
  assert.ok(Array.isArray(stats.students));
  const html = renderStatisticsHtml(stats);
  assert.match(html, /只读历史记录/);
  assert.match(html, /<table>/);
  assert.equal(/<script/i.test(html), false, "the viewer never executes record content");
});

test("late joiners count only their participant exercise rounds", (t) => {
  const { classroom } = sampleClassroom(tempDir(t));
  const current = classroom.current();
  // A late record that is not in the exercise's participant round (the same
  // filter the unified member view applies) must not inflate the counts.
  const exercise = current.exercises.at(-1);
  exercise.participants = exercise.participants.filter((id) => id !== "002");
  current.identityArchive["002"] = { studentId: "002", name: "迟到" };
  const stats = buildStatistics(current, { now: 2_000_000 });
  const late = stats.students.find((student) => student.studentId === "002");
  assert.ok(late, "the late student still appears in the statistics");
  assert.equal(late.exerciseSummary.total, 0, "non-participant rounds are not counted");
  assert.equal(late.exercises.length, 0);
  const participant = stats.students.find((student) => student.studentId === "001");
  assert.ok(participant.exerciseSummary.total >= 1);
  assert.ok(exercise.participants.includes("001"));
});

test("the active-class scheduler writes one snapshot per ten minutes and nothing after end", (t) => {
  const { classroom } = sampleClassroom(tempDir(t));
  const dir = path.join(tempDir(t), "scheduled");
  let now = 1_000_000;
  const saved = [];
  const scheduler = createStatisticsScheduler({
    intervalMs: 10 * 60_000,
    now: () => now,
    save: (current) => {
      saved.push(saveTempSnapshot(dir, current, { now }));
      return { file: saved.at(-1).file };
    },
  });
  assert.equal(scheduler.tick(classroom.current()), null);
  now += 9 * 60_000;
  assert.equal(scheduler.tick(classroom.current()), null, "nothing before ten minutes");
  now += 60_000;
  assert.ok(scheduler.tick(classroom.current()), "the ten-minute snapshot is written");
  assert.equal(saved.length, 1);
  now += 60_000;
  assert.equal(scheduler.tick(classroom.current()), null, "no snapshot between intervals");
  now += 10 * 60_000;
  assert.ok(scheduler.tick(classroom.current()));
  assert.equal(saved.length, 2);
  classroom.act("end");
  const afterEnd = scheduler.tick(classroom.s.classes.at(-1));
  assert.equal(afterEnd, null, "an ended class writes nothing");
  assert.equal(saved.length, 2);
  assert.deepEqual(scheduler.state(), { classId: null, nextAt: 0 });
});

test("a failed snapshot retries on the next tick without losing the schedule", (t) => {
  const { classroom } = sampleClassroom(tempDir(t));
  let now = 1_000_000;
  let calls = 0;
  const scheduler = createStatisticsScheduler({
    intervalMs: 10 * 60_000,
    now: () => now,
    save: () => {
      calls += 1;
      if (calls === 1) throw Error("disk full");
      return { ok: true };
    },
  });
  scheduler.tick(classroom.current());
  now += 10 * 60_000;
  const failed = scheduler.tick(classroom.current());
  assert.match(failed.error.message, /disk full/);
  now += 1000;
  assert.equal(scheduler.tick(classroom.current()), null, "no retry on every tick");
  now += 60_000;
  assert.equal(scheduler.tick(classroom.current()).ok, true, "a later tick retries");
  assert.equal(calls, 2);
});

test("a cancel or cancelled save keeps the later close prompt available", () => {
  const bookkeeper = createPromptBookkeeper();
  assert.equal(bookkeeper.shouldPrompt("class-1"), true);
  assert.equal(bookkeeper.record("class-1", "cancel"), "cancel");
  assert.equal(bookkeeper.shouldPrompt("class-1"), true, "Cancel does not suppress a later prompt");
  assert.equal(bookkeeper.record("class-1", "error"), "error");
  assert.equal(bookkeeper.shouldPrompt("class-1"), true, "a failed save can be retried");
  assert.equal(bookkeeper.record("class-1", "saved"), "saved");
  assert.equal(bookkeeper.shouldPrompt("class-1"), false);
  assert.equal(bookkeeper.shouldPrompt("class-2"), true, "a new classroom prompts again");
  assert.equal(bookkeeper.record("class-2", "skipped"), "skipped");
  assert.equal(bookkeeper.shouldPrompt("class-2"), false);
});

test("unsupported or broken statistics files are rejected", (t) => {
  const dir = tempDir(t);
  const broken = path.join(dir, "broken.json");
  fs.writeFileSync(broken, "{not json");
  assert.throws(() => readStatisticsFile(broken), /有效的 JSON/);
  const wrong = path.join(dir, "wrong.json");
  fs.writeFileSync(wrong, JSON.stringify({ schema: "other", kind: "x", students: [] }));
  assert.throws(() => readStatisticsFile(wrong), /格式/);
});


test("an idle classroom with only settings/roster has no statistics work", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-stats-work-"));
  try {
    const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    classroom.act("create", { title: "idle" });
    assert.equal(hasStatisticsWork(classroom.current()), false, "a fresh class is not statistical work");
    classroom.act("roster", { text: "001\n002" });
    assert.equal(hasStatisticsWork(classroom.current()), false, "roster settings alone do not prompt");
    classroom.act("attendance");
    assert.equal(hasStatisticsWork(classroom.current()), false, "an open empty attendance round is not data");
    classroom.act("join", { id: "001", token: "t" });
    assert.equal(hasStatisticsWork(classroom.current()), true, "a real admission is statistical work");
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 60 }); }
});


test("prompt bookkeeper seeds persisted decisions and reports terminal records", () => {
  const recorded = [];
  const bookkeeper = createPromptBookkeeper(["old-class"], (ids) => recorded.push(ids));
  assert.equal(bookkeeper.shouldPrompt("old-class"), false);
  assert.equal(bookkeeper.shouldPrompt("new-class"), true);
  assert.equal(bookkeeper.record("new-class", "cancel"), "cancel");
  assert.equal(recorded.length, 0, "cancel stays retryable and is not persisted");
  assert.equal(bookkeeper.record("new-class", "skipped"), "skipped");
  assert.deepEqual(recorded, [["old-class", "new-class"]]);
  assert.equal(bookkeeper.shouldPrompt("new-class"), false);
});
