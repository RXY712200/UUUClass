"use strict";
// Simulated focused regression for the PowerShell handoff protocol. No native
// installer runs here; the dedicated workflow covers the future native trial.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const {
  HANDOFF_SCRIPT,
  buildHandoffConfig,
  waitForReady,
  startInstallHandoff,
} = require("./update-handoff.cjs");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-handoff-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function stubApp(temp) {
  const appDir = path.join(temp, "Program Files", "UUUCLASS Teacher");
  fs.mkdirSync(appDir, { recursive: true });
  return {
    getVersion: () => "0.1.0",
    getPath: (name) =>
      name === "exe" ? path.join(appDir, "UUUCLASS-Teacher.exe") : temp,
    quit: () => {},
  };
}

test("the handoff config keeps native paths, filtered arguments and markers", () => {
  const config = buildHandoffConfig({
    tempDir: "C:\\Temp",
    installerPath: "C:\\Temp\\feed\\updater.exe",
    installDir: "C:\\Program Files\\UUUCLASS Teacher",
    expectedVersion: "0.1.1",
    appExe: "C:\\Program Files\\UUUCLASS Teacher\\UUUCLASS-Teacher.exe",
    userDataDir: "C:\\Users\\owner\\AppData\\Roaming\\课堂 数据",
    extraArgs: [
      "--user-data-dir=C:\\other",
      "--role=teacher",
      "not-an-option",
      "--relay=C:\\a b",
    ],
    parentPid: 4242,
  });
  assert.equal(config.expectedVersion, "0.1.1");
  assert.deepEqual(config.extraArgs, ["--role=teacher", "--relay=C:\\a b"]);
  assert.equal(config.userDataDir, "C:\\Users\\owner\\AppData\\Roaming\\课堂 数据");
  assert.equal(config.parentPid, 4242);
  for (const key of ["readyFile", "goFile", "cancelFile", "logFile"])
    assert.equal(typeof config[key], "string");
});

test("the helper script implements the bounded, shell-free protocol", () => {
  assert.match(HANDOFF_SCRIPT, /param\(\[string\]\$ConfigPath\)/);
  assert.match(HANDOFF_SCRIPT, /ProcessStartInfo/);
  assert.match(HANDOFF_SCRIPT, /WaitForExit\(300000\)/);
  assert.match(HANDOFF_SCRIPT, /installer-timeout stopped=/);
  assert.match(HANDOFF_SCRIPT, /installed-version/);
  assert.match(HANDOFF_SCRIPT, /parent-still-running/);
  assert.match(HANDOFF_SCRIPT, /Quote-WindowsArgument/);
  assert.match(HANDOFF_SCRIPT, /EnvironmentVariables\.Remove\("ELECTRON_RUN_AS_NODE"\)/);
  assert.match(HANDOFF_SCRIPT, /EnvironmentVariables\.Remove\("ELECTRON_NO_ATTACH_CONSOLE"\)/);
  assert.match(HANDOFF_SCRIPT, /'\/S --updated \/D=' \+ \$config\.installDir/);
  assert.equal(/cmd(\.exe)?\s+\/c/i.test(HANDOFF_SCRIPT), false, "no cmd shell");
});

test("the app waits for helper readiness before committing the handoff", async (t) => {
  const temp = tempDir(t);
  const app = stubApp(temp);
  let spawned = null;
  const spawnImpl = (file, args, options) => {
    const child = new EventEmitter();
    child.pid = 99;
    child.unref = () => {};
    spawned = { file, args, options };
    setImmediate(() => fs.writeFileSync(path.join(temp, "uuuclass-handoff.ready"), "ready"));
    return child;
  };
  const outcome = await startInstallHandoff({
    app,
    filePath: path.join(temp, "updater.exe"),
    manifest: { version: "0.1.1" },
    spawnImpl,
    timeoutMs: 3000,
  });
  assert.deepEqual(outcome.restart, true);
  assert.equal(spawned.file, "powershell.exe");
  assert.ok(spawned.args.includes("-File"));
  assert.ok(spawned.args.includes("-ConfigPath"));
  assert.equal(fs.existsSync(path.join(temp, "uuuclass-handoff.go")), true);
  const config = JSON.parse(
    fs.readFileSync(path.join(temp, "uuuclass-handoff.json"), "utf8"),
  );
  assert.equal(config.expectedVersion, "0.1.1");
  assert.match(config.installDir, /Program Files/);
  assert.equal(config.parentPid, process.pid);
  assert.ok(fs.readFileSync(path.join(temp, "uuuclass-handoff.ps1"), "utf8").length > 500);
});

test("a helper launch error or pre-handoff timeout cancels without installing", async (t) => {
  const temp = tempDir(t);
  const app = stubApp(temp);

  const failingSpawn = () => {
    const child = new EventEmitter();
    child.pid = 1;
    child.unref = () => {};
    setImmediate(() => child.emit("error", Object.assign(new Error("denied"), { code: "EACCES" })));
    return child;
  };
  await assert.rejects(
    startInstallHandoff({
      app,
      filePath: path.join(temp, "updater.exe"),
      manifest: { version: "0.1.1" },
      spawnImpl: failingSpawn,
      timeoutMs: 1000,
    }),
    /helper launch failed|helper exited/i,
  );
  assert.equal(fs.existsSync(path.join(temp, "uuuclass-handoff.cancel")), true);
  assert.equal(fs.existsSync(path.join(temp, "uuuclass-handoff.go")), false);

  const silentSpawn = () => {
    const child = new EventEmitter();
    child.pid = 2;
    child.unref = () => {};
    return child;
  };
  await assert.rejects(
    startInstallHandoff({
      app,
      filePath: path.join(temp, "updater.exe"),
      manifest: { version: "0.1.1" },
      spawnImpl: silentSpawn,
      timeoutMs: 100,
    }),
    /timeout/,
  );
  assert.equal(fs.existsSync(path.join(temp, "uuuclass-handoff.cancel")), true);
});

test("readiness waiting handles early exits and does not resolve after failure", async (t) => {
  const temp = tempDir(t);
  const config = { readyFile: path.join(temp, "ready") };
  const child = new EventEmitter();
  setImmediate(() => child.emit("exit", 5));
  await assert.rejects(waitForReady(child, config, { timeoutMs: 500 }), /exited before handoff/);
  const late = new EventEmitter();
  const lateResult = waitForReady(late, config, { timeoutMs: 40 });
  await assert.rejects(lateResult, /timeout/);
});
