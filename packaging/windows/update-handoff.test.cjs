"use strict";
// Simulated focused regression for the per-attempt PowerShell handoff protocol.
// No native installer runs here; the dedicated workflow covers the future trial.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const {
  HANDOFF_SCRIPT,
  buildHandoffConfig,
  pruneHandoffAttempts,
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

function configFromArgs(args) {
  const index = args.indexOf("-ConfigPath");
  return JSON.parse(fs.readFileSync(args[index + 1], "utf8"));
}

function readySpawn(delayMs = 0) {
  return (file, args) => {
    const child = new EventEmitter();
    child.pid = 50 + Math.floor(Math.random() * 1000);
    child.unref = () => {};
    const config = configFromArgs(args);
    setTimeout(() => {
      fs.writeFileSync(config.readyFile, "ready");
    }, delayMs);
    return child;
  };
}

test("the handoff config keeps native paths, filtered arguments and attempt markers", () => {
  const attemptDir = "C:\\Temp\\uuuclass-handoff-abc";
  const config = buildHandoffConfig({
    attemptDir,
    attemptId: "attempt-1",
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
    logFile: "C:\\Temp\\uuuclass-install.log",
  });
  assert.equal(config.attemptId, "attempt-1");
  assert.equal(config.attemptDir, attemptDir);
  assert.deepEqual(config.extraArgs, ["--role=teacher", "--relay=C:\\a b"]);
  assert.equal(config.userDataDir, "C:\\Users\\owner\\AppData\\Roaming\\课堂 数据");
  assert.equal(config.stateFile, path.join(config.userDataDir, "update-state.json"));
  for (const key of ["readyFile", "goFile", "cancelFile"])
    assert.ok(config[key].startsWith(attemptDir + "\\handoff"), key);
});

test("a post-handoff failure records the package and relaunches the installed app", () => {
  assert.match(HANDOFF_SCRIPT, /function Write-FailureState/);
  assert.match(HANDOFF_SCRIPT, /failedVersion = \[string\]\$config\.expectedVersion/);
  assert.match(HANDOFF_SCRIPT, /ConvertTo-Json -Compress/);
  assert.match(HANDOFF_SCRIPT, /function Start-AppRelaunch/);
  assert.match(HANDOFF_SCRIPT, /function Stop-WithFailure/);
  for (const call of [
    'Stop-WithFailure "installer-exit"',
    'Stop-WithFailure "version-mismatch"',
    'Stop-WithFailure "handoff-error"',
  ])
    assert.ok(HANDOFF_SCRIPT.includes(call), call);
  assert.equal(
    (HANDOFF_SCRIPT.match(/Start-AppRelaunch/g) || []).length >= 3,
    true,
    "success and known completed failure paths relaunch the app",
  );
  assert.match(HANDOFF_SCRIPT, /Write-FailureState "installer-timeout"/);
  assert.match(HANDOFF_SCRIPT, /\$cleanupSafe = \$false/);
});

