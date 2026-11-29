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
const { createUpdateActions, buildInstallRelaunchCommand } = require("./update-actions.cjs");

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

test("the relaunch helper waits for the installer, checks the version and keeps the data dir", () => {
  const { script, encoded } = buildInstallRelaunchCommand({
    appExe: "C:\\Program Files\\UUUCLASS Teacher\\UUUCLASS-Teacher.exe",
    installerPid: 4242,
    expectedVersion: "0.1.1",
    userDataDir: "C:\\Users\\owner\\AppData\\Roaming\\uuuclass-teacher",
    logFile: "C:\\Temp\\uuuclass-install.log",
  });
  assert.match(script, /WaitForExit\(300000\)/);
  assert.match(script, /installed-version-mismatch/);
  assert.match(script, /0\.1\.1/);
  assert.match(script, /--user-data-dir=C:\\Users\\owner\\AppData\\Roaming\\uuuclass-teacher/);
  assert.match(script, /Start-Process -FilePath 'C:\\Program Files\\UUUCLASS Teacher\\UUUCLASS-Teacher\.exe'/);
  assert.equal(Buffer.from(encoded, "base64").toString("utf16le"), script);
});

test("no helper file is accidentally discovered as a test", () => {
  const files = fs.readdirSync(__dirname);
  assert.equal(files.includes("test-update-server.cjs"), false);
  assert.equal(files.includes("update-feed-server.cjs"), true);
});
