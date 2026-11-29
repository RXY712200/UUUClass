"use strict";
// Focused tests for ordinary local HTML/CSS source files (no Electron GUI).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  ensureHtmlPath,
  readSourceFile,
  writeSourceFile,
  createLocalDocument,
} = require("./local-source.cjs");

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
  assert.equal(opened.cssMode, "external");
  const cssOpened = readSourceFile(written.cssPath);
  assert.equal(cssOpened.kind, "css");
  assert.equal(cssOpened.content, "h1 { color: red; }");
});

test("internal-CSS save keeps HTML and CSS in separate readable files", (t) => {
  const dir = tempDir(t);
  const written = writeSourceFile(path.join(dir, "plain.html"), {
    html: "<h1>B</h1>",
    css: "body { margin: 0; }",
    cssMode: "internal",
    cssFilename: "",
  });
  assert.equal(written.path, path.join(dir, "plain.html"));
  assert.equal(written.cssPath, path.join(dir, "plain.css"));
  assert.equal(fs.readFileSync(written.cssPath, "utf8"), "body { margin: 0; }");
});

test("the unsaved decision follows ordinary editor semantics", () => {
  const document = createLocalDocument();
  const first = { html: "<h1>one</h1>", css: "", path: "/tmp/one.html" };
  document.load(first);
  assert.equal(document.isDirty(first), false);
  assert.equal(
    document.isDirty({ html: "<h1>two</h1>", css: "" }),
    true,
    "editing marks the document dirty",
  );
  document.markSaved({ html: "<h1>two</h1>", css: "", path: "/tmp/two.html" });
  assert.equal(document.isDirty({ html: "<h1>two</h1>", css: "" }), false);
  assert.equal(document.path, "/tmp/two.html", "Save As changes the current path");
  document.reset();
  assert.equal(document.isDirty({ html: "anything", css: "" }), false);
});

test("the chosen path gets an html extension and spaces/Chinese paths are supported", (t) => {
  const dir = tempDir(t);
  assert.equal(ensureHtmlPath(path.join(dir, "no-ext")), path.join(dir, "no-ext.html"));
  const target = path.join(dir, "课堂 作业", "我的作品");
  const written = writeSourceFile(target, { html: "<p>好</p>", css: "" });
  assert.equal(fs.readFileSync(written.path, "utf8"), "<p>好</p>");
  assert.equal(path.basename(written.path), "我的作品.html");
});
