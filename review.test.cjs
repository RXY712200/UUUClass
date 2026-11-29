const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Classroom } = require("./domain.cjs"),
  { Gateway } = require("./gateway.cjs"),
  { inspectSubmission, diagnose } = require("./review.cjs");

const EXTERNAL =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="lesson.css"></head><body><h1>样式作品</h1></body></html>';
const NO_REFERENCE =
  '<!doctype html><html><head><meta charset="utf-8"><title>没有引用</title></head><body><h1>样式作品</h1></body></html>';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-review-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const d = new Classroom(path.join(dir, "data.json"));
  d.act("create", { title: "First classroom" });
  d.act("importRoster", {
    records: [
      { id: "001", name: "示例甲" },
      { id: "002", name: "示例乙" },
    ],
  });
  return { d, g: new Gateway(d) };
}
function submit(d, g, client, id, name, token, html, css, extra = {}) {
  g.command("student", client, "join", { id, name, token });
  const exercise = d.current().exercises.at(-1).id;
  g.command("student", client, "draft", {
    id,
    token,
    exercise,
    html,
    css,
    ...extra,
  });
  g.command("student", client, "submit", {
    id,
    token,
    exercise,
    html,
    css,
    ...extra,
  });
  return exercise;
}

test("review diagnostics report named CSS reference issues as warnings, not failures", () => {
  const good = inspectSubmission({
    html: EXTERNAL,
    css: "h1{color:navy}",
    cssMode: "external",
    cssFilename: "lesson.css",
  });
  assert.equal(good.ok, true);
  assert.equal(good.cssMode, "external");
  assert.equal(good.cssFilename, "lesson.css");
  assert.deepEqual(good.diagnostics, []);

  const missing = inspectSubmission({
    html: NO_REFERENCE,
    css: "h1{color:navy}",
    cssMode: "external",
    cssFilename: "lesson.css",
  });
  assert.equal(missing.ok, true);
  assert.equal(missing.diagnostics[0].code, "css-missing-reference");
  assert.equal(missing.diagnostics[0].level, "warning");

  const unmatched = inspectSubmission({
    html: '<!doctype html><link rel="stylesheet" href="other.css"><h1>x</h1>',
    css: "h1{color:navy}",
    cssMode: "external",
    cssFilename: "lesson.css",
  });
  assert.ok(
    unmatched.diagnostics.some((item) => item.code === "css-unmatched-reference"),
  );
  assert.equal(unmatched.ok, true);

  const absentFilename = inspectSubmission({
    html: NO_REFERENCE,
    css: "h1{color:navy}",
    cssMode: "external",
  });
  assert.equal(absentFilename.diagnostics[0].code, "css-filename-missing");
});

test("review diagnostics distinguish legacy, blocked remote CSS and unreadable snapshots", () => {
  const legacy = inspectSubmission({
    html: "<!doctype html><html><body><p>x</p></body></html>",
    css: "p{color:green}",
  });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.cssMode, "legacy");
  assert.ok(legacy.diagnostics.some((item) => item.code === "css-legacy-inlined"));

  const remote = inspectSubmission({
    html: '<!doctype html><link rel="stylesheet" href="https://example.com/a.css"><h1>x</h1>',
    css: "",
    cssMode: "internal",
  });
  assert.equal(remote.ok, true);
  assert.equal(remote.diagnostics[0].code, "css-remote-blocked");

  const unreadable = inspectSubmission({ html: 42, css: "" });
  assert.equal(unreadable.ok, false);
  assert.equal(unreadable.diagnostics[0].level, "error");

  const internalWithFile = inspectSubmission({
    html: "<!doctype html><h1>x</h1>",
    css: "h1{}",
    cssMode: "internal",
  });
  assert.equal(internalWithFile.ok, true);
  assert.equal(internalWithFile.diagnostics[0].code, "css-unused-content");
});

test("HTML parse recovery is a warning and never claims the page failed", () => {
  const result = inspectSubmission({
    html: "<html><body><p>no doctype</p><div><p>x</div></body></html>",
    css: "",
    cssMode: "internal",
  });
  assert.equal(result.ok, true);
  const parse = result.diagnostics.find((item) => item.code === "html-parse");
  assert.equal(parse.level, "warning");
  assert.match(parse.message, /不代表页面失败/);
});

test("review lookup is provenance scoped, read-only and free of student names", (t) => {
  const { d, g } = fixture(t);
  d.act("publish", {
    title: "external",
    minutes: 5,
    html: EXTERNAL,
    css: "",
    cssPolicy: "external",
    cssFilename: "lesson.css",
  });
  const exercise = submit(
    d,
    g,
    "a",
    "001",
    "示例甲",
    "ta",
    EXTERNAL,
    "h1{color:navy}",
    { cssMode: "external", cssFilename: "lesson.css" },
  );
  const before = JSON.stringify(d.s);
  const result = diagnose(d, d.current().id, exercise, "001");
  assert.equal(result.classroom, d.current().id);
  assert.equal(result.exercise, exercise);
  assert.equal(result.student, "001");
  const text = JSON.stringify(result);
  assert.ok(!text.includes("示例甲"), "diagnostics must not repeat student names");
  assert.equal(JSON.stringify(d.s), before, "diagnostics must not mutate state");
  assert.throws(() => diagnose(d, d.current().id, exercise, "002"), /Submission unavailable/);
  assert.throws(() => diagnose(d, "missing", exercise, "001"), /Submission unavailable/);
  assert.throws(() => diagnose(d, d.current().id, "missing", "001"), /Submission unavailable/);
});

