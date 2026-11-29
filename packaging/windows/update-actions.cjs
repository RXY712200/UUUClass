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

const { startInstallHandoff } = require("./update-handoff.cjs");

function createUpdateActions({
  app,
  dialog,
  role,
  dir,
  applyUpdate,
  spawnImpl = require("node:child_process").spawn,
  fsImpl = fs,
}) {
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
      const outcome = await startInstallHandoff({
        app,
        filePath: args.filePath,
        manifest: args.manifest,
        spawnImpl,
        fsImpl,
      });
      log({
        action: "installer-handoff",
        expectedVersion: args.manifest?.version,
        files: Object.keys(outcome.handoffFiles || {}).length,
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
  NOTICE_UNCONFIGURED,
  NOTICE_ERROR,
};
