"use strict";
// QUIVELD plain-text version pointer (owner-agreed contract).
// GET <pointer URL>, HTTPS, 200 text/plain; charset=utf-8, UTF-8 without BOM,
// <= 64 bytes, exact MAJOR.MINOR.PATCH, no leading zero, optional trailing
// LF/CRLF only. No signing trust is derived from this text: it only selects
// which signed per-role manifest to verify.
const MAX_POINTER_BYTES = 64;
const MAX_COMPONENT = 2147483647;

function parseVersionPointer(text) {
  if (typeof text !== "string" || text.length > MAX_POINTER_BYTES) return null;
  if (text.charCodeAt(0) === 0xfeff) return null;
  let value = text;
  if (value.endsWith("\r\n")) value = value.slice(0, -2);
  else if (value.endsWith("\n")) value = value.slice(0, -1);
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return null;
  const parts = value.split(".").map(Number);
  if (
    parts.some(
      (part) =>
        !Number.isSafeInteger(part) || part < 0 || part > MAX_COMPONENT,
    )
  )
    return null;
  return value;
}

function loopbackUrl(value) {
  return /^http:\/\/(127\.0\.0\.1|localhost)([:/]|$)/.test(value || "");
}

function hostAllowed(url, allowedHosts, allowInsecureHttp) {
  try {
    const parsed = new URL(url);
    if (!allowedHosts.includes(parsed.hostname)) return false;
    if (parsed.protocol === "https:") return true;
    return allowInsecureHttp === true && parsed.protocol === "http:" && loopbackUrl(url);
  } catch {
    return false;
  }
}

async function fetchVersionPointer({
  url,
  fetchImpl = globalThis.fetch,
  allowedHosts = [],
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
    if (response.status !== 200)
      throw new Error("pointer http " + response.status);
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400))
      throw new Error("pointer redirect not allowed");
    const contentType =
      typeof response.headers?.get === "function"
        ? response.headers.get("content-type") || ""
        : "";
    if (!/^text\/plain\b/i.test(contentType) || !/charset=utf-8/i.test(contentType))
      throw new Error("pointer content-type invalid");
    const text = await response.text();
    if (typeof text !== "string" || text.length > MAX_POINTER_BYTES)
      throw new Error("pointer oversize");
    const version = parseVersionPointer(text);
    if (!version) throw new Error("pointer malformed");
    return version;
  } finally {
    clearTimeout(timer);
  }
}

function manifestUrlsFor({ templates = [], version, role, arch }) {
  return templates
    .filter((template) => typeof template === "string" && template)
    .map((template) =>
      template
        .replace(/\{version\}/g, version)
        .replace(/\{role\}/g, role)
        .replace(/\{arch\}/g, arch),
    );
}

module.exports = {
  MAX_POINTER_BYTES,
  parseVersionPointer,
  hostAllowed,
  fetchVersionPointer,
  manifestUrlsFor,
};
