"use strict";
// Reusable startup update gate for packaged UUUCLASS roles.
// Mandatory bounded attempt, fail-open into the intact installed app on any
// failure. Full-package only: no delta/patch path.
const crypto = require("node:crypto");
const { fetchVersionPointer } = require("./version-pointer.cjs");
const {
  ATOMGIT_API_BASE,
  ATOMGIT_HOSTS,
  attachmentUrl,
  fetchJson,
  downloadArtifact,
} = require("./atomgit-resolver.cjs");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const NOTICE = "更新检查失败，已进入当前版本。请稍后重试或手动检查更新。";
const NOTICE_MANUAL = "检查更新失败，请保持当前版本或稍后重试。";
const NOTICE_CURRENT = "当前已是最新版本。";
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const MAX_ARTIFACT_BYTES = 512 * 1024 * 1024;
const MAX_METADATA_BYTES = 256 * 1024;

function parseSemver(value) {
  if (typeof value !== "string") return null;
  const m = SEMVER.exec(value.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareSemver(a, b) {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x || !y) throw new Error("invalid semver");
  for (let i = 0; i < 3; i += 1) {
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  }
  return 0;
}

function canonicalManifest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("manifest must be an object");
  return Buffer.from(JSON.stringify(value), "utf8");
}

function verifyManifest(manifest, signatureBase64, publicKeyPem) {
  if (typeof signatureBase64 !== "string") return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signatureBase64)) return false;
  try {
    return crypto.verify(
      null,
      canonicalManifest(manifest),
      publicKeyPem,
      Buffer.from(signatureBase64, "base64"),
    );
  } catch {
    return false;
  }
}

function httpsAllowed(url, allowedHosts, allowInsecureHttp) {
  try {
    const u = new URL(url);
    if (allowInsecureHttp === true)
      return (
        allowedHosts.includes(u.hostname) &&
        ((u.protocol === "https:") ||
          (u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname)))
      );
    return u.protocol === "https:" && allowedHosts.includes(u.hostname);
  } catch {
    return false;
  }
}

function safeNotice(reason, manual) {
  return { action: "enter", notice: manual ? NOTICE_MANUAL : NOTICE, reason };
}

// Small sanitized classification for the startup log: error code plus a short
// message with URLs removed. Never include the body or any credentials.
function describeError(error) {
  const code = String(
    (error && (error.code || (error.cause && error.cause.code))) || "",
  ).slice(0, 40);
  const message = String((error && error.message) || error || "")
    .replace(/https?:\/\/[^\s"']+/g, "<url>")
    .slice(0, 160);
  const detail = { code: code || "unknown", message };
  if (error && Number.isInteger(error.status)) detail.status = error.status;
  return detail;
}

async function fetchText(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "cache-control": "no-cache" },
    });
    if (!res || !res.ok) {
      const error = new Error("metadata http failure");
      error.status = res ? res.status : 0;
      throw error;
    }
    const text = await res.text();
    if (typeof text !== "string" || text.length > MAX_METADATA_BYTES)
      throw new Error("metadata size");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// Stream one full artifact to disk while hashing it. Bounded by the manifest
