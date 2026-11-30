"use strict";
// End-to-end startup update through the real packaged entry, controller and
// gate: pointer -> signed manifest -> streamed verified package -> mandatory
// install handoff (stub helper) instead of entering the old product.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const packaging = __dirname;

const ELECTRON_STUB = `"use strict";
const fs = require("node:fs");
const path = require("node:path");
let userData = "";
const windows = [];
const willQuit = [];
const sent = [];
class BrowserWindow {
  constructor(options) {
    this.options = options;
    this.handlers = {};
    this.visible = false;
    this.destroyed = false;
    this.webContents = {
      loadHandler: null,
      send(channel, payload) { sent.push(payload); },
      setWindowOpenHandler() {},
      on() {},
      once(event, handler) { if (event === "did-finish-load") this.loadHandler = handler; },
    };
    windows.push(this);
  }
  on(event, handler) { (this.handlers[event] = this.handlers[event] || []).push(handler); }
  once(event, handler) { (this.handlers[event] = this.handlers[event] || []).push(handler); }
  loadFile() { const handler = this.webContents.loadHandler; if (handler) setImmediate(handler); }
  show() { this.visible = true; }
  isVisible() { return this.visible; }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; for (const handler of this.handlers.closed || []) handler(); }
  static getAllWindows() { return windows.filter((item) => !item.destroyed); }
}
const app = {
  getPath(name) {
    if (name === "appData") return process.env.ENTRY_TEST_BASE;
    if (name === "userData") return userData || process.env.ENTRY_TEST_BASE;
    return process.env.ENTRY_TEST_BASE;
  },
  setPath(name, value) { if (name === "userData") userData = value; },
  getVersion() { return "0.1.0"; },
  requestSingleInstanceLock() { return true; },
  quit() { for (const handler of willQuit.slice()) handler({ defaultPrevented: false }); },
  on() {},
  once(event, handler) { if (event === "will-quit") willQuit.push(handler); },
  removeListener(event, handler) {
    if (event !== "will-quit") return;
    const index = willQuit.indexOf(handler);
    if (index >= 0) willQuit.splice(index, 1);
  },
  whenReady() { return Promise.resolve(); },
};
process.on("exit", () => {
  try { fs.writeFileSync(path.join(process.env.ENTRY_TEST_BASE, "states.json"), JSON.stringify(sent)); } catch {}
});
module.exports = {
  app,
  dialog: { showMessageBox: async () => ({ response: 0 }) },
  BrowserWindow,
  ipcMain: { on() {}, removeListener() {} },
};`;

const HANDOFF_STUB = `"use strict";
const fs = require("node:fs");
const path = require("node:path");
module.exports = {
  async startInstallHandoff({ filePath, manifest }) {
    const base = process.env.ENTRY_TEST_BASE;
    fs.writeFileSync(
      path.join(base, "install.json"),
      JSON.stringify({ version: manifest.version, size: fs.statSync(filePath).size, file: filePath }),
    );
    const mark = (value) =>
      fs.writeFileSync(path.join(base, "handoff.json"), JSON.stringify({ committed: value }));
    return {
      restart: true,
      handoffFiles: {},
      commit() { mark(true); return true; },
      cancel() { mark(false); return true; },
    };
  },
};`;

function serve() {
  const routes = {};
  return new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      const route = routes[(request.url || "").split("?")[0]];
      if (!route) {
        response.writeHead(404);
        response.end("not found");
        return;
      }
      response.writeHead(200, {
        "content-length": route.body.length,
        "content-type": route.type || "application/octet-stream",
      });
      response.end(route.body);
    });
    server.listen(0, "127.0.0.1", () =>
      resolve({ server, port: server.address().port, routes }),
    );
  });
}

function waitForExit(child) {
  return new Promise((resolve) => child.once("exit", (code) => resolve(code)));
}

