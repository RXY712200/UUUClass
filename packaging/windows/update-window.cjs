"use strict";
// Independent startup update window (owner requirement §199).
// One plain local BrowserWindow shown before the role product loads:
//   checking -> downloading (real progress) -> verified/installing -> quit+install
// or a bounded failure notice followed by ordinary entry into the intact app.
// The window cannot be closed while an update is still in flight; once a full
// package has been verified the install is mandatory and has no skip/later path.
const path = require("node:path");

const DEFAULT_NOTICE_MS = 6000;
const CHANNEL = "uuuclass-update";

function createUpdateWindow({
  BrowserWindow,
  ipcMain,
  dir,
  noticeMs = DEFAULT_NOTICE_MS,
} = {}) {
  let win = null;
  let loaded = false;
  let destroyed = false;
  // Only the failure notice (and our own shutdown) may be closed by the user; an
  // in-flight check/download and a verified install cannot.
  let enterAllowed = false;
  let current = { phase: "checking" };
  let noticeTimer = null;
  let noticeResolve = null;
  let ipcHandler = null;
  let showTimer = null;

  function send(state) {
    if (!win || destroyed || !loaded) return;
    try {
      win.webContents.send(CHANNEL + ":state", state);
    } catch {}
  }

  function push(state) {
    current = state;
    send(state);
  }

  function finishNotice() {
    if (!noticeResolve) return;
    const resolve = noticeResolve;
    noticeResolve = null;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    resolve();
  }

  function show() {
    if (!win || destroyed) return;
    try {
      if (typeof win.isVisible === "function" && win.isVisible()) return;
      win.show();
    } catch {}
  }

  function destroy() {
    destroyed = true;
    enterAllowed = true;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    if (ipcMain && ipcHandler) {
      try {
        ipcMain.removeListener(CHANNEL + ":enter", ipcHandler);
      } catch {}
      ipcHandler = null;
    }
    const target = win;
    win = null;
    loaded = false;
    if (target) {
      try {
        if (!target.isDestroyed()) target.destroy();
      } catch {}
    }
    finishNotice();
  }

  try {
    if (typeof BrowserWindow !== "function") throw new Error("no BrowserWindow");
    win = new BrowserWindow({
      width: 420,
      height: 220,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      minimizable: true,
      show: false,
      center: true,
      title: "UUUCLASS 更新",
      autoHideMenuBar: true,
      backgroundColor: "#f4f5f7",
      webPreferences: {
        preload: path.join(dir, "update-window-preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: false,
      },
    });
  } catch {
    win = null;
  }

  if (win) {
    try {
      win.on("close", (event) => {
        if (enterAllowed) return;
        try {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
        } catch {}
      });
    } catch {}
    try {
      win.once("closed", () => {
        destroyed = true;
        win = null;
        finishNotice();
      });
    } catch {}
    try {
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    } catch {}
    try {
      win.webContents.on("will-navigate", (event) => {
        try {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
        } catch {}
      });
    } catch {}
    try {
      win.webContents.once("did-finish-load", () => {
        loaded = true;
        send(current);
        show();
      });
    } catch {}
    try {
      win.once("ready-to-show", () => show());
    } catch {}
    try {
      win.loadFile(path.join(dir, "update-window.html"));
    } catch {}
    // Guarantee the window is visible even if the renderer never reports ready.
    showTimer = setTimeout(() => {
      showTimer = null;
      show();
    }, 1500);
    if (showTimer.unref) showTimer.unref();
  }

  if (ipcMain && typeof ipcMain.on === "function") {
    ipcHandler = () => {
      if (enterAllowed) finishNotice();
    };
    try {
      ipcMain.on(CHANNEL + ":enter", ipcHandler);
    } catch {
      ipcHandler = null;
    }
  }

  return {
    get visible() {
      return Boolean(win) && !destroyed;
    },
    status(event) {
      if (!event || typeof event !== "object") return;
      const phase = String(event.phase || "");
      if (!phase) return;
      const next = { phase };
      if (typeof event.version === "string" && event.version) next.version = event.version;
      push(next);
    },
    progress(progress) {
      if (!progress || progress.done) return;
      const received = Number(progress.received) || 0;
      const total = Number(progress.total) || 0;
      push({
        phase: "downloading",
        ...(current.version ? { version: current.version } : {}),
        received,
        total,
      });
    },
    // Bounded failure notice: resolves after noticeMs, on the user's "进入" click,
    // or when the window is closed; it never blocks ordinary entry forever.
    notice(message) {      enterAllowed = true;
      push({
        phase: "notice",
        message: typeof message === "string" && message ? message : "已进入当前版本。",
      });
      return new Promise((resolve) => {
        noticeResolve = resolve;
        noticeTimer = setTimeout(() => {
          noticeTimer = null;
          finishNotice();
        }, Math.max(0, Number(noticeMs) || 0));
      });
    },
    // The quit sequence must be able to close this window: only the real quit
    // (Electron "before-quit") permits it, so an in-flight attempt still cannot
    // be dismissed by an ordinary window close.
    allowClose() {
      enterAllowed = true;
    },
    close() {
      destroy();
    },
  };
}

module.exports = { createUpdateWindow, DEFAULT_NOTICE_MS, CHANNEL };
