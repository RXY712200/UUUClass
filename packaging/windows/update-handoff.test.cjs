"use strict";
// Focused, simulated regression for the bounded installer handoff. All child
// processes here are injectable doubles; no installer is executed. See the
// dedicated workflow for the (not yet authorized) native run.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const {
  buildInstallerCommand,
  buildInstallerSpawn,
  relaunchArguments,
  runInstallerHandoff,
} = require("./update-handoff.cjs");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-handoff-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fakeChild(pid = 100) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new EventEmitter();
  child.kill = () => {};
  child.unref = () => {};
  return child;
}

function fakeSpawn({ installerExit = 0, installerError = "", appError = "", installerTimeout = false }) {
  const calls = [];
  const spawnImpl = (file, args, options) => {
    calls.push({ file, args, options });
    const child = fakeChild(calls.length === 1 ? 200 : 300);
    setImmediate(() => {
      if (file === "cmd.exe") {
        if (installerError) return child.emit("error", new Error(installerError));
        child.emit("spawn");
        if (!installerTimeout) setImmediate(() => child.emit("exit", installerExit, null));
      } else {
        if (appError) return child.emit("error", new Error(appError));
        child.emit("spawn");
      }
    });
    return child;
  };
  return { spawnImpl, calls };
}

function setup(t, { version = "0.1.1" } = {}) {
  const dir = tempDir(t);
  const appDir = path.join(dir, "Program Files", "UUUCLASS Teacher");
  fs.mkdirSync(path.join(appDir, "resources"), { recursive: true });
  fs.writeFileSync(path.join(appDir, "resources", "version.txt"), version);
  return {
    dir,
    config: {
      installerPath: path.join(dir, "feed", "updater.exe"),
      installDir: appDir,
      expectedVersion: "0.1.1",
      appExe: path.join(appDir, "UUUCLASS-Teacher.exe"),
      userDataDir: path.join(dir, "owner data", "课堂 数据"),
      logFile: path.join(dir, "install.log"),
      timeoutMs: 5000,
    },
  };
}

test("the NSIS command keeps the installer quoted and /D unquoted with spaces", () => {
  const command = buildInstallerCommand(
    "C:\\path with space\\updater.exe",
    "C:\\Program Files\\UUUCLASS Teacher",
  );
  assert.equal(
    command,
    '"C:\\path with space\\updater.exe" /S --updated /D=C:\\Program Files\\UUUCLASS Teacher',
  );
  const spec = buildInstallerSpawn("C:\\a b\\u.exe", "C:\\c d");
  assert.equal(spec.file, "cmd.exe");
  assert.deepEqual(spec.args.slice(0, 3), ["/d", "/s", "/c"]);
  assert.equal(spec.options.windowsVerbatimArguments, true);
  assert.throws(() => buildInstallerCommand('C:"bad\\u.exe', "C:\\x"), /unsupported/);
});

test("relaunch arguments keep the original data dir and normal role arguments", () => {
  assert.deepEqual(
    relaunchArguments("C:\\owner data\\课堂", [
      "--user-data-dir=C:\\other",
      "--role=teacher",
      "not-an-option",
    ]),
    ["--user-data-dir=C:\\owner data\\课堂", "--role=teacher"],
  );
});

test("successful installer exit and matching version relaunch the new app", async (t) => {
  const { config } = setup(t);
  const { spawnImpl, calls } = fakeSpawn({ installerExit: 0 });
  const result = await runInstallerHandoff({ ...config, spawnImpl });
  assert.equal(result.ok, true);
  assert.equal(result.installerExitCode, 0);
  assert.equal(result.installedVersion, "0.1.1");
  assert.equal(result.relaunched, true);
  assert.equal(calls.length, 2, "installer and relaunch spawns");
  assert.equal(calls[0].file, "cmd.exe");
  assert.ok(calls[0].args[3].endsWith("/D=" + config.installDir));
  assert.match(calls[0].args[3], /^"C:\\Users\\.*\\feed\\updater\.exe" \/S --updated \/D=/);
  assert.equal(calls[1].file, config.appExe);
  assert.deepEqual(calls[1].args, ["--user-data-dir=" + config.userDataDir]);
});

test("a nonzero installer exit never relaunches and reports the code", async (t) => {
  const { config } = setup(t);
  const { spawnImpl, calls } = fakeSpawn({ installerExit: 1603 });
  const result = await runInstallerHandoff({ ...config, spawnImpl });
  assert.equal(result.ok, false);
  assert.equal(result.installerExitCode, 1603);
  assert.equal(result.relaunched, false);
  assert.match(result.reason, /installer-exit-1603/);
  assert.equal(calls.length, 1, "no relaunch spawn");
  assert.match(fs.readFileSync(config.logFile, "utf8"), /installer-exit=1603/);
});

test("a launch error or timeout never relaunches and is bounded", async (t) => {
  const { config } = setup(t);
  const launch = fakeSpawn({ installerError: "EACCES" });
  const errorResult = await runInstallerHandoff({ ...config, spawnImpl: launch.spawnImpl });
  assert.equal(errorResult.ok, false);
  assert.match(errorResult.reason, /fail|error/i);
  assert.equal(launch.calls.filter((call) => call.file !== "cmd.exe").length, 0);

  const timeout = fakeSpawn({ installerTimeout: true });
  const timeoutResult = await runInstallerHandoff({
    ...config,
    spawnImpl: timeout.spawnImpl,
    timeoutMs: 30,
  });
  assert.equal(timeoutResult.ok, false);
  assert.match(timeoutResult.reason, /installer-timeout/);
});

test("a version mismatch keeps the old installation and does not relaunch", async (t) => {
  const { config } = setup(t, { version: "0.1.1" });
  fs.writeFileSync(
    path.join(path.dirname(config.appExe), "resources", "version.txt"),
    "0.1.0",
  );
  const { spawnImpl, calls } = fakeSpawn({ installerExit: 0 });
  const result = await runInstallerHandoff({ ...config, spawnImpl });
  assert.equal(result.ok, false);
  assert.match(result.reason, /installed-version-mismatch/);
  assert.equal(result.relaunched, false);
  assert.equal(calls.length, 1);
});

