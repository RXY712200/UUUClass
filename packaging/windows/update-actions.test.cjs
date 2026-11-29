"use strict";
// Reproduction of the installed-app startup gate path over the disposable
// loopback feed, plus failure classification. Uses the production
// update-actions/update-gate modules with a stub Electron app object.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { EventEmitter } = require("node:events");
const {
  createUpdateActions,
  installUpdate,
  waitForHandoff,
} = require("./update-actions.cjs");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-update-actions-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function serve(directory) {
  return new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      const name = path.basename((request.url || "/").split("?")[0]);
      const file = path.join(directory, name);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404);
        response.end("not found");
        return;
      }
      response.writeHead(200, { "content-length": fs.statSync(file).size });
      fs.createReadStream(file).pipe(response);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function stubApp(version, tempDirPath) {
  return {
    getVersion: () => version,
    getPath: () => tempDirPath,
    quit: () => {},
  };
}

test("the installed-app gate reaches and verifies a loopback feed", async (t) => {
  const dir = tempDir(t);
  const artifact = crypto.randomBytes(4096);
  const artifactPath = path.join(dir, "artifact.bin");
  fs.writeFileSync(artifactPath, artifact);
  const publicKeyPath = path.join(dir, "public.pem");
  const { server, port } = await serve(dir);
  t.after(() => server.close());
  const made = spawnSync(
    process.execPath,
    [
      path.join(__dirname, "make-test-manifest.cjs"),
      "--artifact", artifactPath,
      "--version", "0.1.1",
      "--role", "teacher",
      "--url", `http://127.0.0.1:${port}/artifact.bin`,
      "--out", path.join(dir, "latest.json"),
      "--public-key-out", publicKeyPath,
    ],
    { encoding: "utf8" },
  );
  assert.equal(made.status, 0, made.stderr);
  const env = {
    UUUCLASS_UPDATE_FEED: `http://127.0.0.1:${port}/latest.json`,
    UUUCLASS_UPDATE_HOSTS: "127.0.0.1",
    UUUCLASS_UPDATE_PUBLIC_KEY: fs.readFileSync(publicKeyPath, "utf8"),
    UUUCLASS_TEST_UPDATE_HTTP: "1",
  };
  const saved = {};
  for (const [key, value] of Object.entries(env)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  let installed = null;
  const actions = createUpdateActions({
    app: stubApp("0.1.0", dir),
    dialog: { showMessageBox: async () => ({ response: 0 }) },
    role: "teacher",
    dir,
    applyUpdate: async ({ filePath }) => {
      installed = fs.readFileSync(filePath);
      return { restart: true };
    },
  });
  const result = await actions.check();
  assert.equal(result.action, "restart");
  assert.equal(result.updated, true);
  assert.equal(result.version, "0.1.1");
  assert.equal(installed.toString("hex"), artifact.toString("hex"));
  assert.equal(result.detail, undefined);
});

test("a failed metadata request is classified honestly in the gate result", async (t) => {
  const dir = tempDir(t);
  const saved = process.env.UUUCLASS_UPDATE_FEED;
  const savedHosts = process.env.UUUCLASS_UPDATE_HOSTS;
  const savedKey = process.env.UUUCLASS_UPDATE_PUBLIC_KEY;
  const savedHttp = process.env.UUUCLASS_TEST_UPDATE_HTTP;
  // Closed port on loopback: the request is refused immediately.
  process.env.UUUCLASS_UPDATE_FEED = "http://127.0.0.1:9/latest.json";
  process.env.UUUCLASS_UPDATE_HOSTS = "127.0.0.1";
  process.env.UUUCLASS_UPDATE_PUBLIC_KEY = "test-key";
  process.env.UUUCLASS_TEST_UPDATE_HTTP = "1";
  t.after(() => {
    for (const [key, value] of [
      ["UUUCLASS_UPDATE_FEED", saved],
      ["UUUCLASS_UPDATE_HOSTS", savedHosts],
      ["UUUCLASS_UPDATE_PUBLIC_KEY", savedKey],
      ["UUUCLASS_TEST_UPDATE_HTTP", savedHttp],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const actions = createUpdateActions({
    app: stubApp("0.1.0", dir),
    dialog: { showMessageBox: async () => ({ response: 0 }) },
    role: "teacher",
    dir,
  });
  const result = await actions.check();
  assert.equal(result.action, "enter");
  assert.equal(result.reason, "metadata unavailable");
  assert.ok(result.detail, "the failure carries a sanitized detail");
  assert.ok(["ECONNREFUSED", "unknown"].includes(result.detail.code));
});

function fakeHandoffChild(lines = [], { error = "", exit = null } = {}) {
  const child = new EventEmitter();
  child.pid = 77;
  child.stdout = new EventEmitter();
  child.stdout.destroy = () => {};
  child.unref = () => {};
  child.kill = () => {};
  setImmediate(() => {
    if (error) return child.emit("error", new Error(error));
    for (const line of lines) child.stdout.emit("data", line + "\n");
    if (exit !== null) child.emit("exit", exit, null);
  });
  return child;
}

test("the app waits for the helper handoff and keeps the original data dir", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-actions-"));
  const calls = [];
  const child = fakeHandoffChild(["HANDOFF_OK 555"]);
  const spawnImpl = (file, args, options) => {
    calls.push({ file, args, options });
    return child;
  };
  const app = {
    getVersion: () => "0.1.0",
    getPath: (name) => (name === "exe" ? path.join(dir, "app dir", "UUUCLASS-Teacher.exe") : dir),
    quit: () => {},
  };
  const outcome = await installUpdate({
    app,
    filePath: path.join(dir, "feed", "updater.exe"),
    manifest: { version: "0.1.1" },
    spawnImpl,
    execPath: "electron.exe",
  });
  assert.deepEqual(outcome, { restart: true, installerPid: 555 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, "electron.exe");
  assert.match(calls[0].args[0], /update-install-handoff\.cjs$/);
  const config = JSON.parse(calls[0].args[1]);
  assert.equal(config.expectedVersion, "0.1.1");
  assert.equal(config.userDataDir, dir);
  assert.equal(calls[0].options.env.ELECTRON_RUN_AS_NODE, "1");
});

test("helper launch errors, early exits and timeouts fail the handoff without restarting", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-actions-"));
  const app = {
    getVersion: () => "0.1.0",
    getPath: () => dir,
    quit: () => {},
  };
  const cases = [
    { make: () => fakeHandoffChild([], { error: "EACCES" }), reason: /helper-error/ },
    { make: () => fakeHandoffChild([], { exit: 1 }), reason: /helper-exit-1/ },
    { make: () => fakeHandoffChild(["HANDOFF_ERROR installer-timeout"]), reason: /installer-timeout/ },
  ];
  for (const item of cases) {
    await assert.rejects(
      installUpdate({
        app,
        filePath: path.join(dir, "u.exe"),
        manifest: { version: "0.1.1" },
        spawnImpl: () => item.make(),
        execPath: "electron.exe",
      }),
      item.reason,
    );
  }
  const timeout = await waitForHandoff(fakeHandoffChild([], {}), { timeoutMs: 30 });
  assert.equal(timeout.ok, false);
  assert.match(timeout.reason, /handoff-timeout/);
  const ok = await waitForHandoff(fakeHandoffChild(["HANDOFF_OK 9"]));
  assert.deepEqual(ok, { ok: true, installerPid: 9 });
});

test("no helper file is accidentally discovered as a test", () => {
  const files = fs.readdirSync(__dirname);
  assert.equal(files.includes("test-update-server.cjs"), false);
  assert.equal(files.includes("update-feed-server.cjs"), true);
});
