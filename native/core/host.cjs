"use strict";
// Electron-free host for the portable classroom modules.
//
// The native client keeps the tested JS authority and transport instead of
// rewriting them in C#. This host supplies the small set of Electron facilities
// those modules call (ipcMain handler registration, dialogs, clipboard, path
// opening, window policy, image decode) through one framed stdio channel that
// the WPF process owns. Business logic therefore stays in the original modules.
const fs = require("node:fs");
const path = require("node:path");

class RpcError extends Error {
  constructor(message, code) {
    super(String(message || "operation failed"));
    this.code = code || "ERROR";
  }
}

// Upper bound for one native dialog round-trip. Ordinary dialogs answer in
// seconds; a lost answer must fail the operation rather than stall the queue.
const UI_TIMEOUT_MS = 10 * 60 * 1000;

// One registry shaped like Electron's ipcMain so the original registration
// modules (maintenance-ipc, server-profile-ipc, student-maintenance-ipc) can be
// reused unchanged.
function createIpcRegistry() {
  const invokers = new Map();
  const listeners = new Map();
  return {
    handle(channel, fn) {
      invokers.set(channel, fn);
    },
    removeHandler(channel) {
      invokers.delete(channel);
    },
    on(channel, fn) {
      const list = listeners.get(channel) || [];
      list.push(fn);
      listeners.set(channel, list);
    },
    channels() {
      return [...invokers.keys()];
    },
    async invoke(channel, event, ...args) {
      const handler = invokers.get(channel);
      if (!handler) throw new RpcError(`Unknown operation: ${channel}`, "UNKNOWN_OP");
      return await handler(event, ...args);
    },
  };
}

function createHost({ role, dataDir, version, send }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const ipc = createIpcRegistry();
  const pending = new Map();
  let nextDialogId = 1;
  let closed = false;

  function request(kind, options) {
    const id = nextDialogId++;
    return new Promise((resolve, reject) => {
      // A native window that never answers (closed window, crashed UI) must not
      // pin the business queue forever; the pending entry expires explicitly.
      const timer = setTimeout(() => {
        if (!pending.delete(id)) return;
        reject(new RpcError("原生界面未能在限定时间内响应请求", "UI_TIMEOUT"));
      }, UI_TIMEOUT_MS);
      if (timer.unref) timer.unref();
      pending.set(id, { resolve, reject, kind, timer });
      try {
        send({ event: "ui.request", data: { id, kind, options: options || {} } });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  function answer(id, result, error) {
    const entry = pending.get(Number(id));
    if (!entry) return false;
    pending.delete(Number(id));
    clearTimeout(entry.timer);
    if (error) entry.reject(new RpcError(error, "UI_REJECTED"));
    else entry.resolve(result);
    return true;
  }

  // Window/dialog/clipboard/image facilities. Everything that needs the user or
  // the OS surfaces as a `ui.request` event handled by the native window.
  const dialog = {
    async showSaveDialog(winOrOptions, maybeOptions) {
      const options = maybeOptions || winOrOptions || {};
      return await request("save", {
        title: options.title || "",
        defaultPath: options.defaultPath || "",
        filters: (options.filters || []).map((f) => ({
          name: f.name || "",
          extensions: f.extensions || [],
        })),
      });
    },
    async showOpenDialog(winOrOptions, maybeOptions) {
      const options = maybeOptions || winOrOptions || {};
      const properties = options.properties || [];
      return await request("open", {
        title: options.title || "",
        multiple: properties.includes("multiSelections") || properties.includes("multiSelections"),
        directory: properties.includes("openDirectory"),
        filters: (options.filters || []).map((f) => ({
          name: f.name || "",
          extensions: f.extensions || [],
        })),
      });
    },
    async showMessageBox(winOrOptions, maybeOptions) {
      const options = maybeOptions || winOrOptions || {};
      return await request("message", {
        type: options.type || "info",
        title: options.title || "",
        message: options.message || "",
        detail: options.detail || "",
        buttons: options.buttons || ["确定"],
        defaultId: options.defaultId ?? 0,
        cancelId: options.cancelId ?? (options.buttons ? options.buttons.length - 1 : 0),
      });
    },
    async showErrorBox(title, content) {
      await request("message", {
        type: "error",
        title: String(title || ""),
        message: String(content || ""),
        buttons: ["确定"],
        defaultId: 0,
        cancelId: 0,
      });
    },
  };

  const clipboard = {
    async writeText(text) {
      return await request("clipboard.write", { text: String(text) });
    },
    async readText() {
      return (await request("clipboard.read", {})) || "";
    },
  };

  const shell = {
    async openPath(target) {
      return await request("shell.openPath", { path: String(target) });
    },
  };

  // Image conversion is a native capability: WPF decodes the file and returns a
  // PNG data URL so no imaging runtime has to be recomputed in JS.
  const images = {
    async readAsPngDataUrl(filePath) {
      return await request("image.readPng", { path: String(filePath) });
    },
  };

  const windows = {
    async applyPolicy(policy) {
      return await request("window.policy", {
        active: policy?.active === true,
        onTop: policy?.onTop === true,
      });
    },
  };

  return {
    role,
    dataDir,
    version,
    ipc,
    dialog,
    clipboard,
    shell,
    images,
    windows,
    request,
    answer,
    send,
    isClosed: () => closed,
    close() {
      closed = true;
      for (const [, entry] of pending) {
        clearTimeout(entry.timer);
        entry.reject(new RpcError("core shutting down", "CLOSED"));
      }
      pending.clear();
    },
    // Event-shaped sender used where the original code calls webContents.send.
    once(channel, data) {
      send({ event: channel, data });
    },
  };
}

// Synthetic Electron-like event for the reused handler modules.
function eventFor(role) {
  const mainFrame = { role, synthetic: true };
  return {
    sender: { id: 1, mainFrame },
    senderFrame: mainFrame,
  };
}

function readJsonFile(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value));
  fs.renameSync(temporary, file);
}

module.exports = { createHost, eventFor, readJsonFile, writeJsonAtomic, RpcError };
