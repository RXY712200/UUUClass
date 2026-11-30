"use strict";
// Startup update window contract: one visible window before the role product,
// real progress, a non-cancellable verified/installing state, and a bounded
// failure notice that still allows ordinary entry. Electron is a labeled double.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createUpdateWindow, CHANNEL } = require("./update-window.cjs");

function fakeElectron() {
  const state = { windows: [] };
  class FakeWebContents {
    constructor() {
      this.sent = [];
      this.handlers = {};
      this.loadHandler = null;
      this.openHandler = null;
    }
    send(channel, payload) {
      this.sent.push({ channel, payload });
    }
    setWindowOpenHandler(handler) {
      this.openHandler = handler;
    }
    on(event, handler) {
      (this.handlers[event] = this.handlers[event] || []).push(handler);
    }
    once(event, handler) {
      if (event === "did-finish-load") this.loadHandler = handler;
      else (this.handlers[event] = this.handlers[event] || []).push(handler);
    }
    finishLoad() {
      if (this.loadHandler) this.loadHandler();
    }
  }
  class FakeWindow {
    constructor(options) {
      this.options = options;
      this.webContents = new FakeWebContents();
      this.handlers = {};
      this.visible = false;
      this.destroyed = false;
      this.file = null;
      state.windows.push(this);
    }
    on(event, handler) {
      (this.handlers[event] = this.handlers[event] || []).push(handler);
    }
    once(event, handler) {
      (this.handlers[event] = this.handlers[event] || []).push(handler);
    }
    emit(event, argument) {
      for (const handler of this.handlers[event] || []) handler(argument);
    }
    loadFile(file) {
      this.file = file;
    }
    show() {
      this.visible = true;
    }
    isVisible() {
      return this.visible;
    }
    isDestroyed() {
      return this.destroyed;
    }
    destroy() {
      this.destroyed = true;
      this.emit("closed");
    }
  }
  const ipc = {
    handlers: {},
    on(event, handler) {
      (this.handlers[event] = this.handlers[event] || []).push(handler);
    },
    removeListener(event, handler) {
      this.handlers[event] = (this.handlers[event] || []).filter((item) => item !== handler);
    },
    emit(event) {
      for (const handler of this.handlers[event] || []) handler();
    },
  };
  return { state, FakeWindow, ipc };
}

function build(noticeMs = 30) {
  const electron = fakeElectron();
  const ui = createUpdateWindow({
    BrowserWindow: electron.FakeWindow,
    ipcMain: electron.ipc,
    dir: __dirname,
    noticeMs,
  });
  return { ui, ...electron };
}

const lastState = (win) => win.webContents.sent[win.webContents.sent.length - 1].payload;

test("the window is a hidden packaging-owned surface with an isolated preload", () => {
  const { ui, state } = build();
  assert.equal(ui.visible, true);
  const win = state.windows[0];
  assert.equal(win.options.show, false);
  assert.equal(win.options.webPreferences.contextIsolation, true);
  assert.equal(win.options.webPreferences.nodeIntegration, false);
  assert.equal(win.options.webPreferences.sandbox, true);
  assert.equal(win.options.webPreferences.devTools, false);
  assert.equal(win.options.webPreferences.preload, path.join(__dirname, "update-window-preload.cjs"));
  assert.equal(win.file, path.join(__dirname, "update-window.html"));
  assert.equal(win.webContents.openHandler().action, "deny");
  assert.equal(win.visible, false, "the window is not shown before its content loads");
  win.webContents.finishLoad();
  assert.equal(win.visible, true);
  assert.equal(lastState(win).phase, "checking", "the buffered phase is replayed on load");
});

test("download progress is forwarded as determinate and fallback states", () => {
  const { ui, state } = build();
  const win = state.windows[0];
  win.webContents.finishLoad();
  ui.status({ phase: "downloading", version: "1.0.1" });
  assert.deepEqual(lastState(win), { phase: "downloading", version: "1.0.1" });
  ui.progress({ received: 512, total: 1024 });
  assert.deepEqual(lastState(win), {
    phase: "downloading",
    version: "1.0.1",
    received: 512,
    total: 1024,
  });
  ui.progress({ received: 512, total: 0 });
  assert.equal(lastState(win).total, 0, "an unknown total stays indeterminate");
  ui.progress({ done: true });
  assert.equal(lastState(win).received, 512, "the completion marker is not a state");
});

test("the window cannot be closed while an update is still in flight", () => {
  const { ui, state } = build();
  const win = state.windows[0];
  win.webContents.finishLoad();
  const prevent = () => {
    let prevented = false;
    win.emit("close", {
      preventDefault() {
        prevented = true;
      },
    });
    return prevented;
  };
  assert.equal(prevent(), true, "checking");
  ui.progress({ received: 10, total: 100 });
  assert.equal(prevent(), true, "downloading");
  ui.status({ phase: "verified", version: "1.0.1" });
  assert.equal(prevent(), true, "verified");
  ui.status({ phase: "installing", version: "1.0.1" });
  assert.equal(prevent(), true, "installing a verified package is mandatory");
  ui.close();
  assert.equal(ui.visible, false);
});

test("the real quit sequence may close the window", () => {
  const { ui, state } = build();
  const win = state.windows[0];
  win.webContents.finishLoad();
  ui.status({ phase: "installing", version: "1.0.1" });
  let prevented = false;
  win.emit("close", {
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  ui.allowClose();
  prevented = false;
  win.emit("close", {
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, false, "before-quit can close the window for the install");
});

test("the failure notice is bounded and closing it enters the current version", async () => {
  const { ui, state } = build(5000);
  const win = state.windows[0];
  win.webContents.finishLoad();
  const started = Date.now();
  let pending = true;
  const notice = ui.notice("下载失败，已进入当前版本。").then(() => {
    pending = false;
  });
  assert.equal(lastState(win).phase, "notice");
  assert.equal(lastState(win).message, "下载失败，已进入当前版本。");
  let prevented = false;
  win.emit("close", {
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, false, "a failure notice may be closed");
  win.destroy();
  await notice;
  assert.equal(pending, false);
  assert.ok(Date.now() - started < 2000, "closing the notice enters immediately");
  assert.equal(ui.visible, false);
});

test("the enter action and the timeout both release the notice", async () => {
  const first = build(5000);
  const firstNotice = first.ui.notice("检查失败。");
  first.ipc.emit(CHANNEL + ":enter");
  await firstNotice;

  const second = build(20);
  const started = Date.now();
  await second.ui.notice("检查失败。");
  assert.ok(Date.now() - started >= 15, "the notice expires on its own");
});

test("a missing Electron BrowserWindow degrades to a headless bounded flow", async () => {
  const ui = createUpdateWindow({ dir: __dirname, noticeMs: 10 });
  assert.equal(ui.visible, false);
  assert.doesNotThrow(() => {
    ui.status({ phase: "checking" });
    ui.progress({ received: 1, total: 2 });
  });
  const started = Date.now();
  await ui.notice("无法检查更新。");
  assert.ok(Date.now() - started >= 5);
  assert.doesNotThrow(() => ui.close());
});

test("the window document has no remote resource and the required states", () => {
  const html = fs.readFileSync(path.join(__dirname, "update-window.html"), "utf8");
  assert.equal(/src\s*=\s*["']https?:/i.test(html), false);
  assert.equal(/href\s*=\s*["']https?:/i.test(html), false);
  for (const id of ["spinner", "message", "bar", "detail", "enter"])
    assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /正在检查更新/);
  assert.match(html, /正在下载更新/);
  assert.match(html, /正在安全关闭并安装/);
});
