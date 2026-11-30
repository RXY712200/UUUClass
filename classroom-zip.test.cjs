"use strict";
// Classroom ZIP archive: complete round trip, manifest verification and the
// classroom-history import rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const JSZip = require("jszip");
const { exportClassroomZip, readClassroomZip, FORMAT } = require("./classroom-zip.cjs");
const { Classroom } = require("./domain.cjs");

function sampleClassroom(overrides = {}) {
  return {
    id: "cls-archive-001",
    title: "网页设计 · 归档课堂",
    ended: Date.now(),
    startedAt: Date.now() - 3600000,
    roster: ["001", "002"],
    students: { "001": { studentId: "001", name: "示例甲" } },
    identityArchive: { "002": { studentId: "002", name: "示例乙" } },
    sessions: {},
    attendance: [
      { id: "att-1", participants: ["001", "002"], confirmations: { "001": Date.now() }, closed: Date.now(), until: Date.now() },
    ],
    checks: [
      {
        id: "chk-1",
        trigger: "manual",
        participants: ["001", "002"],
        delivered: { "001": Date.now() },
        confirmed: { "001": Date.now() },
        declined: {},
        until: Date.now() - 1000,
        finalized: true,
      },
    ],
    exercises: [
      {
        id: "ex-1",
        title: "首页排版",
        participants: ["001", "002"],
        drafts: {},
        submissions: { "001": { version: 1, html: "<!doctype html><html><head></head><body>甲</body></html>", css: "", at: Date.now() } },
        closed: Date.now(),
      },
    ],
    materials: [{ id: "mat-1", name: "示例图片.png", type: "image/png", at: Date.now() }],
    windowPolicy: { global: false, onTop: false, overrides: {} },
    ...overrides,
  };
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "uuuclass-zip-"));
}

test("export writes a complete classroom archive that reads back intact", async () => {
  const dir = tempDir();
  const file = path.join(dir, "classroom.zip");
  const classroom = sampleClassroom();
  const result = await exportClassroomZip({ classroom, statistics: { students: [] }, version: "0.2.0", file });
  assert.equal(result.ok, true);
  assert.ok(fs.existsSync(file));
  assert.equal(result.summary.submissions, 1);
  assert.equal(result.summary.attendanceRounds, 1);

  const archive = await readClassroomZip(file);
  assert.equal(archive.manifest.format, FORMAT);
  assert.equal(archive.manifest.role, "teacher");
  assert.equal(archive.classroom.id, classroom.id);
  assert.equal(archive.classroom.exercises[0].submissions["001"].version, 1);
  assert.equal(archive.summary.roster, 2);
  assert.ok(archive.statistics);
});

test("a tampered classroom.json fails the manifest checksum", async () => {
  const dir = tempDir();
  const file = path.join(dir, "classroom.zip");
  await exportClassroomZip({ classroom: sampleClassroom(), version: "0.2.0", file });
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  zip.file("classroom.json", JSON.stringify(sampleClassroom({ title: "被篡改" })));
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer" }));
  await assert.rejects(() => readClassroomZip(file), /校验失败/);
});

test("an unexpected entry is rejected instead of being extracted", async () => {
  const dir = tempDir();
  const file = path.join(dir, "classroom.zip");
  await exportClassroomZip({ classroom: sampleClassroom(), version: "0.2.0", file });
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  zip.file("../escape.txt", "x");
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer" }));
  await assert.rejects(() => readClassroomZip(file), /未知文件/);
});

test("an unfinished classroom cannot be exported or imported", async () => {
  const dir = tempDir();
  const file = path.join(dir, "classroom.zip");
  await assert.rejects(
    () => exportClassroomZip({ classroom: sampleClassroom({ ended: 0 }), version: "0.2.0", file }),
    /已结束/,
  );
  await exportClassroomZip({ classroom: sampleClassroom(), version: "0.2.0", file });
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  zip.file("classroom.json", JSON.stringify(sampleClassroom({ ended: 0 })));
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer" }));
  await assert.rejects(() => readClassroomZip(file), /校验失败|尚未结束/);
});

test("import keeps the live classroom last and never duplicates an identity", () => {
  const dir = tempDir();
  const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now);
  classroom.act("create", { title: "进行中的课堂" });
  const activeId = classroom.current().id;

  const imported = sampleClassroom();
  classroom.importHistory(imported);
  assert.equal(classroom.current().id, activeId, "the live classroom stays current");
  assert.equal(classroom.s.classes.length, 2);
  assert.ok(classroom.s.classes.some((item) => item.id === imported.id && item.importedAt));

  assert.throws(() => classroom.importHistory(imported), /already exists/);
});
