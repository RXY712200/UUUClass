"use strict";
// Focused tests for ordinary local HTML/CSS source files (no Electron GUI):
// real temp files plus the production local-document/control helpers.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  ensureHtmlPath,
  readSourceFile,
  writeSourceFile,
} = require("./local-source.cjs");
const {
  createLocalDocument,
  localSavePayload,
  editorLocked,
  networkActionsEnabled,
} = require("./local-document.cjs");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-local-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("explicit save writes real HTML and sibling CSS files that can be opened again", (t) => {
  const dir = tempDir(t);
  const target = path.join(dir, "work", "exercise");
  const written = writeSourceFile(target, {
    html: '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>A</h1></body></html>',
    css: "h1 { color: red; }",
    cssMode: "external",
    cssFilename: "style.css",
  });
  assert.equal(written.path, path.join(dir, "work", "exercise.html"));
  assert.equal(written.cssPath, path.join(dir, "work", "style.css"));
  assert.equal(fs.readFileSync(written.path, "utf8").includes("<h1>A</h1>"), true);
  assert.equal(fs.readFileSync(written.cssPath, "utf8"), "h1 { color: red; }");
  const opened = readSourceFile(written.path);
  assert.equal(opened.kind, "html");
  assert.equal(opened.css, "h1 { color: red; }");
  assert.equal(opened.cssFilename, "style.css");
  const cssOpened = readSourceFile(written.cssPath);
  assert.equal(cssOpened.kind, "css");
  assert.equal(cssOpened.content, "h1 { color: red; }");
});

test("saving cleared external CSS replaces the previous stylesheet, with an explicit name", (t) => {
  const dir = tempDir(t);
  const target = path.join(dir, "exercise.html");
  const html = '<link rel="stylesheet" href="style.css">';
  const document = { html, cssMode: "external", cssFilename: "style.css" };
  writeSourceFile(target, { ...document, css: "p { color: red; }" });
  const saved = writeSourceFile(target, { ...document, css: "" });
  assert.equal(fs.readFileSync(saved.cssPath, "utf8"), "");
  assert.equal(readSourceFile(target).cssMode, "external");
  assert.throws(() => writeSourceFile(target, { ...document, html: "unsaved", cssFilename: "" }), /CSS filename required/);
  assert.equal(fs.readFileSync(target, "utf8"), html);
});

test("a never-saved edited document is dirty; an untouched empty one is not", () => {
  const document = createLocalDocument();
  assert.equal(document.isDirty({ html: "", css: "", mode: "internal", name: "" }), false);
  assert.equal(
    document.isDirty({ html: "<h1>typed</h1>", css: "", mode: "internal", name: "" }),
    true,
    "typing before the first save must trigger the close/replace prompt",
  );
  assert.equal(
    document.isDirty({ html: "", css: "", mode: "external", name: "style.css" }),
    true,
    "a chosen CSS file is unsaved work too",
  );
});

test("a genuine new document resets the baseline and drops the previous save target", () => {
  const document = createLocalDocument();
  document.load({ html: "<h1>one</h1>", css: "", mode: "internal", name: "", path: "/tmp/one.html" });
  assert.equal(document.path, "/tmp/one.html");
  assert.equal(
    document.isDirty({ html: "<h1>changed</h1>", css: "", mode: "internal", name: "" }),
    true,
  );
  document.markSaved({ html: "<h1>changed</h1>", css: "", mode: "internal", name: "", path: "/tmp/two.html" });
  assert.equal(document.path, "/tmp/two.html");
  // Next exercise: fresh baseline, no previous file target.
  document.load({ html: "<h1>next</h1>", css: "p{}", mode: "external", name: "x.css", path: "" });
  assert.equal(document.path, "");
  assert.equal(
    document.isDirty({ html: "<h1>next</h1>", css: "p{}", mode: "external", name: "x.css" }),
    false,
  );
});

test("CSS mode and stylesheet name participate in the dirty decision", () => {
  const document = createLocalDocument();
  document.load({ html: "<h1>x</h1>", css: "p{}", mode: "internal", name: "" });
  assert.equal(
    document.isDirty({ html: "<h1>x</h1>", css: "p{}", mode: "external", name: "p.css" }),
    true,
  );
  document.markSaved({ html: "<h1>x</h1>", css: "p{}", mode: "external", name: "p.css", path: "/tmp/p.html" });
  assert.equal(
    document.isDirty({ html: "<h1>x</h1>", css: "p{}", mode: "external", name: "q.css" }),
    true,
  );
});

test("the editor stays editable after class end while a manual submission locks it", () => {
  assert.equal(editorLocked({ hasExercise: true, submitted: false }), false);
  assert.equal(editorLocked({ hasExercise: true, submitted: true }), true);
  assert.equal(editorLocked({ hasExercise: false, submitted: false }), true);
  // The server's automatic final collection must not lock the local copy.
  assert.equal(
    editorLocked({
      hasExercise: true,
      submitted: true,
      submissionAutomatic: true,
      exerciseClosed: true,
    }),
    false,
    "after class end the automatic snapshot leaves a locally editable copy",
  );
  assert.equal(
    editorLocked({
      hasExercise: true,
      submitted: true,
      submissionAutomatic: true,
      exerciseClosed: false,
    }),
    true,
  );
});