test("the helper script implements the bounded, shell-free, attempt-labeled protocol", () => {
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
  assert.match(HANDOFF_SCRIPT, /\[attempt " \+ \$config\.attemptId/);
  assert.equal(/cmd(\.exe)?\s+\/c/i.test(HANDOFF_SCRIPT), false, "no cmd shell");
});

test("an attempt commits its own private directory only", async (t) => {
  const temp = tempDir(t);
  const app = stubApp(temp);
  const outcome = await startInstallHandoff({
    app,
    filePath: path.join(temp, "updater.exe"),
    manifest: { version: "0.1.1" },
    spawnImpl: readySpawn(0),
    timeoutMs: 3000,
  });
  assert.equal(outcome.restart, true);
  assert.equal(outcome.commit(), true);
  assert.equal(outcome.cancel(), false);
  const config = outcome.handoffFiles;
  assert.equal(fs.existsSync(config.goFile), true);
  assert.equal(fs.existsSync(config.cancelFile), false);
  assert.equal(path.dirname(config.readyFile), config.attemptDir);
  assert.equal(path.dirname(config.goFile), config.attemptDir);
  assert.equal(fs.existsSync(path.join(config.attemptDir, "handoff.ps1")), true);
});

test("simultaneous attempts keep separate markers and cannot consume each other", async (t) => {
  const temp = tempDir(t);
  const app = stubApp(temp);
  const slow = startInstallHandoff({
    app,
    filePath: path.join(temp, "updater.exe"),
    manifest: { version: "0.1.1" },
    spawnImpl: readySpawn(60),
    timeoutMs: 3000,
  });
  const fast = startInstallHandoff({
    app,
    filePath: path.join(temp, "updater.exe"),
    manifest: { version: "0.1.1" },
    spawnImpl: readySpawn(0),
    timeoutMs: 3000,
  });
  const [first, second] = await Promise.all([slow, fast]);
  first.commit();
  second.commit();
  assert.notEqual(first.handoffFiles.attemptDir, second.handoffFiles.attemptDir);
  assert.notEqual(first.handoffFiles.attemptId, second.handoffFiles.attemptId);
  assert.equal(fs.existsSync(first.handoffFiles.goFile), true);
  assert.equal(fs.existsSync(second.handoffFiles.goFile), true);
  assert.equal(first.handoffFiles.goFile.includes(second.handoffFiles.attemptId), false);
});

test("a cancelled attempt cannot be recommitted and a retry is independent", async (t) => {
  const temp = tempDir(t);
  const app = stubApp(temp);
  // Attempt A times out without ready and is cancelled.
  await assert.rejects(
    startInstallHandoff({
      app,
      filePath: path.join(temp, "updater.exe"),
      manifest: { version: "0.1.1" },
      spawnImpl: () => {
        const child = new EventEmitter();
        child.pid = 7;
        child.unref = () => {};
        return child;
      },
      timeoutMs: 80,
    }),
    /timeout/,
  );
  const attempts = fs
    .readdirSync(temp)
    .filter((name) => name.startsWith("uuuclass-handoff-"));
  assert.equal(attempts.length, 1);
  const failedDir = path.join(temp, attempts[0]);
  assert.equal(fs.existsSync(path.join(failedDir, "handoff.cancel")), true);
  assert.equal(fs.existsSync(path.join(failedDir, "handoff.go")), false);
  const failedConfig = JSON.parse(fs.readFileSync(path.join(failedDir, "config.json"), "utf8"));
  // A late ready from the cancelled attempt must not create a commit.
  fs.writeFileSync(failedConfig.readyFile, "ready");
  assert.equal(fs.existsSync(failedConfig.goFile), false);
  // A retry uses a new private directory and commits there.
  const retry = await startInstallHandoff({
    app,
    filePath: path.join(temp, "updater.exe"),
    manifest: { version: "0.1.1" },
    spawnImpl: readySpawn(0),
    timeoutMs: 3000,
  });
  assert.notEqual(retry.handoffFiles.attemptDir, failedDir);
  retry.commit();
  assert.equal(fs.existsSync(retry.handoffFiles.goFile), true);
  // The old attempt's files are untouched by the retry.
  assert.equal(fs.existsSync(path.join(failedDir, "config.json")), true);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(failedDir, "config.json"), "utf8")).attemptId,
    failedConfig.attemptId,
  );
});

test("pruning removes old own attempts including completed ones and keeps the live one", (t) => {
  const temp = tempDir(t);
  const oldAbandoned = path.join(temp, "uuuclass-handoff-old");
  const oldCommitted = path.join(temp, "uuuclass-handoff-committed");
  const fresh = path.join(temp, "uuuclass-handoff-fresh");
  for (const dir of [oldAbandoned, oldCommitted, fresh]) fs.mkdirSync(dir);
  fs.writeFileSync(path.join(oldCommitted, "handoff.go"), "go");
  fs.writeFileSync(path.join(oldAbandoned, "handoff.cancel"), "cancel");
  const oldTime = new Date(Date.now() - 25 * 60 * 60 * 1000);
  fs.utimesSync(oldAbandoned, oldTime, oldTime);
  fs.utimesSync(oldCommitted, oldTime, oldTime);
  const removed = pruneHandoffAttempts(temp, { keep: fresh });
  assert.deepEqual(removed.sort(), [path.basename(oldAbandoned), path.basename(oldCommitted)].sort());
  assert.equal(fs.existsSync(oldCommitted), false, "an old completed attempt is removed");
  assert.equal(fs.existsSync(fresh), true, "the live attempt is kept");
});

test("the helper script is valid Windows PowerShell", (t) => {
  const { spawnSync } = require("node:child_process");
  const probe = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "exit 0"], {
    stdio: "ignore",
  });
  if (probe.error || probe.status !== 0) return t.skip("Windows PowerShell is not available");
  const file = path.join(os.tmpdir(), `uuu-handoff-parse-${process.pid}.ps1`);
  fs.writeFileSync(file, HANDOFF_SCRIPT, "utf8");
  try {
    const check = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `$e=$null;$t=$null;[System.Management.Automation.Language.Parser]::ParseFile('${file.replace(/'/g, "''")}',[ref]$t,[ref]$e)|Out-Null;if($e.Count -gt 0){$e|ForEach-Object{Write-Output $_.Message};exit 1}`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(check.status, 0, check.stdout + check.stderr);
  } finally {
    fs.rmSync(file, { force: true });
  }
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
