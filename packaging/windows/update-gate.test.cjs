"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  parseSemver, compareSemver, verifyManifest, runStartupGate, NOTICE,
} = require("./update-gate.cjs");

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" });
const artifact = Buffer.from("synthetic installer bytes");
const sha512 = crypto.createHash("sha512").update(artifact).digest("base64");

function manifest(overrides = {}) {
  return {
    version: "1.10.0", role: "teacher", arch: "x64",
    url: "https://assets.example/uuuclass-1.10.0.exe",
    size: artifact.length, sha512, ...overrides,
  };
}
function metadata(overrides = {}) {
  const m = manifest({ ...overrides, ...(overrides.manifest || {}) });
  const sig = crypto.sign(null, Buffer.from(JSON.stringify(m)), privateKey).toString("base64");
  return { version: m.version, publishedAt: new Date().toISOString(), manifest: m,
    signature: overrides.signature || sig };
}
function response(text, bytes) {
  return { ok: true, status: 200, text: async () => text, arrayBuffer: async () => bytes };
}
function opts(overrides = {}) {
  const meta = metadata(overrides.meta || {});
  const fetchImpl = async (url) => {
    if (url.includes("latest.json")) return response(JSON.stringify(meta));
    if (url.includes("uuuclass-1.10.0.exe")) return response("", artifact);
    throw new Error("unexpected url");
  };
  return {
    currentVersion: "1.9.0", role: "teacher", arch: "x64",
    metadataUrl: "https://metadata.example/latest.json",
    allowedHosts: ["metadata.example", "assets.example"],
    trustedPublicKeyPem: pem, fetchImpl, now: () => Date.parse(meta.publishedAt),
    ...overrides,
  };
}

test("semver is numeric and 1.10.0 is above 1.9.0", () => {
  assert.equal(compareSemver("1.10.0", "1.9.0"), 1);
  assert.equal(compareSemver("1.9.0", "1.9.0"), 0);
  assert.equal(compareSemver("1.9.0", "1.10.0"), -1);
  assert.equal(parseSemver("v1.9.0"), null);
});

test("equal and newer-local versions enter without downgrade", async () => {
  for (const version of ["1.10.0", "1.11.0"]) {
    const r = await runStartupGate(opts({ currentVersion: version }));
    assert.equal(r.action, "enter");
    assert.equal(r.notice, undefined);
  }
});

test("newer signed artifact verifies and requests restart", async () => {
  let installed = null;
  const r = await runStartupGate(opts({ applyUpdate: async (bytes) => { installed = bytes; return { restart: true }; } }));
  assert.equal(r.action, "restart");
  assert.equal(installed.toString(), artifact.toString());
});

test("offline and malformed metadata show notice and enter", async () => {
  const offline = await runStartupGate(opts({ fetchImpl: async () => { throw new Error("offline"); } }));
  assert.deepEqual([offline.action, offline.notice], ["enter", NOTICE]);
  const malformed = await runStartupGate(opts({ fetchImpl: async () => response("{bad", Buffer.alloc(0)) }));
  assert.deepEqual([malformed.action, malformed.notice], ["enter", NOTICE]);
});

test("tampered manifest, wrong role, wrong origin and hash fail open", async () => {
  const tampered = metadata(); tampered.signature = Buffer.from("x").toString("base64");
  const cases = [
    opts({ fetchImpl: async () => response(JSON.stringify(tampered)) }),
    opts({ meta: { role: "student" } }),
    opts({ allowedHosts: ["metadata.example"] }),
    opts({ meta: { sha512: Buffer.from("wrong").toString("base64") } }),
  ];
  for (const c of cases) {
    const r = await runStartupGate(c);
    assert.equal(r.action, "enter");
    assert.equal(r.notice, NOTICE);
  }
});

test("first mirror failure falls back to second full package", async () => {
  const meta = metadata({ mirrors: ["https://assets.example/first.exe", "https://assets.example/second.exe"] });
  let second = false;
  const fetchImpl = async (url) => {
    if (url.includes("latest.json")) return response(JSON.stringify(meta));
    if (url.includes("first.exe")) throw new Error("timeout");
    if (url.includes("second.exe")) { second = true; return response("", artifact); }
    throw new Error("unexpected");
  };
  const r = await runStartupGate(opts({ meta: { mirrors: ["https://assets.example/first.exe", "https://assets.example/second.exe"] }, fetchImpl, now: () => Date.parse(meta.publishedAt) }));
  assert.equal(r.action, "restart");
  assert.equal(second, true);
});

test("failed apply preserves intact app and enters", async () => {
  const r = await runStartupGate(opts({ applyUpdate: async () => { throw new Error("locked"); } }));
  assert.deepEqual([r.action, r.notice], ["enter", NOTICE]);
});
