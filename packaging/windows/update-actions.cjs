"use strict";
// Shared startup/manual update actions for the packaged UUUCLASS roles.
// Configuration is immutable and embedded at build time. Runtime environment
// overrides are accepted only in an explicitly gated loopback test mode; a
// production trust key is never overridden by the environment.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { runStartupGate, NOTICE_CURRENT } = require("./update-gate.cjs");
const { startInstallHandoff } = require("./update-handoff.cjs");
const { reconcileState } = require("./update-state.cjs");
const { ATOMGIT_API_BASE, ATOMGIT_HOSTS } = require("./atomgit-resolver.cjs");
const { POINTER_URL } = require("./version-pointer.cjs");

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

function splitHosts(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string" && item);
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function templateList(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string" && item);
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string" && item) : [];
  } catch {
    return [];
  }
}

function loopbackUrl(url) {
  return /^http:\/\/(127\.0\.0\.1|localhost)([:/]|$)/.test(url || "");
}

function loadUpdateConfig(dir) {
  const raw = readConfig(dir);
  const embedded = {
    versionPointerUrl:
      typeof raw.versionPointerUrl === "string" && raw.versionPointerUrl
        ? raw.versionPointerUrl
        : typeof raw.feedUrl === "string" && raw.feedUrl
          ? ""
          : POINTER_URL,
    atomgitApiBase: typeof raw.atomgitApiBase === "string" ? raw.atomgitApiBase : "",
    feedUrl: typeof raw.feedUrl === "string" ? raw.feedUrl : "",
    publicKeyPem: typeof raw.publicKeyPem === "string" ? raw.publicKeyPem : "",
    allowedHosts: splitHosts(raw.allowedHosts).length
      ? splitHosts(raw.allowedHosts)
      : ATOMGIT_HOSTS.concat("quiveld.com"),
  };
  const envPointer = process.env.UUUCLASS_UPDATE_VERSION_POINTER || "";
  const envFeed = process.env.UUUCLASS_UPDATE_FEED || "";
  // A production build embeds a non-loopback pointer/feed and cannot be
  // overridden. Only an unconfigured local test build with a loopback target may
  // take runtime feed/key/hosts overrides.
  const testMode =
    process.env.UUUCLASS_TEST_UPDATE_HTTP === "1" &&
    loopbackUrl(envPointer || envFeed) &&
    !embedded.publicKeyPem &&
    !embedded.feedUrl;
  const config = testMode
    ? {
        versionPointerUrl: envPointer,
        atomgitApiBase: process.env.UUUCLASS_TEST_ATOMGIT_BASE || "",
        feedUrl: envFeed,
        publicKeyPem: process.env.UUUCLASS_UPDATE_PUBLIC_KEY || "",
        allowedHosts: splitHosts(process.env.UUUCLASS_UPDATE_HOSTS),
      }
    : embedded;
  return { config, testMode: testMode && (loopbackUrl(config.versionPointerUrl) || loopbackUrl(config.feedUrl)) };
}

function createUpdateActions({
  app,
  dialog,
  role,
  dir,
  applyUpdate,
  beforeInstall,
  onProgress,
  onStatus,
  spawnImpl = require("node:child_process").spawn,
  fsImpl = fs,
}) {
  const { config, testMode } = loadUpdateConfig(dir);
  const hasPointer = Boolean(config.versionPointerUrl);
  const targetUrl = hasPointer ? config.versionPointerUrl : config.feedUrl;
  const configured = Boolean(config.publicKeyPem && targetUrl);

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
      return {
        restart: true,
        commitShutdown: outcome.commit,
        cancelShutdown: outcome.cancel,
      };
    });

  function log(entry) {
    try {
      const logFile = path.join(app.getPath("temp"), "uuuclass-update.log");
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 524288) {
        fs.rmSync(logFile + ".3", { force: true });
        for (const index of [2, 1]) {
          if (fs.existsSync(logFile + "." + index)) fs.renameSync(logFile + "." + index, logFile + "." + (index + 1));
        }
        fs.renameSync(logFile, logFile + ".1");
      }
      fs.appendFileSync(
        logFile,
        JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n",
      );
    } catch {}
  }

  async function check({ manual = false } = {}) {
    // A recorded install failure is only consulted by the automatic startup
    // attempt: a manual check from an idle classroom is the explicit retry path.
    let failed = null;
    try {
      failed = reconcileState(app, { fsImpl });
    } catch {
      failed = null;
    }
    const skipVersion = !manual && failed && failed.failedVersion ? failed.failedVersion : "";
    if (!configured) {
      log({ action: "enter", reason: "unconfigured" });
      return { action: "enter", notice: NOTICE_UNCONFIGURED, configured: false };
    }
    let result;
    log({
      action: "gate-start",
      version: app.getVersion(),
      role,
      arch: process.arch,
      mode: hasPointer ? "pointer" : "manifest",
      targetHost: (() => {
        try {
          return new URL(targetUrl).hostname;
        } catch {
          return "invalid";
        }
      })(),
      configured: true,
    });
    try {
      result = await runStartupGate({
        currentVersion: app.getVersion(),
        role,
        arch: process.arch === "arm64" ? "arm64" : "x64",
        metadataUrl: hasPointer ? "" : config.feedUrl,
        versionPointerUrl: hasPointer ? config.versionPointerUrl : "",
        atomgitApiBase: config.atomgitApiBase || undefined,
        allowedHosts: config.allowedHosts,
        trustedPublicKeyPem: config.publicKeyPem,
        manual,
        allowInsecureHttp: testMode,
        tempDir: app.getPath("temp"),
        applyUpdate: install,
        beforeInstall,
        skipVersion,
        onStatus,
        onProgress: (progress) => {
          if (progress.received === progress.total || progress.received % (10 * 1024 * 1024) < 65536)
            log({ action: "download-progress", received: progress.received, total: progress.total });
          if (typeof onProgress === "function") {
            try {
              onProgress(progress);
            } catch {}
          }
        },
      });
    } catch (error) {
      log({ action: "enter", reason: "exception", error: String((error && error.stack) || error) });
      result = { action: "enter", notice: NOTICE_ERROR };
    }
    log({
      action: result.action,
      reason: result.reason || "",
      previousFailure: skipVersion || "",
      detail: result.detail ? result.detail.code + (result.detail.status ? "/http-" + result.detail.status : "") : "",
      current: result.current === true,
      updated: result.updated === true,
      version: result.version || "",
      notice: result.notice || "",
    });
    if (result.action === "restart") return result;
    if (manual && !result.notice)
      result.notice = result.current ? NOTICE_CURRENT : "没有可用更新。";
    return result;
  }

  return { check, configured, mode: hasPointer ? "pointer" : "feed", targetUrl, allowedHosts: config.allowedHosts };
}

module.exports = {
  createUpdateActions,
  NOTICE_UNCONFIGURED,
  NOTICE_ERROR,
};