// size and a separate transfer deadline; never buffers the whole package.
async function downloadToFile(fetchImpl, url, filePath, { size, sha512, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const hash = crypto.createHash("sha512");
  let written = 0;
  try {
    const res = await fetchImpl(url, { signal: controller.signal, redirect: "follow" });
    if (!res || !res.ok) throw new Error("artifact http failure");
    if (typeof size !== "number" || size <= 0 || size > MAX_ARTIFACT_BYTES)
      throw new Error("artifact size");
    const out = fs.createWriteStream(filePath);
    const consume = (chunk) => {
      written += chunk.length;
      if (written > size) throw new Error("artifact too large");
      hash.update(chunk);
      return new Promise((resolve, reject) =>
        out.write(Buffer.from(chunk), (error) => (error ? reject(error) : resolve())),
      );
    };
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await consume(value);
      }
    } else {
      const buffer = Buffer.from(await res.arrayBuffer());
      await consume(buffer);
    }
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
    if (written !== size) throw new Error("artifact size mismatch");
    if (hash.digest("base64") !== sha512) throw new Error("artifact hash mismatch");
    return filePath;
  } catch (error) {
    try {
      fs.rmSync(filePath, { force: true });
    } catch {}
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run one bounded startup attempt.
 * `applyUpdate({ filePath, manifest })` receives the verified full package on
 * disk and must install it in place (spawn the NSIS installer silently) and
 * return `{ restart: true }`. It is only called after the pinned-manifest and
 * SHA-512 checks pass.
 */
async function runStartupGate(options) {
  const {
    currentVersion,
    role,
    arch,
    metadataUrl,
    versionPointerUrl,
    onProgress,
    allowedHosts,
    trustedPublicKeyPem,
    fetchImpl = globalThis.fetch,
    applyUpdate = async () => ({ restart: true }),
    beforeInstall,
    manual = false,
    skipVersion = "",
    onStatus,
    metadataTimeoutMs = 8000,
    pointerTimeoutMs = 5000,
    transferTimeoutMs = 120000,
    maxMirrors = 3,
    allowInsecureHttp = false,
    tempDir = os.tmpdir(),
  } = options || {};
  const local = parseSemver(currentVersion);
  if (!local || !["teacher", "student"].includes(role) || !["x64", "arm64"].includes(arch))
    throw new Error("invalid local gate input");
  if (typeof fetchImpl !== "function" || typeof trustedPublicKeyPem !== "string")
    return safeNotice("missing update transport/trust", manual);

  function report(status) {
    if (typeof onStatus !== "function") return;
    try {
      onStatus(status);
    } catch {}
  }

  async function installFromManifest(metadata, expectedVersion, expectedInstallerUrl) {
    try {
      const manifest = metadata && metadata.manifest;
      if (
        !manifest ||
        metadata.version !== expectedVersion ||
        manifest.version !== metadata.version ||
        manifest.role !== role ||
        manifest.arch !== arch
      )
        return safeNotice("wrong role/arch/version manifest", manual);
      if (!verifyManifest(manifest, metadata.signature, trustedPublicKeyPem))
        return safeNotice("untrusted manifest", manual);
      let candidates;
      if (expectedInstallerUrl) {
        // AtomGit-only: the signed installer URL must be exactly the stable
        // role/version attachment; mirrors are absent or the same canonical URL.
        if (manifest.url !== expectedInstallerUrl)
          return safeNotice("installer url mismatch", manual);
        const mirrors = Array.isArray(manifest.mirrors) ? manifest.mirrors : [];
        if (mirrors.some((url) => url !== expectedInstallerUrl))
          return safeNotice("artifact origin not allowed", manual);
        candidates = [expectedInstallerUrl];
      } else {
        candidates = (
          Array.isArray(manifest.mirrors) && manifest.mirrors.length
            ? manifest.mirrors
            : [manifest.url]
        ).slice(0, Math.max(1, maxMirrors));
        if (
          !candidates.length ||
          candidates.some((url) => !httpsAllowed(url, allowedHosts || [], allowInsecureHttp))
        )
          return safeNotice("artifact origin not allowed", manual);
      }
      const cmp = compareSemver(currentVersion, metadata.version);
      if (cmp > 0) return { action: "enter", warning: "local-newer" };
      if (cmp === 0)
        return {
          action: "enter",
          current: true,
          ...(manual ? { notice: NOTICE_CURRENT } : {}),
        };
      // A package that already failed to install must not be retried on every
      // automatic launch; the manual idle check remains the retry path.
      if (skipVersion && metadata.version === skipVersion)
        return {
          action: "enter",
          reason: "install-previously-failed",
          version: metadata.version,
          notice:
            "v" +
            metadata.version +
            " 上次安装未成功，已进入当前版本。可稍后手动检查更新重试。",
        };
      let filePath = null;
      let lastDetail = null;
      report({ phase: "downloading", version: metadata.version });
      if (expectedInstallerUrl) {
        const target = path.join(tempDir, `uuuclass-update-${crypto.randomUUID()}.exe`);
        try {
          const outcome = await downloadArtifact({
            url: expectedInstallerUrl,
            fetchImpl,
            allowedHosts: allowedHosts || [],
            allowInsecureHttp,
            expected: { size: manifest.size, sha512: manifest.sha512 },
            targetPath: target,
            timeoutMs: transferTimeoutMs,
            retries: 2,
            onProgress,
          });
          filePath = outcome.filePath;
        } catch (error) {
          lastDetail = describeError(error);
        }
      } else {
        for (const mirror of candidates) {
          const target = path.join(tempDir, `uuuclass-update-${crypto.randomUUID()}.exe`);
          try {
            filePath = await downloadToFile(fetchImpl, mirror, target, {
              size: manifest.size,
              sha512: manifest.sha512,
              timeoutMs: transferTimeoutMs,
            });
            break;
          } catch (error) {
            filePath = null;
            lastDetail = describeError(error);
          }
        }
      }
      if (!filePath)
        return {
          ...safeNotice("all artifact mirrors failed", manual),
          detail: lastDetail || { code: "no-mirror", message: "no mirror was reachable" },
        };
      // Last safe point before the executable handoff: the product layer may
      // refuse (active classroom / unknown state), and the downloaded file is
      // discarded without any install.
      report({ phase: "verified", version: metadata.version });
      if (typeof beforeInstall === "function") {
        let allowed = false;
        try {
          allowed = await beforeInstall();
        } catch {
          allowed = false;
        }
        if (allowed === false) {
          try {
            fs.rmSync(filePath, { force: true });
          } catch {}
          return {
            action: "enter",
            notice: manual ? "课堂状态已变化，本次更新已取消。" : NOTICE,
            reason: "update refused",
            detail: { code: "refused", message: "classroom active or state unknown" },
          };
        }
      }
      let applied;
      try {
        applied = await applyUpdate({ filePath, manifest });
      } catch (error) {
        try {
          fs.rmSync(filePath, { force: true });
        } catch {}
        return { ...safeNotice("install failed", manual), detail: describeError(error) };
      }
      if (!applied || applied.restart === false) {
        try {
          fs.rmSync(filePath, { force: true });
        } catch {}
        return { action: "enter", updated: true };
      }
      return {
        action: "restart",
        updated: true,
        version: metadata.version,
        commitShutdown: applied && typeof applied.commitShutdown === "function" ? applied.commitShutdown : undefined,
        cancelShutdown: applied && typeof applied.cancelShutdown === "function" ? applied.cancelShutdown : undefined,
      };
    } catch (error) {
      return { ...safeNotice("update verification/install failure", manual), detail: describeError(error) };
    }
  }

  // Pointer mode: QUIVELD selects the version, then each configured signed
  // manifest origin (CNB primary, AtomGit fallback) is tried in order.
  if (versionPointerUrl) {
    if (!httpsAllowed(versionPointerUrl, allowedHosts || [], allowInsecureHttp))
      return safeNotice("pointer origin not allowed", manual);
    let pointer;
    try {
      pointer = await fetchVersionPointer({
        url: versionPointerUrl,
        fetchImpl,
        allowedHosts: allowedHosts || [],
        allowInsecureHttp,
        timeoutMs: pointerTimeoutMs,
      });
    } catch (error) {
      return { ...safeNotice("version pointer unavailable", manual), detail: describeError(error) };
    }
    if (pointer === "0.0.0")
      return { action: "enter", notice: "尚未发布可用版本，已进入当前版本。", reason: "no-version" };
    const cmp = compareSemver(currentVersion, pointer);
    if (cmp > 0) return { action: "enter", warning: "local-newer" };
    if (cmp === 0)
      return { action: "enter", current: true, ...(manual ? { notice: NOTICE_CURRENT } : {}) };
    const apiBase = options.atomgitApiBase || ATOMGIT_API_BASE;
    let manifestUrl;
    let installerUrl;
    try {
      manifestUrl = attachmentUrl({ version: pointer, role, kind: "manifest", apiBase });
      installerUrl = attachmentUrl({ version: pointer, role, kind: "installer", apiBase });
    } catch (error) {
      return { ...safeNotice("invalid release contract", manual), detail: describeError(error) };
    }
    if (!httpsAllowed(manifestUrl, allowedHosts || [], allowInsecureHttp))
      return safeNotice("manifest origin not allowed", manual);
    if (!httpsAllowed(installerUrl, allowedHosts || [], allowInsecureHttp))
      return safeNotice("artifact origin not allowed", manual);
    let metadata;
    try {
      const { text } = await fetchJson({
        url: manifestUrl,
        fetchImpl,
        allowedHosts: allowedHosts || [],
        allowInsecureHttp,
        maxBytes: 64 * 1024,
        timeoutMs: metadataTimeoutMs,
      });
      metadata = JSON.parse(text);
    } catch (error) {
      return { ...safeNotice("signed manifest unavailable", manual), detail: describeError(error) };
    }
    return installFromManifest(metadata, pointer, installerUrl);
  }

  // Legacy direct-manifest mode.
  if (!httpsAllowed(metadataUrl, allowedHosts || [], allowInsecureHttp))
    return safeNotice("metadata origin not allowed", manual);
  let text;
  try {
    text = await fetchText(fetchImpl, metadataUrl, metadataTimeoutMs);
  } catch (error) {
    return { ...safeNotice("metadata unavailable", manual), detail: describeError(error) };
  }
  let metadata;
  try {
    metadata = JSON.parse(text);
  } catch {
    return {
      ...safeNotice("metadata unavailable", manual),
      detail: { code: "invalid-json", message: "latest.json is not valid JSON" },
    };
  }
  const remote = parseSemver(metadata.version);
  if (!remote) return safeNotice("malformed version", manual);
  return installFromManifest(metadata, metadata.version);
}

module.exports = {
  NOTICE,
  NOTICE_MANUAL,
  NOTICE_CURRENT,
  describeError,
  parseSemver,
  compareSemver,
  verifyManifest,
  httpsAllowed,
  downloadToFile,
  runStartupGate,
};
