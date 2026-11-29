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

// The packaged app hands the installer to a detached helper (Electron running
// as Node) so the helper can observe the real installer exit code and relaunch
// only after the installed version matches. The app waits for the helper's
// handoff line before quitting; failures keep the intact app running.
function waitForHandoff(child, { timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.stdout?.removeAllListeners?.("data"); } catch {}
      try { child.removeListener?.("error", onError); } catch {}
      try { child.removeListener?.("exit", onExit); } catch {}
      resolve(value);
    };
    const onData = (chunk) => {
      buffer += String(chunk);
      const line = buffer.split(/\r?\n/)[0];
      if (!line) return;
      if (line.startsWith("HANDOFF_OK"))
        finish({ ok: true, installerPid: Number(line.split(" ")[1]) || null });
      else if (line.startsWith("HANDOFF_ERROR"))
        finish({ ok: false, reason: line.slice("HANDOFF_ERROR".length).trim() || "helper-error" });
    };
    const onError = (error) =>
      finish({ ok: false, reason: "helper-error:" + (error.code || error.message) });
    const onExit = (code) => finish({ ok: false, reason: "helper-exit-" + code });
    const timer = setTimeout(() => finish({ ok: false, reason: "handoff-timeout" }), timeoutMs);
    child.stdout?.on?.("data", onData);
    child.once?.("error", onError);
    child.once?.("exit", onExit);
  });
}

async function installUpdate({ app, filePath, manifest, spawnImpl = spawn, execPath = process.execPath }) {
  const appExe = app.getPath("exe");
  const installDir = path.dirname(appExe);
  const userDataDir = app.getPath("userData");
  const logFile = path.join(app.getPath("temp"), "uuuclass-install.log");
  if (!manifest || typeof manifest.version !== "string" || !manifest.version)
    throw new Error("manifest version missing");
  const helper = path.join(__dirname, "update-install-handoff.cjs");
  const config = {
    installerPath: filePath,
    installDir,
    expectedVersion: manifest.version,
    appExe,
    userDataDir,
    extraArgs: process.argv.slice(1),
    logFile,
  };
  const child = spawnImpl(execPath, [helper, JSON.stringify(config)], {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  const handoff = await waitForHandoff(child);
  try { child.stdout?.destroy?.(); } catch {}
  try { child.unref(); } catch {}
  if (!handoff.ok) throw new Error("installer handoff failed: " + handoff.reason);
  return { restart: true, installerPid: handoff.installerPid };
}

function createUpdateActions({ app, dialog, role, dir, applyUpdate, spawnImpl = spawn, execPath = process.execPath }) {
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
    (async (args) => {
      const outcome = await installUpdate({ app, ...args, spawnImpl, execPath });
      log({
        action: "installer-handoff",
        installerPid: outcome.installerPid || 0,
        expectedVersion: args.manifest?.version,
      });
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
  installUpdate,
  waitForHandoff,
  NOTICE_UNCONFIGURED,
  NOTICE_ERROR,
};
