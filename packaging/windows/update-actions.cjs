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

// The NSIS silent update does not relaunch by itself. A small detached helper
// waits for the installer process to exit, then starts the upgraded app.
function buildRelaunchCommand(appExe, installerPid) {
  return `Wait-Process -Id ${installerPid} -Timeout 300; Start-Sleep -Seconds 2; Start-Process '${appExe}'`;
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
    (({ filePath }) => {
      // The streamed file already matched the pinned signed manifest's size and
      // SHA-512. Spawn the NSIS installer directly (the earlier cmd wrapper did
      // not run reliably), then let a detached helper relaunch after it exits.
      const appExe = app.getPath("exe");
      const installDir = path.dirname(appExe);
      const child = spawn(filePath, ["/S", "--updated", `/D=${installDir}`], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
      if (Number.isInteger(child.pid)) {
        const relaunch = spawn(
          "powershell.exe",
          ["-NoProfile", "-WindowStyle", "Hidden", "-Command", buildRelaunchCommand(appExe, child.pid)],
          { detached: true, stdio: "ignore", windowsHide: true },
        );
        relaunch.unref();
      }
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
  buildRelaunchCommand,
  NOTICE_UNCONFIGURED,
  NOTICE_ERROR,
};