test("a verified package installs automatically instead of entering the old app", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-entry-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const artifact = crypto.randomBytes(300 * 1024);
  const artifactPath = path.join(dir, "artifact.bin");
  fs.writeFileSync(artifactPath, artifact);
  const publicKeyPath = path.join(dir, "public.pem");
  const feed = await serve();
  const port = feed.port;
  t.after(() => feed.server.close());
  const apiBase = `http://127.0.0.1:${port}/api/v5/repos/Phoenix3084/UUUClass/releases`;
  const installerUrl = `${apiBase}/v0.1.1/attach_files/UUUCLASS-0.1.1-teacher-x64.exe/download`;
  const manifestName = "UUUCLASS-0.1.1-teacher-x64.manifest.json";
  const made = spawnSync(
    process.execPath,
    [
      path.join(packaging, "make-test-manifest.cjs"),
      "--artifact", artifactPath,
      "--version", "0.1.1",
      "--role", "teacher",
      "--url", installerUrl,
      "--out", path.join(dir, manifestName),
      "--public-key-out", publicKeyPath,
    ],
    { encoding: "utf8" },
  );
  assert.equal(made.status, 0, made.stderr);
  const metadata = fs.readFileSync(path.join(dir, manifestName));
  Object.assign(feed.routes, {
    "/version.txt": { body: Buffer.from("0.1.1\n"), type: "text/plain; charset=utf-8" },
    [`/api/v5/repos/Phoenix3084/UUUClass/releases/v0.1.1/attach_files/${manifestName}/download`]: {
      body: metadata,
      type: "application/json",
    },
    [`/api/v5/repos/Phoenix3084/UUUClass/releases/v0.1.1/attach_files/UUUCLASS-0.1.1-teacher-x64.exe/download`]: {
      body: artifact,
    },
  });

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
  fs.writeFileSync(path.join(appDir, "update-handoff.cjs"), HANDOFF_STUB);
  fs.writeFileSync(path.join(appDir, "update-config.json"), "{}");
  fs.writeFileSync(
    path.join(appDir, "package.json"),
    JSON.stringify({ name: "uuuclass-teacher", version: "0.1.0", role: "teacher", main: "entry.cjs" }),
  );
  fs.writeFileSync(path.join(appDir, "node_modules", "electron", "index.js"), ELECTRON_STUB);
  fs.writeFileSync(
    path.join(appDir, "main.original.cjs"),
    `"use strict"; require("node:fs").writeFileSync(require("node:path").join(process.env.ENTRY_TEST_BASE, "entered.json"), "{}");`,
  );

  const feedPort = feed.port;
  const child = spawn(process.execPath, [path.join(appDir, "entry.cjs")], {
    cwd: appDir,
    env: {
      ...process.env,
      ENTRY_TEST_BASE: dir,
      UUUCLASS_TEST_NO_DIALOG: "1",
      UUUCLASS_UPDATE_NOTICE_MS: "10",
      UUUCLASS_TEST_UPDATE_HTTP: "1",
      UUUCLASS_UPDATE_VERSION_POINTER: `http://127.0.0.1:${feedPort}/version.txt`,
      UUUCLASS_TEST_ATOMGIT_BASE: `http://127.0.0.1:${feedPort}/api/v5/repos/Phoenix3084/UUUClass/releases`,
      UUUCLASS_UPDATE_HOSTS: "127.0.0.1",
      UUUCLASS_UPDATE_PUBLIC_KEY: fs.readFileSync(publicKeyPath, "utf8"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  const code = await waitForExit(child);
  assert.equal(code, 0, stderr);
  assert.equal(fs.existsSync(path.join(dir, "entered.json")), false, "the old app is not entered");

  const install = JSON.parse(fs.readFileSync(path.join(dir, "install.json"), "utf8"));
  assert.equal(install.version, "0.1.1");
  assert.equal(install.size, artifact.length);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "handoff.json"), "utf8")), {
    committed: true,
  });

  const states = JSON.parse(fs.readFileSync(path.join(dir, "states.json"), "utf8"));
  const phases = states.map((state) => state.phase);
  assert.ok(phases.includes("checking"), phases.join(","));
  assert.ok(phases.includes("downloading"), phases.join(","));
  assert.ok(phases.includes("verified"), phases.join(","));
  assert.equal(phases[phases.length - 1], "installing", phases.join(","));
  const progress = states.filter((state) => state.phase === "downloading" && state.total > 0);
  assert.ok(progress.length > 0, "real download progress is reported");
  assert.equal(progress[progress.length - 1].total, artifact.length);
  assert.equal(phases.includes("notice"), false, "a verified package never shows a skip notice");
});