test("network draft/submit controls follow the active exercise, identity and end state", () => {
  const active = {
    classroomEnded: false,
    hasExercise: true,
    exerciseClosed: false,
    identity: "001",
    submitted: false,
  };
  assert.equal(networkActionsEnabled(active), true);
  assert.equal(networkActionsEnabled({ ...active, classroomEnded: true }), false);
  assert.equal(networkActionsEnabled({ ...active, exerciseClosed: true }), false);
  assert.equal(networkActionsEnabled({ ...active, identity: "" }), false);
  assert.equal(networkActionsEnabled({ ...active, submitted: true }), false);
  // A later legitimate exercise with a live identity re-enables them.
  assert.equal(
    networkActionsEnabled({ ...active, identity: "001", exerciseClosed: false }),
    true,
  );
});

test("the production save payload writes and reopens external HTML/CSS from real files", (t) => {
  const dir = tempDir(t);
  const document = createLocalDocument();
  document.load({
    html: '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>C</h1></body></html>',
    css: "h1 { color: blue; }",
    mode: "external",
    name: "style.css",
    path: "",
  });
  const payload = localSavePayload({
    ...document,
    html: '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>C</h1></body></html>',
    css: "h1 { color: blue; }",
    mode: "external",
    name: "style.css",
  });
  assert.deepEqual(payload, {
    html: '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>C</h1></body></html>',
    css: "h1 { color: blue; }",
    cssMode: "external",
    cssFilename: "style.css",
  });
  const written = writeSourceFile(path.join(dir, "roundtrip"), payload);
  assert.equal(written.path, path.join(dir, "roundtrip.html"));
  assert.equal(written.cssPath, path.join(dir, "style.css"), "the external sibling is actually written");
  assert.equal(fs.readFileSync(written.cssPath, "utf8"), "h1 { color: blue; }");
  const reopened = readSourceFile(written.path);
  assert.equal(reopened.css, "h1 { color: blue; }");
  assert.equal(reopened.cssFilename, "style.css");
  assert.equal(reopened.cssMode, "external");
  // Internal mode stays a single HTML file through the same payload helper.
  const internal = localSavePayload({
    html: '<!doctype html><html><head><style>p{}</style></head><body><p>x</p></body></html>',
    css: "p{}",
    mode: "internal",
    name: "",
  });
  assert.deepEqual(internal, {
    html: '<!doctype html><html><head><style>p{}</style></head><body><p>x</p></body></html>',
    css: "p{}",
    cssMode: "internal",
    cssFilename: "",
  });
  const internalWritten = writeSourceFile(path.join(dir, "one-file"), internal);
  assert.equal(internalWritten.cssPath, "");
  assert.equal(fs.existsSync(path.join(dir, "one-file.css")), false);
});

test("the chosen path gets an html extension and spaces/Chinese paths are supported", (t) => {
  const dir = tempDir(t);
  assert.equal(ensureHtmlPath(path.join(dir, "no-ext")), path.join(dir, "no-ext.html"));
  const target = path.join(dir, "课堂 作业", "我的作品");
  const written = writeSourceFile(target, { html: "<p>好</p>", css: "" });
  assert.equal(fs.readFileSync(written.path, "utf8"), "<p>好</p>");
  assert.equal(path.basename(written.path), "我的作品.html");
});

test("paired source write rolls back HTML when CSS replacement fails", t => {
  const dir = tempDir(t), html = path.join(dir,"work.html"), css = path.join(dir,"style.css");
  fs.writeFileSync(html,"original html"); fs.writeFileSync(css,"original css");
  const rename = fs.renameSync;
  fs.renameSync = (from,to) => { if (to === css && !from.endsWith(".bak")) throw Error("simulated CSS replacement failure"); return rename(from,to); };
  try { assert.throws(() => writeSourceFile(html,{html:"new",css:"",cssMode:"external",cssFilename:"style.css"}),/simulated/); }
  finally { fs.renameSync = rename; }
  assert.equal(fs.readFileSync(html,"utf8"),"original html"); assert.equal(fs.readFileSync(css,"utf8"),"original css");
  assert.deepEqual(fs.readdirSync(dir).sort(),["style.css","work.html"]);
});
test("shared source limit also checks automatically linked stylesheet before reading",t=>{
  const dir=tempDir(t),html=path.join(dir,"work.html"),css=path.join(dir,"style.css");
  fs.writeFileSync(html,'<link rel="stylesheet" href="style.css">');fs.writeFileSync(css,Buffer.alloc(2*1024*1024+1));
  assert.throws(()=>readSourceFile(html),/2 MB/);assert.throws(()=>readSourceFile(css),/2 MB/);
});
