"use strict";
// Shared startup/manual update actions for the packaged UUUCLASS roles.
// Configuration precedence: environment variables, then the embedded
// update-config.json written at build time. No production host/key is baked in.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { runStartupGate, NOTICE_CURRENT } = require("./update-gate.cjs");

const NOTICE_UNCONFIGURED = "未配置更新服务，已进入当前版本。";
const NOTICE_ERROR = "更新检查异常，已进入当前版本。";

function readConfig(dir) {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(dir, "update-config.json"), "utf8"));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

// The NSIS silent update does not relaunch by itself. A bounded, detached
// helper waits for the installer process, verifies the installed version and
// only then starts the upgraded app with the same user-data directory. Paths
// and arguments go through -EncodedCommand, so spaces are safe and nothing is
// interpolated into a shell command string.
function buildInstallRelaunchCommand({ appExe, installerPid, expectedVersion, userDataDir, logFile }) {
  const quote = (value) => String(value).replace(/'/g, "''");
  const versionFile = path.join(path.dirname(appExe), "resources", "version.txt");
  const script = [
    '$ErrorActionPreference = "Stop"',
    `$log = '${quote(logFile)}'`,
    'function Write-InstallLog($text) { Add-Content -Path $log -Value ((Get-Date).ToString("o") + " " + $text) -ErrorAction SilentlyContinue }',
    "try {",
    `  $proc = Get-Process -Id ${installerPid} -ErrorAction SilentlyContinue`,
    '  if ($proc) { if (-not $proc.WaitForExit(300000)) { Write-InstallLog "timeout-waiting-for-installer"; exit 3 } }',
    `  $versionFile = '${quote(versionFile)}'`,
    '  $installed = if (Test-Path $versionFile) { (Get-Content $versionFile -Raw).Trim() } else { "" }',
    '  Write-InstallLog ("installed-version=" + $installed)',
    `  if ($installed -ne '${quote(expectedVersion)}') { Write-InstallLog "installed-version-mismatch"; exit 2 }`,
    `  Start-Process -FilePath '${quote(appExe)}' -ArgumentList @('--user-data-dir=${quote(userDataDir)}')`,
    '  Write-InstallLog "relaunched"',
    '} catch { Write-InstallLog ("error: " + $_.Exception.Message); exit 1 }',
    "",
  ].join("\n");
  return {
    script,
    encoded: Buffer.from(script, "utf16le").toString("base64"),
  };
}

function createUpdateActions({ app, dialog, role, dir, applyUpdate }) {
  const config = readConfig(dir);
  const pick = (envName, configName) =>
    process.env[envName] || (typeof config[configName] === "string" ? config[configName] : "");
  const feedUrl = pick("UUUCLASS_UPDATE_FEED", "feedUrl");
  const publicKeyPem = pick("UUUCLASS_UPDATE_PUBLIC_KEY", "publicKeyPem");
  const allowedHosts = pick("UUUCLASS_UPDATE_HOSTS", "allowedHosts")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const install =
    applyUpdate ||
    (({ filePath, manifest }) => {
      // The streamed file already matched the pinned signed manifest's size and
      // SHA-512. Spawn the NSIS installer directly (the earlier cmd wrapper did
      // not run reliably), then let a bounded helper verify the installed
      // version and relaunch with the original user-data directory.
      const appExe = app.getPath("exe");
      const installDir = path.dirname(appExe);
      const userDataDir = app.getPath("userData");
      const logFile = path.join(app.getPath("temp"), "uuuclass-install.log");
      const child = spawn(filePath, ["/S", "--updated", `/D=${installDir}`], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
      if (!Number.isInteger(child.pid))
        throw new Error("installer did not start");
      const { encoded } = buildInstallRelaunchCommand({
        appExe,
        installerPid: child.pid,
        expectedVersion: manifest?.version,
        userDataDir,
        logFile,
      });
      const helper = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
        { detached: true, stdio: "ignore", windowsHide: true },
      );
      helper.unref();
      log({ action: "installer-spawned", installerPid: child.pid, expectedVersion: manifest?.version });
      return { restart: true };
    });

  function log(entry) {
    try {
      fs.appendFileSync(
        path.join(app.getPath("temp"), "uuuclass-update.log"),
        JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n",
      );
    } catch {}
  }

  async function check({ manual = false } = {}) {
    if (!feedUrl || !publicKeyPem) {
      log({ action: "enter", reason: "unconfigured" });
      return { action: "enter", notice: NOTICE_UNCONFIGURED, configured: false };
    }
    let result;
    log({
      action: "gate-start",
      version: app.getVersion(),
      role,
      arch: process.arch,
      feedHost: (() => { try { return new URL(feedUrl).hostname; } catch { return "invalid"; } })(),
      configured: true,
    });
    try {
      result = await runStartupGate({
        currentVersion: app.getVersion(),
        role,
        arch: process.arch === "arm64" ? "arm64" : "x64",
        metadataUrl: feedUrl,
        allowedHosts,
        trustedPublicKeyPem: publicKeyPem,
        manual,
        allowInsecureHttp:
          process.env.UUUCLASS_TEST_UPDATE_HTTP === "1" &&
          /^http:\/\/(127\.0\.0\.1|localhost)([:/]|$)/.test(feedUrl),
        tempDir: app.getPath("temp"),
        applyUpdate: install,
      });
    } catch (error) {
      log({ action: "enter", reason: "exception", error: String((error && error.stack) || error) });
      result = { action: "enter", notice: NOTICE_ERROR };
    }
    log({
      action: result.action,
      reason: result.reason || "",
      detail: result.detail ? result.detail.code + (result.detail.status ? "/http-" + result.detail.status : "") : "",
      current: result.current === true,
      updated: result.updated === true,
      version: result.version || "",
      notice: result.notice || "",
    });
    if (result.action === "restart") {
      app.quit();
      return result;
    }
    if (manual && !result.notice)
      result.notice = result.current ? NOTICE_CURRENT : "没有可用更新。";
    return result;
  }

  return { check, configured: Boolean(feedUrl && publicKeyPem), feedUrl, allowedHosts };
}

module.exports = {
  createUpdateActions,
  buildInstallRelaunchCommand,
  NOTICE_UNCONFIGURED,
  NOTICE_ERROR,
};
