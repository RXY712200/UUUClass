"use strict";
// Focused startup fixture for the packaged entry. Electron is a labeled double
// (node_modules/electron stub); the product main is a stub that records what it
// received. No GUI, no installer, no network.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const packaging = __dirname;

function buildApp(t, role) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-entry-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const appDir = path.join(dir, "app");
  fs.mkdirSync(path.join(appDir, "node_modules", "electron"), { recursive: true });
  for (const file of [
    "entry.cjs",
    "update-gate.cjs",
    "update-actions.cjs",
    "update-handoff.cjs",
    "update-lifecycle.cjs",
    "update-state.cjs",
    "update-window.cjs",
    "update-window.html",
    "update-window-preload.cjs",
    "version-pointer.cjs",
    "atomgit-resolver.cjs",
  ])
    fs.copyFileSync(path.join(packaging, file), path.join(appDir, file));
  fs.writeFileSync(
    path.join(appDir, "update-config.json"),
    JSON.stringify({ feedUrl: "", publicKeyPem: "", allowedHosts: "" }),
  );
  fs.writeFileSync(
    path.join(appDir, "package.json"),
    JSON.stringify({ name: "uuuclass-" + role, version: "0.1.0", role, main: "entry.cjs" }),
  );
  fs.writeFileSync(
    path.join(appDir, "node_modules", "electron", "index.js"),
    `"use strict";
const log = [];
let userData = "";
const base = process.env.ENTRY_TEST_BASE;
const app = {
  getPath(name) {
    if (name === "appData") return base;
    if (name === "userData") return userData || base;
    if (name === "temp") return base;
    if (name === "exe") return require("node:path").join(process.cwd(), "UUUCLASS-Teacher.exe");
    return base;
  },
  setPath(name, value) { if (name === "userData") { userData = value; log.push("setPath:userData"); } },
  getVersion() { return "0.1.0"; },
  requestSingleInstanceLock() { log.push("lock"); return true; },
  quit() { log.push("quit"); },
  on() {},
  once() {},
  whenReady() { return Promise.resolve(); },
};
module.exports = {
  app,
  dialog: { showMessageBox: async () => ({ response: 0 }) },
  BrowserWindow: { getAllWindows: () => [] },
  globalShortcut: { register: () => { log.push("shortcut"); }, unregisterAll: () => {} },
  __log: log,
};`,
  );
  fs.writeFileSync(
    path.join(appDir, "main.original.cjs"),
    `"use strict";
const fs = require("node:fs");
const path = require("node:path");
const electron = require("electron");
fs.writeFileSync(
  path.join(process.env.ENTRY_TEST_BASE, "record.json"),
  JSON.stringify({
    role: process.env.UUUCLASS_ROLE,
    argv: process.argv,
    userData: electron.app.getPath("userData"),
    log: electron.__log,
    roleMarker: (() => { try { return JSON.parse(fs.readFileSync(path.join(electron.app.getPath("userData"), "packaged-role.json"), "utf8")); } catch { return null; } })(),
    hasLifecycle: typeof globalThis.__uuuclassUpdates?.menuItem === "function",
  }),
);`,
  );
  return { dir, appDir };
}

function runEntry(appDir, env, extraArgs = []) {
  return spawnSync(process.execPath, [path.join(appDir, "entry.cjs"), ...extraArgs], {
    cwd: appDir,
    env: {
      ...process.env,
      UUUCLASS_TEST_NO_DIALOG: "1",
      ...env,
    },
    encoding: "utf8",
    timeout: 30000,
  });
}

test("the packaged role cannot be overridden by conflicting argv or env", (t) => {
  const { dir, appDir } = buildApp(t, "student");
  const result = runEntry(appDir, {
    ENTRY_TEST_BASE: dir,
    UUUCLASS_ROLE: "teacher",
    UUUCLASS_TEST_USER_DATA: path.join(dir, "test-data"),
  });
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(fs.readFileSync(path.join(dir, "record.json"), "utf8"));
  assert.equal(record.role, "student");
  assert.ok(record.argv.includes("--role=student"));
  assert.equal(record.argv.some((value) => value === "--role=teacher"), false);
  assert.equal(record.userData, path.join(dir, "test-data"));
  assert.equal(record.roleMarker.role, "student");
  assert.equal(record.roleMarker.version, "0.1.0");
  assert.ok(record.log.includes("setPath:userData"));
  assert.ok(record.log.includes("lock"));
  assert.ok(
    record.log.indexOf("setPath:userData") < record.log.indexOf("lock"),
    "user data is chosen before the single-instance lock",
  );
  assert.equal(record.log.filter((value) => value === "lock").length, 1);
});

test("the default user data directory is role-scoped before bootstrap", (t) => {
  const teacher = buildApp(t, "teacher");
  const result = runEntry(teacher.appDir, {
    ENTRY_TEST_BASE: teacher.dir,
    UUUCLASS_TEST_NO_DIALOG: "1",
  });
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(fs.readFileSync(path.join(teacher.dir, "record.json"), "utf8"));
  assert.equal(record.role, "teacher");
  assert.ok(record.userData.endsWith("uuuclass-teacher") || record.userData.endsWith("uuuclass-student"));
  assert.equal(record.roleMarker.role, "teacher");
});

test("an explicit --user-data-dir test override is preserved", (t) => {
  const { dir, appDir } = buildApp(t, "teacher");
  const override = path.join(dir, "explicit data dir");
  const result = runEntry(
    appDir,
    { ENTRY_TEST_BASE: dir, UUUCLASS_TEST_NO_DIALOG: "1" },
    ["--user-data-dir=" + override],
  );
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(fs.readFileSync(path.join(dir, "record.json"), "utf8"));
  assert.equal(record.userData, override);
});
