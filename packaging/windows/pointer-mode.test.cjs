"use strict";
// Pointer-selected AtomGit-only signed manifest resolution.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { runStartupGate } = require("./update-gate.cjs");
const { attachmentUrl, ATOMGIT_API_BASE } = require("./atomgit-resolver.cjs");

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" });
const artifact = Buffer.from("synthetic installer bytes");
const sha512 = crypto.createHash("sha512").update(artifact).digest("base64");
const API = "http://127.0.0.1:1/api/v5/repos/Phoenix3084/UUUClass/releases";
const POINTER = "http://127.0.0.1:1/version.txt";
const INSTALLER = attachmentUrl({ version: "0.1.1", role: "teacher", kind: "installer", apiBase: API });
const MANIFEST = attachmentUrl({ version: "0.1.1", role: "teacher", kind: "manifest", apiBase: API });

function metadata(overrides = {}) {
  const manifest = {
    version: "0.1.1",
    role: "teacher",
    arch: "x64",
    url: INSTALLER,
    size: artifact.length,
    sha512,
    ...overrides,
  };
  return {
    version: manifest.version,
    publishedAt: new Date().toISOString(),
    manifest,
    signature: crypto.sign(null, Buffer.from(JSON.stringify(manifest)), privateKey).toString("base64"),
  };
}
function text(value) {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name === "content-type" ? "text/plain; charset=utf-8" : null) },
    arrayBuffer: async () => Buffer.from(value, "utf8"),
  };
}
function json(value) {
  const encoded = Buffer.from(JSON.stringify(value), "utf8");
  return {
    status: 200,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(encoded));
        controller.close();
      },
    }),
    arrayBuffer: async () => encoded,
  };
}
function body() {
  return {
    status: 200,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(artifact));
        controller.close();
      },
    }),
  };
}
function scenario(t, { pointer = "0.1.1\n", meta = metadata() } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-atom-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fetchImpl = async (url) => {
    if (url === POINTER) return text(pointer);
    if (url === MANIFEST) return json(meta);
    if (url === INSTALLER) return body();
    throw new Error("unexpected " + url);
  };
  return {
    dir,
    options: {
      currentVersion: "0.1.0",
      role: "teacher",
      arch: "x64",
      versionPointerUrl: POINTER,
      atomgitApiBase: API,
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
  assert.equal((await runStartupGate(scenario(t, { pointer: "0.0.0\n" }).options)).reason, "no-version");
  assert.equal((await runStartupGate(scenario(t, { pointer: "0.1.0\n" }).options)).current, true);
});

test("the pointer selects the stable signed manifest and installer", async (t) => {
  const { options } = scenario(t);
  const applied = [];
  options.applyUpdate = async ({ filePath, manifest }) => {
    applied.push({ size: fs.statSync(filePath).size, version: manifest.version });
    return { restart: true };
  };
  const result = await runStartupGate(options);
  assert.equal(result.action, "restart");
  assert.equal(result.version, "0.1.1");
  assert.deepEqual(applied, [{ size: artifact.length, version: "0.1.1" }]);
});

test("a signed manifest with a non-contract installer URL never installs", async (t) => {
  const { options } = scenario(t, {
    meta: metadata({ url: "https://evil.test/UUUCLASS-0.1.1-teacher-x64.exe" }),
  });
  let called = 0;
  options.applyUpdate = async () => {
    called += 1;
    return { restart: true };
  };
  const result = await runStartupGate(options);
  assert.equal(result.action, "enter");
  assert.equal(result.reason, "installer url mismatch");
  assert.equal(called, 0);
});

test("untrusted manifests and pre-handoff refusal never install", async (t) => {
  const bad = scenario(t);
  bad.options.trustedPublicKeyPem = crypto.generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" });
  let called = 0;
  bad.options.applyUpdate = async () => {
    called += 1;
    return { restart: true };
  };
  assert.equal((await runStartupGate(bad.options)).action, "enter");
  assert.equal(called, 0);

  const refused = scenario(t);
  refused.options.beforeInstall = async () => false;
  refused.options.applyUpdate = async () => {
    called += 1;
    return { restart: true };
  };
  const result = await runStartupGate(refused.options);
  assert.equal(result.reason, "update refused");
  assert.equal(called, 0);
});
