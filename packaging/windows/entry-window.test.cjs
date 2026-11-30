"use strict";
// Startup window wiring through the packaged entry: the independent update
// window exists before the check, a clean result enters immediately, and a
// bounded failure notice still enters the intact app exactly once.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const packaging = __dirname;

const ELECTRON_STUB = `"use strict";
const path = require("node:path");
let userData = "";
const windows = [];
let prematureQuit = false;
class BrowserWindow {
  constructor(options) {
    this.options = options;
    this.handlers = {};
    this.visible = false;
    this.destroyed = false;
    this.webContents = {
      sent: [],
      handlers: {},
      loadHandler: null,
      send(channel, payload) { this.sent.push({ channel, payload }); },
      setWindowOpenHandler() {},
      on(event, handler) { (this.handlers[event] = this.handlers[event] || []).push(handler); },
      once(event, handler) { if (event === "did-finish-load") this.loadHandler = handler; },
    };
    windows.push(this);
    app.emit("browser-window-created", {}, this);
  }
  on(event, handler) { (this.handlers[event] = this.handlers[event] || []).push(handler); }
  once(event, handler) { (this.handlers[event] = this.handlers[event] || []).push(handler); }
  loadFile() { const handler = this.webContents.loadHandler; if (handler) setImmediate(handler); }
  show() { this.visible = true; }
  isVisible() { return this.visible; }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; if (!BrowserWindow.getAllWindows().length) prematureQuit = true; for (const handler of this.handlers.closed || []) handler(); }
  static getAllWindows() { return windows.filter((item) => !item.destroyed); }
}
const app = Object.assign(new (require("node:events").EventEmitter)(), {
  getPath(name) {
    if (name === "appData") return process.env.ENTRY_TEST_BASE;
    if (name === "userData") return userData || process.env.ENTRY_TEST_BASE;
    return process.env.ENTRY_TEST_BASE;
  },
  setPath(name, value) { if (name === "userData") userData = value; },
  getVersion() { return "0.1.0"; },
  requestSingleInstanceLock() { return true; },
  quit() {},
  whenReady() { return Promise.resolve(); },
});
module.exports = {
  app,
  dialog: { showMessageBox: async () => ({ response: 0 }) },
  BrowserWindow,
  ipcMain: { on() {}, removeListener() {} },
  __windows: windows,
  __prematureQuit: () => prematureQuit,
};`;

function buildApp(t, { lifecycle, noticeMs = 10 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-entry-window-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const appDir = path.join(dir, "app");
  fs.mkdirSync(path.join(appDir, "node_modules", "electron"), { recursive: true });
  for (const file of [
    "entry.cjs",
    "update-gate.cjs",
    "update-actions.cjs",
    "update-handoff.cjs",
    "update-state.cjs",
    "update-window.cjs",
    "update-window.html",
    "update-window-preload.cjs",
    "version-pointer.cjs",
    "atomgit-resolver.cjs",
  ])
    fs.copyFileSync(path.join(packaging, file), path.join(appDir, file));
  fs.writeFileSync(path.join(appDir, "update-lifecycle.cjs"), lifecycle);
  fs.writeFileSync(path.join(appDir, "update-config.json"), "{}");
  fs.writeFileSync(
    path.join(appDir, "package.json"),
    JSON.stringify({ name: "uuuclass-teacher", version: "0.1.0", role: "teacher", main: "entry.cjs" }),
  );
  fs.writeFileSync(path.join(appDir, "node_modules", "electron", "index.js"), ELECTRON_STUB);
  fs.writeFileSync(
    path.join(appDir, "main.original.cjs"),
    `"use strict";
const fs = require("node:fs");
const path = require("node:path");
const electron = require("electron");
fs.writeFileSync(path.join(process.env.ENTRY_TEST_BASE, "entered.json"), JSON.stringify({
  count: 1,
  windows: electron.__windows.length,
  visibleAtEntry: electron.__windows.filter((item) => item.visible && !item.destroyed).length,
  aliveAtEntry: electron.BrowserWindow.getAllWindows().length,
  sent: electron.__windows.map((item) => item.webContents.sent),
}));
setTimeout(() => {
  new electron.BrowserWindow({});
  setImmediate(() => setImmediate(() => fs.writeFileSync(path.join(process.env.ENTRY_TEST_BASE, "handoff.json"), JSON.stringify({ prematureQuit: electron.__prematureQuit(), alive: electron.BrowserWindow.getAllWindows().length, updateDestroyed: electron.__windows[0].destroyed }))));
}, 10);`,
  );
  return { dir, appDir, noticeMs };
}

function run(appDir, dir, noticeMs) {
  return spawnSync(process.execPath, [path.join(appDir, "entry.cjs")], {
    cwd: appDir,
    env: {
      ...process.env,
      ENTRY_TEST_BASE: dir,
      UUUCLASS_TEST_NO_DIALOG: "1",
      UUUCLASS_UPDATE_NOTICE_MS: String(noticeMs),
    },
    encoding: "utf8",
    timeout: 30000,
  });
}

test("the startup update window exists before the check and a clean result enters once", (t) => {
  const { dir, appDir, noticeMs } = buildApp(t, {
    lifecycle: `"use strict";
module.exports = { createUpdateLifecycle() {
  const electron = require("electron");
  return {
    checkStartup: async () => ({ action: "enter", current: true, windowsAtCheck: electron.__windows.length }),
    checkManual: async () => ({ action: "enter" }),
    menuItem: () => ({ label: "x" }),
  };
} };`,
    noticeMs: 10,
  });
  const result = run(appDir, dir, noticeMs);
  assert.equal(result.status, 0, result.stderr);
  const entered = JSON.parse(fs.readFileSync(path.join(dir, "entered.json"), "utf8"));
  assert.equal(entered.count, 1);
  assert.equal(entered.windows, 1, "exactly one startup update window is created");
  assert.equal(entered.aliveAtEntry, 1, "startup window remains alive during async product initialization");
  const handoff = JSON.parse(fs.readFileSync(path.join(dir, "handoff.json"), "utf8"));
  assert.deepEqual(handoff, { prematureQuit: false, alive: 1, updateDestroyed: true });
});

test("a bounded failure notice enters the intact app and shows the update window", (t) => {
  const { dir, appDir, noticeMs } = buildApp(t, {
    lifecycle: `"use strict";
module.exports = { createUpdateLifecycle() {
  return {
    checkStartup: async () => ({ action: "enter", reason: "version pointer unavailable", notice: "下载失败，已进入当前版本。" }),
    checkManual: async () => ({ action: "enter" }),
    menuItem: () => ({ label: "x" }),
  };
} };`,
    noticeMs: 10,
  });
  const started = Date.now();
  const result = run(appDir, dir, noticeMs);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(Date.now() - started < 15000, "the notice is bounded");
  const entered = JSON.parse(fs.readFileSync(path.join(dir, "entered.json"), "utf8"));
  assert.equal(entered.count, 1, "the intact app is entered exactly once");
  const sent = entered.sent.flat();
  const last = sent[sent.length - 1].payload;
  assert.equal(last.phase, "notice");
  assert.equal(last.message, "下载失败，已进入当前版本。");
});
