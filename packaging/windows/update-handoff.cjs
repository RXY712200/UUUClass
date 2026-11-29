"use strict";
// Bounded installer -> relaunch handoff used by the packaged updater.
// The app spawns this via ELECTRON_RUN_AS_NODE; it owns the installer child so
// it can observe the real exit code, then relaunches the upgraded app only
// after the installed version matches the signed manifest.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const HANDOFF_OK = "HANDOFF_OK";
const HANDOFF_ERROR = "HANDOFF_ERROR";

// NSIS requires /D to be the last parameter and unquoted, even with spaces. The
// only reliable form is a cmd /d /s /c command string with the installer quoted
// and the /D path verbatim. The values come from trusted app paths; quotes and
// newlines are rejected instead of being escaped.
function buildInstallerCommand(installerPath, installDir) {
  if (typeof installerPath !== "string" || !installerPath)
    throw new Error("installer path is required");
  if (typeof installDir !== "string" || !installDir)
    throw new Error("install directory is required");
  if (/["\r\n]/.test(installerPath))
    throw new Error("installer path contains unsupported characters");
  if (/[\r\n]/.test(installDir))
    throw new Error("install directory contains unsupported characters");
  return `"${installerPath}" /S --updated /D=${installDir}`;
}

function buildInstallerSpawn(installerPath, installDir) {
  return {
    file: "cmd.exe",
    args: ["/d", "/s", "/c", buildInstallerCommand(installerPath, installDir)],
    options: {
      windowsVerbatimArguments: true,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    },
  };
}

function relaunchArguments(userDataDir, extraArgs = []) {
  const args = [`--user-data-dir=${userDataDir}`];
  for (const value of extraArgs) {
    if (typeof value !== "string" || !value.startsWith("--")) continue;
    if (value.startsWith("--user-data-dir=")) continue;
    args.push(value);
  }
  return args;
}

function appendLog(logFile, line) {
  try {
    fs.appendFileSync(
      logFile,
      new Date().toISOString() + " " + line + "\n",
    );
  } catch {}
}

function readInstalledVersion(appExe) {
  try {
    return fs
      .readFileSync(
        path.join(path.dirname(appExe), "resources", "version.txt"),
        "utf8",
      )
      .trim();
  } catch {
    return "";
  }
}

function waitForSpawn(child) {
  // Node emits 'spawn' once the process was created, or 'error' if it was not.
  return new Promise((resolve, reject) => {
    if (!child || typeof child.once !== "function")
      return reject(new Error("child process handle is missing"));
    child.once("spawn", () => resolve(child));
    child.once("error", (error) =>
      reject(new Error("spawn failed: " + (error.code || error.message))),
    );
  });
}

// Run the bounded handoff. `spawnImpl` is injectable for focused tests.
async function runInstallerHandoff({
  installerPath,
  installDir,
  expectedVersion,
  appExe,
  userDataDir,
  extraArgs = [],
  logFile = "",
  timeoutMs = 300000,
  spawnImpl = spawn,
  onInstallerSpawned = () => {},
} = {}) {
  const result = {
    ok: false,
    installerExitCode: null,
    installedVersion: "",
    relaunched: false,
    reason: "",
  };
  const fail = (reason) => {
    result.reason = reason;
    appendLog(logFile, "failure=" + reason);
    return result;
  };
  if (!expectedVersion) return fail("expected version missing");
  if (!appExe || !userDataDir) return fail("app/user-data missing");
  let installer;
  try {
    const spec = buildInstallerSpawn(installerPath, installDir);
    installer = spawnImpl(spec.file, spec.args, spec.options);
  } catch (error) {
    return fail("installer-spawn:" + (error.code || error.message));
  }
  try {
    await waitForSpawn(installer);
  } catch (error) {
    return fail(error.message);
  }
  if (Number.isInteger(installer.pid)) {
    result.installerPid = installer.pid;
    try {
      onInstallerSpawned(installer.pid);
    } catch {}
  }
  appendLog(logFile, "installer-spawned=" + String(installer.pid || ""));
  const exit = await new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish({ timedOut: true }), timeoutMs);
    installer.once("error", (error) =>
      finish({ error: error.code || error.message }),
    );
    installer.once("exit", (code, signal) => finish({ code, signal }));
  });
  if (exit.timedOut) {
    try {
      installer.kill();
    } catch {}
    return fail("installer-timeout");
  }
  if (exit.error) return fail("installer-error:" + exit.error);
  result.installerExitCode = Number.isInteger(exit.code) ? exit.code : null;
  appendLog(logFile, "installer-exit=" + String(result.installerExitCode));
  if (result.installerExitCode !== 0)
    return fail("installer-exit-" + String(result.installerExitCode));
  result.installedVersion = readInstalledVersion(appExe);
  appendLog(logFile, "installed-version=" + result.installedVersion);
  if (result.installedVersion !== expectedVersion)
    return fail("installed-version-mismatch");
  let app;
  try {
    app = spawnImpl(appExe, relaunchArguments(userDataDir, extraArgs), {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
  } catch (error) {
    return fail("relaunch-spawn:" + (error.code || error.message));
  }
  try {
    await waitForSpawn(app);
  } catch (error) {
    return fail(error.message);
  }
  try {
    app.unref();
  } catch {}
  result.relaunched = true;
  result.ok = true;
  appendLog(logFile, "relaunched=" + String(app.pid || ""));
  return result;
}

module.exports = {
  HANDOFF_OK,
  HANDOFF_ERROR,
  buildInstallerCommand,
  buildInstallerSpawn,
  relaunchArguments,
  readInstalledVersion,
  waitForSpawn,
  runInstallerHandoff,
};
