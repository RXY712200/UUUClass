"use strict";
// Reusable startup update gate for packaged UUUCLASS roles.
// Mandatory attempt, fail-open into the intact installed app on any failure.
const crypto = require("node:crypto");

const NOTICE = "新版本检测失败，请稍后检查更新或手动更新。";
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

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

function httpsAllowed(url, allowedHosts) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && allowedHosts.includes(u.hostname);
  } catch {
    return false;
  }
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
    if (!res || !res.ok) throw new Error("metadata http failure");
    const text = await res.text();
    if (typeof text !== "string" || text.length > 256 * 1024)
      throw new Error("metadata size");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function safeNotice(reason) {
  return { action: "enter", notice: NOTICE, reason };
}

/**
 * Run one bounded startup attempt.
 * `applyUpdate(artifactBytes, manifest)` must verify Authenticode/publisher
 * signature, install in place and return a restart instruction. It is only
 * called after pinned-manifest and SHA-512 verification.
 */
async function runStartupGate(options) {
  const {
    currentVersion,
    role,
    arch,
    metadataUrl,
    allowedHosts,
    trustedPublicKeyPem,
    fetchImpl = globalThis.fetch,
    applyUpdate = async () => ({ restart: true }),
    timeoutMs = 8000,
    maxAgeHours = 72,
    now = Date.now,
  } = options || {};
  const local = parseSemver(currentVersion);
  if (!local || !["teacher", "student"].includes(role) || !["x64", "arm64"].includes(arch))
    throw new Error("invalid local gate input");
  if (typeof fetchImpl !== "function" || typeof trustedPublicKeyPem !== "string")
    return safeNotice("missing update transport/trust");
  if (!httpsAllowed(metadataUrl, allowedHosts || []))
    return safeNotice("metadata origin not allowed");

  let metadata;
  try {
    metadata = JSON.parse(await fetchText(fetchImpl, metadataUrl, timeoutMs));
  } catch {
    return safeNotice("metadata unavailable");
  }
  try {
    const remote = parseSemver(metadata.version);
    if (!remote) return safeNotice("malformed version");
    const age = Math.abs(now() - Date.parse(metadata.publishedAt));
    if (!Number.isFinite(age) || age > maxAgeHours * 3600_000)
      return safeNotice("stale metadata");
    const manifest = metadata.manifest;
    if (!manifest || manifest.version !== metadata.version ||
        manifest.role !== role || manifest.arch !== arch)
      return safeNotice("wrong role/arch/version manifest");
    if (!verifyManifest(manifest, metadata.signature, trustedPublicKeyPem))
      return safeNotice("untrusted manifest");
    if (!httpsAllowed(manifest.url, allowedHosts || []))
      return safeNotice("artifact origin not allowed");

    const cmp = compareSemver(currentVersion, metadata.version);
    if (cmp > 0) return { action: "enter", warning: "local-newer" };
    if (cmp === 0) return { action: "enter", current: true };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let bytes;
    try {
      const res = await fetchImpl(manifest.url, { signal: controller.signal, redirect: "follow" });
      if (!res || !res.ok) throw new Error("artifact http failure");
      bytes = Buffer.from(await res.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
    if (bytes.length !== manifest.size || bytes.length > 512 * 1024 * 1024)
      throw new Error("artifact size");
    const digest = crypto.createHash("sha512").update(bytes).digest("base64");
    if (digest !== manifest.sha512) return safeNotice("artifact hash mismatch");
    const applied = await applyUpdate(bytes, manifest);
    return applied && applied.restart === false
      ? { action: "enter", updated: true }
      : { action: "restart", updated: true, version: metadata.version };
  } catch {
    return safeNotice("update verification/install failure");
  }
}

module.exports = {
  NOTICE, parseSemver, compareSemver, verifyManifest, httpsAllowed,
  runStartupGate,
};
