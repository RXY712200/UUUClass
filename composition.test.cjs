"use strict";
// Composition regression: both accepted feature sets are staged and registered
// once in the combined application (source-level wiring evidence; the GUI is
// checked separately in D1/D3).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

test("both feature scripts and staged modules are present", () => {
  const index = read("index.html");
  for (const script of [
    "window-policy-client.js",
    "maintenance-payload.js",
    "local-document.cjs",
    "ui.js",
  ])
    assert.ok(index.includes(`<script src="${script}">`), `missing script ${script}`);
  const build = read("build-demo.cjs");
  for (const module of [
    "material-cache.cjs",
    "window-policy-client.js",
    "statistics.cjs",
    "local-source.cjs",
    "local-document.cjs",
    "maintenance.cjs",
    "maintenance-ipc.cjs",
    "maintenance-payload.js",
    "server-profiles.cjs",
    "server-profile-ipc.cjs",
  ])
    assert.ok(build.includes(`"${module}"`), `missing staged module ${module}`);
});

test("the preload exposes both accepted APIs", () => {
  const preload = read("preload.cjs");
  for (const api of [
    "readLocalImage",
    "applyWindowPolicy",
    "appVersion",
    "serverProfilesStatus",
    "saveServerProfile",
    "openLocalSource",
    "saveLocalSource",
    "saveLocalSourceAs",
  ])
    assert.ok(preload.includes(api), `missing preload API ${api}`);
});

test("each feature IPC handler is registered exactly once", () => {
  const main = read("main.cjs");
  for (const channel of [
    "read-local-image",
    "app-version",
    "apply-window-policy",
    "retrieve-material",
    "local-open",
    "local-save",
    "local-save-as",
    "local-discard",
    "send-image",
  ]) {
    const count = (main.match(new RegExp(`ipcMain\\.handle\\("${channel}"`, "g")) || [])
      .length;
    assert.equal(count, 1, `${channel} must be registered once, got ${count}`);
  }
  assert.ok(main.includes("registerMaintenanceIpc"));
  const ipc = read("maintenance-ipc.cjs");
  for (const channel of ["maintenance-status", "maintenance-toggle", "maintenance-correct"])
    assert.ok(ipc.includes(channel), `missing maintenance IPC ${channel}`);
  assert.ok(main.includes("registerServerProfileIpc"));
  const profileIpc = read("server-profile-ipc.cjs");
  for (const channel of ["server-profiles-status", "server-profiles-save", "server-profiles-select", "server-profiles-check", "server-profiles-export", "server-profiles-import"])
    assert.ok(profileIpc.includes(channel), `missing profile IPC ${channel}`);
});

test("the combined teacher menu keeps both the statistics entry and its exact labels", () => {
  const main = read("main.cjs");
  const labels = [...main.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(labels.includes("统计"), "statistics menu missing");
  const smoke = read("desktop-recovery-smoke.cjs");
  assert.ok(
    smoke.includes('["课堂", "编辑", "查看", "设置", "诊断", "统计", "帮助", "窗口"]'),
    "desktop menu expectation out of date",
  );
});

test("the combined renderer still wires images, versions, policy and local files", () => {
  const ui = read("ui.js");
  for (const symbol of [
    "openImageViewer",
    "syncMaterials",
    "classroom.applyWindowPolicy",
    "classroom.readLocalImage",
    "saveLocal",
    "showClassEndPrompt",
    "window.LocalDocument.editorLocked",
    "window.LocalDocument.networkActionsEnabled",
    "teacherVersion",
  ])
    assert.ok(ui.includes(symbol), `missing renderer wiring ${symbol}`);
});
