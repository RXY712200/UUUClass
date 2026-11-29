"use strict";
// AtomGit-only release contract (owner decision §138).
// Stable anonymous attachment endpoints:
// https://api.atomgit.com/api/v5/repos/Phoenix3084/UUUClass/releases/{tag}/attach_files/{filename}/download
// Exact naming: tag v{version}; UUUCLASS-{version}-{role}-x64.exe and
// UUUCLASS-{version}-{role}-x64.manifest.json (role = teacher|student, x64 only).
// No CNB, no latest-release query, no user-supplied path segments.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ATOMGIT_API_HOST = "api.atomgit.com";
const ATOMGIT_CDN_HOST = "file-cdn.gitcode.com";
const ATOMGIT_OWNER = "Phoenix3084";
const ATOMGIT_REPO = "UUUClass";
const ATOMGIT_API_BASE = `https://${ATOMGIT_API_HOST}/api/v5/repos/${ATOMGIT_OWNER}/${ATOMGIT_REPO}/releases`;
const ATOMGIT_HOSTS = [ATOMGIT_API_HOST, ATOMGIT_CDN_HOST];
const ROLES = ["teacher", "student"];
const MAX_REDIRECTS = 3;
const MAX_ARTIFACT_BYTES = 400 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 64 * 1024;

function isSemver(value) {
  return (
    typeof value === "string" &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)
  );
}

function attachmentFilename({ version, role, kind }) {
  if (!isSemver(version)) throw new Error("invalid release version");
  if (!ROLES.includes(role)) throw new Error("invalid role");
  const suffix = kind === "installer" ? "exe" : kind === "manifest" ? "manifest.json" : "";
  if (!suffix) throw new Error("invalid attachment kind");
  return `UUUCLASS-${version}-${role}-x64.${suffix}`;
}

function attachmentUrl({ version, role, kind, apiBase = ATOMGIT_API_BASE }) {
  const filename = attachmentFilename({ version, role, kind });
  const base = String(apiBase || "").replace(/\/+$/, "");
  if (!base) throw new Error("missing release API base");
  return `${base}/v${version}/attach_files/${encodeURIComponent(filename)}/download`;
}

function loopbackUrl(value) {
  return /^http:\/\/(127\.0\.0\.1|localhost)([:/]|$)/.test(value || "");
}

function isAllowedUrl(url, allowedHosts, allowInsecureHttp) {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (!allowedHosts.includes(parsed.hostname)) return false;
    if (parsed.protocol === "https:") return true;
    return allowInsecureHttp === true && parsed.protocol === "http:" && loopbackUrl(url);
  } catch {
    return false;
  }
}

function redactUrl(value) {
  try {
    const parsed = new URL(value);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "[invalid-url]";
  }
}

// Manual, bounded HTTPS redirect handling. Each hop is validated (exact trusted
// host, https, no credentials, no downgrade); the transient query is allowed but
// never logged as a release identifier.
async function fetchWithBoundedRedirects({
  url,
  fetchImpl = globalThis.fetch,
  allowedHosts = ATOMGIT_HOSTS,
  allowInsecureHttp = false,
  maxRedirects = MAX_REDIRECTS,
  timeoutMs = 8000,
  headers = {},
  onHop,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("no fetch transport");
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!isAllowedUrl(current, allowedHosts, allowInsecureHttp))
      throw new Error("redirect origin not allowed");
    if (typeof onHop === "function") onHop({ hop, url: redactUrl(current) });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(current, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response) throw new Error("no response");
    if (response.status >= 300 && response.status < 400) {
      const location =
        typeof response.headers?.get === "function" ? response.headers.get("location") : "";
      if (!location) throw new Error("redirect without location");
      if (response.status === 301 || response.status === 302 || response.status === 303 || response.status === 307 || response.status === 308) {
        current = new URL(location, current).toString();
        continue;
      }
      throw new Error("unsupported redirect status " + response.status);
    }
    if (response.status !== 200) throw new Error("http " + response.status);
    return { response, finalUrl: current };
  }
  throw new Error("too many redirects");
}

async function fetchJson({ url, fetchImpl, allowedHosts, allowInsecureHttp, maxBytes = MAX_MANIFEST_BYTES, timeoutMs = 8000 } = {}) {
  const { response, finalUrl } = await fetchWithBoundedRedirects({
    url,
    fetchImpl,
    allowedHosts,
    allowInsecureHttp,
    timeoutMs,
  });
  if (typeof response.arrayBuffer !== "function") throw new Error("manifest body unsupported");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new Error("manifest oversize");
  return { text: buffer.toString("utf8"), finalUrl };
}

async function downloadArtifact({
  url,
  fetchImpl,
  allowedHosts,
  allowInsecureHttp,
  expected,
  targetPath,
  maxBytes = MAX_ARTIFACT_BYTES,
  timeoutMs = 180000,
  retries = 2,
  onProgress,
} = {}) {
  if (!expected || !Number.isSafeInteger(expected.size) || expected.size <= 0 || expected.size > maxBytes)
    throw new Error("invalid expected artifact size");
  let lastError = null;
  for (let attempt = 1; attempt <= Math.max(1, retries); attempt += 1) {
    try {
      const { response } = await fetchWithBoundedRedirects({
        url,
        fetchImpl,
        allowedHosts,
        allowInsecureHttp,
        timeoutMs,
      });
      if (!response.body || typeof response.body.getReader !== "function")
        throw new Error("artifact body unsupported");
      const reader = response.body.getReader();
      const hash = crypto.createHash("sha512");
      const chunks = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > maxBytes || received > expected.size)
          throw new Error("artifact oversize");
        hash.update(Buffer.from(value));
        chunks.push(Buffer.from(value));
        if (typeof onProgress === "function") onProgress({ received, total: expected.size });
      }
      if (received !== expected.size) throw new Error("artifact size mismatch");
      const digest = hash.digest("base64");
      if (digest !== expected.sha512) throw new Error("artifact hash mismatch");
      fs.writeFileSync(targetPath, Buffer.concat(chunks));
      return { filePath: targetPath, size: received };
    } catch (error) {
      lastError = error;
      try {
        fs.rmSync(targetPath, { force: true });
      } catch {}
    }
  }
  throw lastError || new Error("artifact download failed");
}

module.exports = {
  ATOMGIT_API_HOST,
  ATOMGIT_CDN_HOST,
  ATOMGIT_API_BASE,
  ATOMGIT_HOSTS,
  ATOMGIT_OWNER,
  ATOMGIT_REPO,
  MAX_ARTIFACT_BYTES,
  MAX_MANIFEST_BYTES,
  attachmentFilename,
  attachmentUrl,
  isAllowedUrl,
  redactUrl,
  fetchWithBoundedRedirects,
  fetchJson,
  downloadArtifact,
};