test("historical submissions can be published as correction exercises without leaking provenance", (t) => {
  const { d, g } = fixture(t);
  d.act("publish", {
    title: "source exercise",
    minutes: 5,
    html: EXTERNAL,
    css: "",
    cssPolicy: "external",
    cssFilename: "lesson.css",
  });
  const firstClass = d.current().id;
  const firstExercise = submit(
    d,
    g,
    "a",
    "001",
    "示例甲",
    "ta",
    NO_REFERENCE,
    "h1{color:navy}",
    { cssMode: "external", cssFilename: "lesson.css" },
  );
  d.act("end");
  d.act("create", { title: "Second classroom" });
  d.act("publish", {
    title: "correction",
    minutes: 5,
    html: NO_REFERENCE,
    css: "h1{color:navy}",
    cssPolicy: "external",
    cssFilename: "lesson.css",
    source: { classroom: firstClass, exercise: firstExercise, student: "001" },
  });
  const published = d.current().exercises.at(-1);
  assert.deepEqual(published.source, {
    classroom: firstClass,
    exercise: firstExercise,
    student: "001",
  });
  assert.equal(published.cssFilename, "lesson.css");
  const view = g.command("student", "new", "join", {
    id: "999",
    name: "新同学",
    token: "t-new",
  });
  const text = JSON.stringify(view);
  assert.ok(!text.includes('"source"'), "students must not receive provenance");
  assert.ok(!text.includes("示例甲"), "students must not receive the source name");
  assert.ok(!text.includes(firstClass), "students must not receive the source classroom id");
  const teacher = g.command("teacher", "teacher", "state");
  assert.deepEqual(
    teacher.classes.at(-1).exercises.at(-1).source,
    published.source,
  );
});

test("correction sources must be immutable submissions and remain unchanged", (t) => {
  const { d, g } = fixture(t);
  d.act("publish", { title: "source", minutes: 5, html: "", css: "" });
  const firstClass = d.current().id;
  const firstExercise = submit(d, g, "a", "001", "示例甲", "ta", "<h1>final</h1>", "");
  g.command("student", "b", "join", { id: "002", name: "示例乙", token: "tb" });
  g.command("student", "b", "draft", {
    id: "002",
    token: "tb",
    exercise: firstExercise,
    html: "<h1>only a draft</h1>",
    css: "",
  });
  assert.throws(
    () =>
      d.act("publish", {
        title: "from draft",
        minutes: 5,
        html: "",
        css: "",
        source: { classroom: firstClass, exercise: firstExercise, student: "002" },
      }),
    /Invalid correction source/,
  );
  assert.throws(() =>
    d.act("prepare", {
      title: "from missing",
      minutes: 5,
      html: "",
      css: "",
      source: { classroom: firstClass, exercise: firstExercise, student: "absent" },
    }),
  );
  d.act("end");
  d.act("create", { title: "second" });
  const before = JSON.stringify(d.s.classes[0].exercises[0].submissions["001"]);
  d.act("publish", {
    title: "correction",
    minutes: 5,
    html: "<h1>final</h1>",
    css: "",
    source: { classroom: firstClass, exercise: firstExercise, student: "001" },
  });
  assert.equal(
    JSON.stringify(d.s.classes[0].exercises[0].submissions["001"]),
    before,
    "publishing a correction exercise must not modify the source submission",
  );
  let rejected = false;
  try {
    d.act("draft", {
      id: "001",
      token: "ta",
      exercise: firstExercise,
      html: "<h1>changed</h1>",
      css: "",
    });
  } catch {
    rejected = true;
  }
  assert.ok(rejected, "closed exercise rejects late drafts");
  assert.equal(
    d.s.classes[0].exercises[0].submissions["001"].html,
    "<h1>final</h1>",
  );
});

test("correction copy stays teacher only", (t) => {
  const { d, g } = fixture(t);
  d.act("publish", { title: "source", minutes: 5, html: "", css: "" });
  const exercise = submit(d, g, "a", "001", "示例甲", "ta", "<h1>x</h1>", "");
  assert.throws(
    () =>
      g.command("student", "a", "publish", {
        title: "stolen",
        minutes: 5,
        html: "<h1>x</h1>",
        css: "",
        source: { classroom: d.current().id, exercise, student: "001" },
      }),
    /Teacher operation/,
  );
  assert.throws(
    () =>
      g.command("student", "a", "deleteDefinition", {
        definition: "anything",
      }),
    /Teacher operation/,
  );
});
