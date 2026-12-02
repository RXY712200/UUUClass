"use strict";
// Native update support: the verified download chain from packaging/windows is
// reused unchanged, and only the installer handoff is native. The channel is
// configured by the operator in `<data>/update.json`; no endpoint is baked in and
// nothing is fetched unless a signed manifest and public key are configured.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { runStartupGate } = require("./app/packaging/windows/update-gate.cjs");

const NOTICE_UNCONFIGURED = "当前版本未配置更新通道；课堂功能不受影响。";
const NOTICE_ERROR = "无法完成版本检查，已进入课堂；可稍后手动重试。";

// Release builds ship the public channel metadata beside the core so ordinary
// users never enter URLs or keys; a user file only overrides it deliberately.
function loadDefaults() {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(__dirname, "update-defaults.json"), "utf8"));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function loadConfig(dataDir) {
  const defaults = loadDefaults();
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(path.join(dataDir, "update.json"), "utf8")) || {};
  } catch {
    stored = {};
  }
  const merged = { ...defaults, ...stored };
  const env = process.env;
  const rawHosts = env.UUUCLASS_UPDATE_HOSTS
    || (Array.isArray(merged.allowedHosts) ? merged.allowedHosts.join(",") : merged.allowedHosts || "");
  const allowedHosts = String(rawHosts)
    .split(",")
    .map((item) => String(item).trim())
    .filter(Boolean);
  return {
    feedUrl: env.UUUCLASS_UPDATE_FEED || merged.feedUrl || "",
    versionPointerUrl: env.UUUCLASS_UPDATE_POINTER || merged.versionPointerUrl || "",
    publicKeyPem: env.UUUCLASS_UPDATE_PUBKEY_FILE
      ? safeRead(env.UUUCLASS_UPDATE_PUBKEY_FILE)
      : merged.publicKeyPem || "",
    allowedHosts,
    atomgitApiBase: env.UUUCLASS_UPDATE_ATOMGIT || merged.atomgitApiBase || "",
    testMode: env.UUUCLASS_UPDATE_TEST === "1" || merged.testMode === true,
  };
}

// Installer type from the file signature: MSI compound file vs PE executable (§267 bundles).
function sniffInstaller(file) {
  try {
    const handle = fs.openSync(file, "r");
    try {
      const header = Buffer.alloc(2);
      fs.readSync(handle, header, 0, 2, 0);
      return header[0] === 0xd0 && header[1] === 0xcf ? "msi" : "bundle";
    } finally {
      fs.closeSync(handle);
    }
  } catch {
    return "bundle";
  }
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function createUpdateOps({ dataDir, version, role, canInstall, send }) {
  let pending = null;
  let checking = null;

  function announce(event, data) {
    try {
      send({ event, data });
    } catch {
      /* progress reporting must not break the check */
    }
  }

  function check(options = {}) {
    if (checking) return checking;
    checking = checkOnce(options).finally(() => { checking = null; });
    return checking;
  }
  async function checkOnce({ manual = false } = {}) {
    const config = loadConfig(dataDir);
    if (!config.publicKeyPem || !(config.feedUrl || config.versionPointerUrl))
      return { configured: false, action: "enter", notice: NOTICE_UNCONFIGURED, currentVersion: version };
    pending = null;
    let result;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 150000);
    try {
      result = await runStartupGate({
        currentVersion: version,
        fetchImpl: (url, options = {}) => fetch(url, { ...options, signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal }),
        role,
        arch: "x64",
        metadataUrl: config.feedUrl,
        versionPointerUrl: config.versionPointerUrl,
        atomgitApiBase: config.atomgitApiBase || undefined,
        allowedHosts: config.allowedHosts,
        trustedPublicKeyPem: config.publicKeyPem,
        allowInsecureHttp: config.testMode,
        manual,
        tempDir: os.tmpdir(),
        beforeInstall: () => {
          if (typeof canInstall !== "function") return true;
          try {
            return canInstall() === true;
          } catch {
            return false;
          }
        },
        applyUpdate: async ({ filePath, manifest }) => {
          // The verified artifact is either the complete offline setup bundle
          // (recommended, one click for end users) or a bare MSI. The type is read
          // from the bytes, never from a user-supplied name.
          controller.signal.throwIfAborted();
          const kind = sniffInstaller(filePath);
          const target = kind === "msi" && !/\.msi$/i.test(filePath)
            ? filePath.replace(/\.exe$/i, ".msi")
            : filePath;
          if (target !== filePath) fs.renameSync(filePath, target);
          pending = {
            path: target,
            kind,
            role,
            version: String(manifest?.version || ""),
            size: Number(manifest?.size || 0),
            sha512: String(manifest?.sha512 || ""),
          };
          return { restart: true };
        },
        onProgress: (progress) =>
          announce("update.progress", { received: progress.received, total: progress.total }),
        onStatus: (status) => announce("update.status", status),
      });
    } catch (error) {
      clearTimeout(deadline); pending = null;
      return { configured: true, action: "enter", notice: NOTICE_ERROR, error: String(error?.message || error) };
    }
    clearTimeout(deadline);
    if (result.action !== "restart" || !pending) {
      pending = null;
      return { configured: true, currentVersion: version, ...result, notice: result.notice || (result.current ? "已是最新版本。" : "") };
    }
    return {
      configured: true,
      currentVersion: version,
      action: "restart",
      updated: true,
      version: pending.version,
      installer: pending,
      notice: `已下载并校验 v${pending.version} 的完整安装包，可以立即安装。`,
    };
  }

  return {
    check,
    pending: () => pending,
    // The installer path is only handed out after a verified download in this
    // process; nothing is re-derived from user input.
    installer: async () => {
      if (!pending || (typeof canInstall === "function" && canInstall() !== true)) return null;
      const candidate = pending;
      const hash = require("node:crypto").createHash("sha512");
      let size = 0;
      for await (const bytes of fs.createReadStream(candidate.path)) { size += bytes.length; hash.update(bytes); }
      if (pending !== candidate || size !== candidate.size || hash.digest("base64") !== candidate.sha512) { pending = null; throw Error("更新安装包已改变，请重新检查更新"); }
      return { ...candidate };
    },
  };
}

module.exports = { createUpdateOps, loadConfig, NOTICE_UNCONFIGURED, NOTICE_ERROR };
