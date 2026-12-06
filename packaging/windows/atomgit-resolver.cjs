"use strict";
// AtomGit-only release contract (owner decision §138) with bounded total
// deadlines, streaming verification and strict per-hop redirect policy.
const crypto = require("node:crypto");
const fs = require("node:fs");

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
  return typeof value === "string" && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value);
}

function attachmentFilename({ version, role, kind }) {
  if (!isSemver(version)) throw new Error("invalid release version");
  if (!ROLES.includes(role)) throw new Error("invalid role");
  const suffix = kind === "installer" ? "exe" : kind === "manifest" ? "manifest.json" : "";
  if (!suffix) throw new Error("invalid attachment kind");
  return `UUUCLASS-${version}-${role}-x64.${suffix}`;
}

function attachmentUrl({ version, role, kind, tag = `v${version}`, apiBase = ATOMGIT_API_BASE }) {
  const filename = attachmentFilename({ version, role, kind });
  const base = String(apiBase || "").replace(/\/+$/, "");
  if (!base) throw new Error("missing release API base");
  return `${base}/${encodeURIComponent(tag)}/attach_files/${encodeURIComponent(filename)}/download`;
}

function loopbackUrl(value) {
  return /^http:\/\/(127\.0\.0\.1|localhost)([:/]|$)/.test(value || "");
}

function isAllowedUrl(url, allowedHosts, allowInsecureHttp) {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (!allowedHosts.includes(parsed.hostname)) return false;
    if (parsed.protocol === "https:") {
      // Production attachment hosts are trusted only on the default TLS port;
      // an explicit non-443 port is an unexpected origin.
      return parsed.port === "" || parsed.port === "443";
    }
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

function sanitizedError(error, fallback) {
  const status = error && typeof error.status === "number" ? "/http-" + error.status : "";
  return fallback + status;
}

function remainingMs(deadline) {
  return Math.max(1, deadline - Date.now());
}

// Manual, bounded HTTPS redirect handling. One deadline covers the redirect
// chain AND the subsequent body read by the caller.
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
  const deadline = Date.now() + timeoutMs;
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!isAllowedUrl(current, allowedHosts, allowInsecureHttp))
      throw new Error("redirect origin not allowed");
    if (typeof onHop === "function") onHop({ hop, url: redactUrl(current) });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs(deadline));
    let response;
    try {
      response = await fetchImpl(current, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { ...headers, connection: "close" },
      });
    } catch (error) {
      throw new Error(sanitizedError(error, "request failed"));
    } finally {
      clearTimeout(timer);
    }
    if (!response) throw new Error("no response");
    if (response.status >= 300 && response.status < 400) {
      const location =
        typeof response.headers?.get === "function" ? response.headers.get("location") : "";
      if (!location) throw new Error("redirect without location");
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        current = new URL(location, current).toString();
        continue;
      }
      throw new Error("unsupported redirect status " + response.status);
    }
    if (response.status !== 200) throw new Error("http " + response.status);
    return { response, finalUrl: current, deadline };
  }
  throw new Error("too many redirects");
}

async function readStreamBounded(response, { deadline, maxBytes, onChunk }) {
  if (!response.body || typeof response.body.getReader !== "function")
    throw new Error("body stream unsupported");
  const reader = response.body.getReader();
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    reader.cancel().catch(() => {});
  }, remainingMs(deadline));
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) throw new Error("body oversize");
      if (onChunk) onChunk(Buffer.from(value));
    }
    return received;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("transfer deadline exceeded");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson({ url, fetchImpl, allowedHosts, allowInsecureHttp, maxBytes = MAX_MANIFEST_BYTES, timeoutMs = 8000 } = {}) {
  const { response, deadline } = await fetchWithBoundedRedirects({
    url,
    fetchImpl,
    allowedHosts,
    allowInsecureHttp,
    timeoutMs,
  });
  const chunks = [];
  const total = await readStreamBounded(response, {
    deadline,
    maxBytes,
    onChunk: (chunk) => chunks.push(chunk),
  });
  if (total > maxBytes) throw new Error("manifest oversize");
  return { text: Buffer.concat(chunks).toString("utf8") };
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
  overallTimeoutMs = 240000,
  retries = 2,
  onProgress,
} = {}) {
  if (!expected || !Number.isSafeInteger(expected.size) || expected.size <= 0 || expected.size > maxBytes)
    throw new Error("invalid expected artifact size");
  const overallDeadline = Date.now() + overallTimeoutMs;
  let lastError = null;
  for (let attempt = 1; attempt <= Math.max(1, retries); attempt += 1) {
    if (remainingMs(overallDeadline) <= 1) break;
    let handle = null;
    try {
      const { response, deadline } = await fetchWithBoundedRedirects({
        url,
        fetchImpl,
        allowedHosts,
        allowInsecureHttp,
        timeoutMs: Math.min(timeoutMs, remainingMs(overallDeadline)),
      });
      handle = fs.openSync(targetPath, "w");
      const hash = crypto.createHash("sha512");
      const received = await readStreamBounded(response, {
        deadline: Math.min(deadline, overallDeadline),
        maxBytes: Math.min(maxBytes, expected.size + 1),
        onChunk: (chunk) => {
          let offset=0;while(offset<chunk.length){const written=fs.writeSync(handle,chunk,offset,chunk.length-offset);if(written<=0)throw Error("short artifact write");offset+=written;}
          hash.update(chunk);
          if (typeof onProgress === "function")
            onProgress({ received: fs.fstatSync(handle).size, total: expected.size });
        },
      });
      fs.closeSync(handle);
      handle = null;
      if (received !== expected.size) throw new Error("artifact size mismatch");
      if (hash.digest("base64") !== expected.sha512) throw new Error("artifact hash mismatch");
      return { filePath: targetPath, size: received };
    } catch (error) {
      lastError = error;
      if (handle !== null) {
        try {
          fs.closeSync(handle);
        } catch {}
      }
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
  releaseAttachmentUrl,
  latestStableRelease,
  attachmentUrl,
  isAllowedUrl,
  redactUrl,
  fetchWithBoundedRedirects,
  fetchJson,
  downloadArtifact,
};

function releaseAttachmentUrl(tag, filename, apiBase = ATOMGIT_API_BASE) {
  if (!/^[vV]?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag) || !/^[A-Za-z0-9._-]{1,180}$/.test(filename)) throw Error("Invalid release attachment identity");
  return `${apiBase}/${encodeURIComponent(tag)}/attach_files/${encodeURIComponent(filename)}/download`;
}
async function latestStableRelease(options = {}) {
  const apiBase = options.apiBase || ATOMGIT_API_BASE;
  const { text } = await fetchJson({ ...options, url: `${apiBase}/latest?type=latest`, maxBytes: 256 * 1024 });
  const release = JSON.parse(text);
  const tag = release?.tag_name;
  if (release?.prerelease !== false || release?.draft === true || typeof tag !== "string" || !/^[vV]?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)) throw Error("No valid stable three-part release");
  return { tag, version: tag.replace(/^[vV]/, "") };
}
