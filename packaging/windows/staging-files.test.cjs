"use strict";
// The installer stages the updater as flat files in the app root. Guard that
// every local module the packaged entry can require is actually staged and
// checked, so a newly added updater module cannot be missing from a build.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function localRequires(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  if (!fs.existsSync(path.join(__dirname, file))) return seen; // created by staging
  const source = fs.readFileSync(path.join(__dirname, file), "utf8");
  for (const match of source.matchAll(/require\("\.\/([^"]+)"\)/g))
    localRequires(match[1], seen);
  return seen;
}

const stage = fs.readFileSync(path.join(__dirname, "stage-app.cjs"), "utf8");
const check = fs.readFileSync(path.join(__dirname, "staging-check.cjs"), "utf8");

test("every module required by the packaged entry is staged and verified", () => {
  for (const file of localRequires("entry.cjs")) {
    assert.ok(stage.includes('"' + file + '"'), file + " is not staged by stage-app.cjs");
    assert.ok(check.includes('"' + file + '"'), file + " is not verified by staging-check.cjs");
  }
});

test("the startup window assets ship with the installer", () => {
  for (const file of [
    "update-window.cjs",
    "update-window.html",
    "update-window-preload.cjs",
    "update-state.cjs",
  ]) {
    assert.ok(stage.includes('"' + file + '"'), file + " is not staged");
    assert.ok(check.includes('"' + file + '"'), file + " is not verified");
  }
});
