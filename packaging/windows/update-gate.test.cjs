"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  parseSemver, compareSemver, verifyManifest, runStartupGate, NOTICE, NOTICE_CURRENT,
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
function streamingResponse(text, bytes) {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
  return { ok: true, status: 200, text: async () => text, body };
}
function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-gate-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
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

test("newer signed artifact verifies, streams to disk and requests restart", async (t) => {
  let installed = null;
  let appliedPath = "";
  const dir = tmpDir(t);
  const r = await runStartupGate(opts({
    tempDir: dir,
    fetchImpl: async (url) =>
      url.includes("latest.json")
        ? response(JSON.stringify(metadata()))
        : streamingResponse("", artifact),
    applyUpdate: async ({ filePath, manifest: m }) => {
      appliedPath = filePath;
      installed = fs.readFileSync(filePath);
      assert.equal(m.version, "1.10.0");
      return { restart: true };
    },
  }));
  assert.equal(r.action, "restart");
  assert.equal(installed.toString(), artifact.toString());
  assert.ok(fs.existsSync(appliedPath), "the verified package is kept for the installer");
  fs.rmSync(appliedPath, { force: true });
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

test("mirror probes are bounded", async () => {
  const mirrors = [
    "https://assets.example/a.exe",
    "https://assets.example/b.exe",
    "https://assets.example/c.exe",
    "https://assets.example/d.exe",
  ];
  let probes = 0;
  const meta = metadata({ mirrors });
  const fetchImpl = async (url) => {
    if (url.includes("latest.json")) return response(JSON.stringify(meta));
    probes += 1;
    throw new Error("down");
  };
  const r = await runStartupGate(opts({ meta: { mirrors }, fetchImpl, maxMirrors: 2, now: () => Date.parse(meta.publishedAt) }));
  assert.equal(r.action, "enter");
  assert.equal(r.notice, NOTICE);
  assert.equal(probes, 2);
});

test("transfer deadline aborts a stalled mirror and fails open", async () => {
  const fetchImpl = async (url, init) => {
    if (url.includes("latest.json")) return response(JSON.stringify(metadata()));
    return new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    });
  };
  const started = Date.now();
  const r = await runStartupGate(opts({ fetchImpl, transferTimeoutMs: 50 }));
  assert.equal(r.action, "enter");
  assert.equal(r.notice, NOTICE);
  assert.ok(Date.now() - started < 450, "the transfer deadline is separate from the metadata deadline");
});

test("manual check reports the current version explicitly", async () => {
  const r = await runStartupGate(opts({ currentVersion: "1.10.0", manual: true }));
  assert.equal(r.action, "enter");
  assert.equal(r.current, true);
  assert.equal(r.notice, NOTICE_CURRENT);
});

test("failed apply preserves intact app and enters", async () => {
  const r = await runStartupGate(opts({ applyUpdate: async () => { throw new Error("locked"); } }));
  assert.deepEqual([r.action, r.notice], ["enter", NOTICE]);
});

test("a package recorded as previously failed is not downloaded again", async (t) => {
  let downloads = 0;
  const r = await runStartupGate(opts({
    tempDir: tmpDir(t),
    skipVersion: "1.10.0",
    fetchImpl: async (url) => {
      if (url.includes("latest.json")) return response(JSON.stringify(metadata()));
      downloads += 1;
      throw new Error("must not download a package that already failed");
    },
  }));
  assert.equal(r.action, "enter");
  assert.equal(r.reason, "install-previously-failed");
  assert.equal(r.version, "1.10.0");
  assert.match(r.notice, /1\.10\.0 上次安装未成功/);
  assert.equal(downloads, 0);
});

test("a newer version than the failed one is still downloaded and installed", async (t) => {
  const r = await runStartupGate(opts({
    tempDir: tmpDir(t),
    skipVersion: "1.9.9",
    applyUpdate: async ({ filePath }) => {
      fs.rmSync(filePath, { force: true });
      return { restart: true };
    },
  }));
  assert.equal(r.action, "restart");
  assert.equal(r.version, "1.10.0");
});
