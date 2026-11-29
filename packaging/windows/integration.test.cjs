"use strict";
// Real production chain: loopback AtomGit feed -> gate -> actions -> handoff ->
// lifecycle reservation/prepareQuit/will-quit commit, with a labeled process
// double for the helper (no PowerShell, no installer).
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { createUpdateLifecycle } = require("./update-lifecycle.cjs");
const { attachmentUrl } = require("./atomgit-resolver.cjs");

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" });
const artifact = Buffer.from("integration installer body");
const sha512 = crypto.createHash("sha512").update(artifact).digest("base64");
const API = "http://127.0.0.1:PORT/api/v5/repos/Phoenix3084/UUUClass/releases";

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-integration-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent((request.url || "/").split("?")[0]);
    if (url === "/version.txt") {
      response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      response.end("0.1.1\n");
      return;
    }
    if (url.includes(".manifest.json")) {
      const manifest = {
        version: "0.1.1", role: "teacher", arch: "x64",
        url: attachmentUrl({ version: "0.1.1", role: "teacher", kind: "installer", apiBase: `http://127.0.0.1:${port}` }),
        size: artifact.length, sha512,
      };
      const meta = { version: "0.1.1", publishedAt: new Date().toISOString(), manifest,
        signature: crypto.sign(null, Buffer.from(JSON.stringify(manifest)), privateKey).toString("base64") };
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(meta));
      return;
    }
    if (url.includes(".exe")) {
      response.writeHead(200, { "content-length": artifact.length });
      response.end(artifact);
      return;
    }
    response.writeHead(404);
    response.end("no");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return { dir, port, server };
}

class FakeApp extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    this.quitCalled = false;
  }
  getVersion() { return "0.1.0"; }
  getPath() { return this.dir; }
  quit() { this.quitCalled = true; }
}

async function waitFor(check, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("fixture synchronization timeout");
}

function readySpawn(captured) {
  return (file, args) => {
    const child = new EventEmitter();
    child.pid = 4242;
    child.unref = () => {};
    const index = args.indexOf("-ConfigPath");
    const config = JSON.parse(fs.readFileSync(args[index + 1], "utf8"));
    captured.config = config;
    captured.child = child;
    setImmediate(() => fs.writeFileSync(config.readyFile, "ready"));
    return child;
  };
}

async function lifecycleFor(t, { prepareQuit = async () => true, valid = async () => true } = {}) {
  const base = await fixture(t);
  const captured = {};
  const app = new FakeApp(base.dir);
  const released = [];
  globalThis.__uuuclassReserveUpdate = () => ({
    valid,
    prepareQuit,
    release: () => released.push("release"),
  });
  process.env.UUUCLASS_TEST_UPDATE_HTTP = "1";
  process.env.UUUCLASS_UPDATE_VERSION_POINTER = `http://127.0.0.1:${base.port}/version.txt`;
  process.env.UUUCLASS_TEST_ATOMGIT_BASE = `http://127.0.0.1:${base.port}`;
  process.env.UUUCLASS_UPDATE_HOSTS = "127.0.0.1";
  process.env.UUUCLASS_UPDATE_PUBLIC_KEY = pem;
  process.env.UUUCLASS_TEST_NO_DIALOG = "1";
  const lifecycle = createUpdateLifecycle({
    app, dialog: { showMessageBox: async () => ({}) }, role: "teacher", dir: base.dir,
    canUpdate: () => true, spawnImpl: readySpawn(captured),
  });
  t.after(() => {
    base.server.closeAllConnections?.();
    base.server.close();
    delete globalThis.__uuuclassReserveUpdate;
    for (const key of ["UUUCLASS_TEST_UPDATE_HTTP", "UUUCLASS_UPDATE_VERSION_POINTER", "UUUCLASS_TEST_ATOMGIT_BASE", "UUUCLASS_UPDATE_HOSTS", "UUUCLASS_UPDATE_PUBLIC_KEY"])
      delete process.env[key];
  });
  return { lifecycle, app, captured, released, dir: base.dir };
}

test("real gate/actions/lifecycle produces a commit only at will-quit", async (t) => {
  const { lifecycle, app, captured, released } = await lifecycleFor(t);
  const pending = lifecycle.checkManual();
  await waitFor(() => app.listenerCount("will-quit") === 1 && captured.config);
  assert.equal(fs.existsSync(captured.config.goFile), false, "no go before the quit decision");
  app.emit("will-quit", { defaultPrevented: false });
  const result = await pending;
  assert.equal(result.action, "restart");
  assert.equal(fs.existsSync(captured.config.goFile), true);
  assert.equal(fs.existsSync(captured.config.cancelFile), false);
  assert.ok(released.includes("release"));
});

test("a refused prepareQuit cancels the helper and releases the reservation", async (t) => {
  const { lifecycle, app, captured, released } = await lifecycleFor(t, { prepareQuit: async () => false });
  const result = await lifecycle.checkManual();
  assert.equal(result.reason, "shutdown-refused");
  assert.equal(app.quitCalled, false);
  assert.ok(captured.config);
  assert.equal(fs.existsSync(captured.config.cancelFile), true);
  assert.equal(fs.existsSync(captured.config.goFile), false);
  assert.ok(released.includes("release"));
});

test("a reservation whose underlying state is active refuses before handoff", async (t) => {
  const { lifecycle, captured, released } = await lifecycleFor(t, { valid: async () => false });
  const result = await lifecycle.checkManual();
  assert.equal(result.action, "enter");
  assert.equal(result.reason, "update refused");
  assert.equal(captured.config, undefined, "download only; no helper handoff");
  assert.ok(released.includes("release"));
});


test("a prevented quit cancels the real signed-chain attempt and removes the listener", async (t) => {
  const { lifecycle, app, captured, released } = await lifecycleFor(t);
  const pending = lifecycle.checkManual();
  await waitFor(() => app.listenerCount("will-quit") === 1 && captured.config);
  app.emit("will-quit", { defaultPrevented: true });
  const result = await pending;
  assert.equal(result.action, "enter");
  assert.equal(result.reason, "shutdown-cancelled");
  assert.equal(fs.existsSync(captured.config.goFile), false);
  assert.equal(fs.existsSync(captured.config.cancelFile), true);
  assert.equal(app.listenerCount("will-quit"), 0);
  assert.ok(released.includes("release"));
});
