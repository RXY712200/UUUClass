"use strict";
// Pointer-selected signed manifest resolution: QUIVELD version, CNB primary /
// AtomGit fallback, bounded mirror fallback, pre-handoff refusal.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { runStartupGate } = require("./update-gate.cjs");

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" });
const artifact = Buffer.from("synthetic installer bytes");
const sha512 = crypto.createHash("sha512").update(artifact).digest("base64");
const POINTER = "http://127.0.0.1:1/version.txt";
const MANIFESTS = [
  "http://127.0.0.1:1/missing/manifest.json",
  "http://127.0.0.1:1/teacher/manifest.json",
];

function metadata(overrides = {}) {
  const manifest = {
    version: "0.1.1",
    role: "teacher",
    arch: "x64",
    url: "http://127.0.0.1:1/missing/artifact.bin",
    size: artifact.length,
    sha512,
    mirrors: [
      "http://127.0.0.1:1/missing/artifact.bin",
      "http://127.0.0.1:1/teacher/artifact.bin",
    ],
    ...overrides,
  };
  return {
    version: manifest.version,
    publishedAt: new Date().toISOString(),
    manifest,
    signature: crypto.sign(null, Buffer.from(JSON.stringify(manifest)), privateKey).toString("base64"),
  };
}

function json(value) {
  return { ok: true, status: 200, text: async () => JSON.stringify(value) };
}
function text(value) {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name === "content-type" ? "text/plain; charset=utf-8" : null) },
    text: async () => value,
  };
}
function binary() {
  return { ok: true, status: 200, arrayBuffer: async () => artifact };
}

function scenario(t, { pointer = "0.1.1\n", manifests = MANIFESTS, meta = metadata(), failPointer = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-pointer-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fetchImpl = async (url) => {
    if (url === POINTER) {
      if (failPointer) throw new Error("pointer down");
      return text(pointer);
    }
    if (url === manifests[1]) return json(meta);
    if (url === "http://127.0.0.1:1/teacher/artifact.bin") return binary();
    throw new Error("missing " + url);
  };
  return {
    dir,
    fetchImpl,
    options: {
      currentVersion: "0.1.0",
      role: "teacher",
      arch: "x64",
      versionPointerUrl: POINTER,
      manifestTemplates: manifests,
      allowedHosts: ["127.0.0.1"],
      trustedPublicKeyPem: pem,
      fetchImpl,
      allowInsecureHttp: true,
      tempDir: dir,
      applyUpdate: async () => ({ restart: true }),
    },
  };
}

test("0.0.0 and current pointers enter without a manifest", async (t) => {
  const zero = scenario(t, { pointer: "0.0.0\n" });
  const zeroResult = await runStartupGate(zero.options);
  assert.equal(zeroResult.action, "enter");
  assert.equal(zeroResult.reason, "no-version");
  const same = scenario(t, { pointer: "0.1.0\n" });
  const sameResult = await runStartupGate(same.options);
  assert.equal(sameResult.current, true);
});

test("a newer pointer selects the signed manifest; missing primary falls back", async (t) => {
  const { options, dir } = scenario(t);
  const applied = [];
  options.applyUpdate = async ({ filePath, manifest }) => {
    applied.push({ size: fs.statSync(filePath).size, version: manifest.version });
    return { restart: true };
  };
  const result = await runStartupGate(options);
  assert.equal(result.action, "restart");
  assert.equal(result.version, "0.1.1");
  assert.deepEqual(applied, [{ size: artifact.length, version: "0.1.1" }]);
  assert.ok(fs.readdirSync(dir).length >= 1, "the verified package is present for the handoff");
});

test("untrusted or wrong-role manifests never install", async (t) => {
  const wrongRole = scenario(t, { meta: metadata({ role: "student", mirrors: ["http://127.0.0.1:1/teacher/artifact.bin"], url: "http://127.0.0.1:1/teacher/artifact.bin" }) });
  let called = 0;
  wrongRole.options.applyUpdate = async () => {
    called += 1;
    return { restart: true };
  };
  const wrong = await runStartupGate(wrongRole.options);
  assert.equal(wrong.action, "enter");
  assert.equal(called, 0);
});

test("a failing pointer fails open without installing", async (t) => {
  const { options } = scenario(t, { failPointer: true });
  let called = 0;
  options.applyUpdate = async () => {
    called += 1;
    return { restart: true };
  };
  const result = await runStartupGate(options);
  assert.equal(result.action, "enter");
  assert.equal(called, 0);
});

test("the pre-handoff recheck can refuse an otherwise verified update", async (t) => {
  const { options } = scenario(t);
  let called = 0;
  options.applyUpdate = async () => {
    called += 1;
    return { restart: true };
  };
  options.beforeInstall = async () => false;
  const result = await runStartupGate(options);
  assert.equal(result.action, "enter");
  assert.equal(result.reason, "update refused");
  assert.equal(called, 0);
});
