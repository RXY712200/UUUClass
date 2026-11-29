"use strict";
// QUIVELD plain-text version pointer (owner-agreed contract).
// GET https://quiveld.com/assets/updates/uuuclass/version.txt
// 200, exact text/plain; charset=utf-8, UTF-8 without BOM, <= 64 bytes,
// exactly MAJOR.MINOR.PATCH (no leading zero, one optional trailing LF/CRLF).
// The text is only a version selector; trust comes from the signed manifest.
const MAX_POINTER_BYTES = 64;
const MAX_COMPONENT = 2147483647;
const POINTER_URL = "https://quiveld.com/assets/updates/uuuclass/version.txt";
const POINTER_HOST = "quiveld.com";
const POINTER_MIME = /^text\/plain\s*;\s*charset\s*=\s*"?utf-8"?$/i;

function parseVersionPointer(text) {
  if (typeof text !== "string" || text.length === 0) return null;
  if (text.charCodeAt(0) === 0xfeff) return null;
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > MAX_POINTER_BYTES) return null;
  let value = text;
  if (value.endsWith("\r\n")) value = value.slice(0, -2);
  else if (value.endsWith("\n")) value = value.slice(0, -1);
  if (/[\r\n]/.test(value)) return null;
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return null;
  const parts = value.split(".").map(Number);
  if (parts.some((part) => !Number.isSafeInteger(part) || part < 0 || part > MAX_COMPONENT))
    return null;
  return value;
}

function loopbackUrl(value) {
  return /^http:\/\/(127\.0\.0\.1|localhost)([:/]|$)/.test(value || "");
}

function hostAllowed(url, allowedHosts, allowInsecureHttp) {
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

async function readBounded(response, maxBytes) {
  // Read at most maxBytes+1 bytes so an oversize body is rejected without
  // buffering it; decode strictly (invalid UTF-8 and BOM rejected).
  const body = response.body;
  if (!body || typeof body.getReader !== "function") {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new Error("pointer oversize");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
  }
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {}
      throw new Error("pointer oversize");
    }
    chunks.push(Buffer.from(value));
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
}

async function fetchVersionPointer({
  url = POINTER_URL,
  fetchImpl = globalThis.fetch,
  allowedHosts = [POINTER_HOST],
  timeoutMs = 5000,
  allowInsecureHttp = false,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("no fetch transport");
  if (!hostAllowed(url, allowedHosts, allowInsecureHttp))
    throw new Error("pointer origin not allowed");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        accept: "text/plain",
        "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
        pragma: "no-cache",
      },
    });
    if (!response) throw new Error("pointer unavailable");
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400))
      throw new Error("pointer redirect not allowed");
    if (response.status !== 200) throw new Error("pointer http " + response.status);
    const contentType =
      typeof response.headers?.get === "function"
        ? response.headers.get("content-type") || ""
        : "";
    if (!POINTER_MIME.test(contentType.trim())) throw new Error("pointer content-type invalid");
    const text = await readBounded(response, MAX_POINTER_BYTES);
    const version = parseVersionPointer(text);
    if (!version) throw new Error("pointer malformed");
    return version;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  MAX_POINTER_BYTES,
  POINTER_URL,
  POINTER_HOST,
  parseVersionPointer,
  hostAllowed,
  loopbackUrl,
  fetchVersionPointer,
};
