"use strict";
// AtomGit-only contract: stable naming, redirect policy, redaction, retry.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  attachmentFilename,
  attachmentUrl,
  isAllowedUrl,
  redactUrl,
  fetchWithBoundedRedirects,
  fetchJson,
  downloadArtifact,
} = require("./atomgit-resolver.cjs");

const bytes = Buffer.from("synthetic installer bytes");
const sha512 = crypto.createHash("sha512").update(bytes).digest("base64");

function redirect(location, status = 302) {
  return { status, headers: { get: (name) => (name === "location" ? location : null) } };
}
function body(blob = bytes) {
  return {
    status: 200,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(blob));
        controller.close();
      },
    }),
  };
}

test("release naming and stable URLs are exact and role/version derived", () => {
  assert.equal(
    attachmentFilename({ version: "1.0.0", role: "teacher", kind: "installer" }),
    "UUUCLASS-1.0.0-teacher-x64.exe",
  );
  assert.equal(
    attachmentFilename({ version: "1.0.0", role: "student", kind: "manifest" }),
    "UUUCLASS-1.0.0-student-x64.manifest.json",
  );
  assert.equal(
    attachmentUrl({ version: "1.0.0", role: "teacher", kind: "installer" }),
    "https://api.atomgit.com/api/v5/repos/Phoenix3084/UUUClass/releases/v1.0.0/attach_files/UUUCLASS-1.0.0-teacher-x64.exe/download",
  );
  assert.throws(() => attachmentFilename({ version: "1.0", role: "teacher", kind: "installer" }));
  assert.throws(() => attachmentFilename({ version: "1.0.0", role: "admin", kind: "installer" }));
  assert.equal(
    isAllowedUrl("https://file-cdn.gitcode.com/x?token=abc", ["api.atomgit.com", "file-cdn.gitcode.com"]),
    true,
  );
  assert.equal(isAllowedUrl("http://api.atomgit.com/x", ["api.atomgit.com"]), false);
  assert.equal(isAllowedUrl("https://evil.test/x", ["api.atomgit.com"]), false);
  assert.equal(redactUrl("https://file-cdn.gitcode.com/a/b?token=secret#x"), "https://file-cdn.gitcode.com/a/b");
});

test("redirects are followed only to the exact trusted hosts", async () => {
  const hits = [];
  const fetchImpl = async (url) => {
    hits.push(redactUrl(url));
    if (url === "https://api.atomgit.com/api/v5/x") return redirect("https://file-cdn.gitcode.com/tmp?token=1");
    return body();
  };
  const { finalUrl } = await fetchWithBoundedRedirects({
    url: "https://api.atomgit.com/api/v5/x",
    fetchImpl,
    allowedHosts: ["api.atomgit.com", "file-cdn.gitcode.com"],
  });
  assert.equal(finalUrl, "https://file-cdn.gitcode.com/tmp?token=1");
  assert.deepEqual(hits, ["https://api.atomgit.com/api/v5/x", "https://file-cdn.gitcode.com/tmp"]);

  await assert.rejects(
    fetchWithBoundedRedirects({
      url: "https://api.atomgit.com/x",
      fetchImpl: async () => redirect("https://evil.test/a"),
      allowedHosts: ["api.atomgit.com", "file-cdn.gitcode.com"],
    }),
    /origin not allowed/,
  );
  await assert.rejects(
    fetchWithBoundedRedirects({
      url: "https://api.atomgit.com/x",
      fetchImpl: async () => redirect("http://file-cdn.gitcode.com/a"),
      allowedHosts: ["api.atomgit.com", "file-cdn.gitcode.com"],
    }),
    /origin not allowed/,
  );
});

test("download verifies size/hash, retries the stable endpoint, and bounds progress", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-atomgit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, "a.exe");
  let attempts = 0;
  const progress = [];
  const fetchImpl = async () => {
    attempts += 1;
    if (attempts === 1) return { status: 500 };
    return body();
  };
  const result = await downloadArtifact({
    url: "https://api.atomgit.com/api/v5/releases/v1.0.0/attach_files/UUUCLASS-1.0.0-teacher-x64.exe/download",
    fetchImpl,
    allowedHosts: ["api.atomgit.com", "file-cdn.gitcode.com"],
    expected: { size: bytes.length, sha512 },
    targetPath: target,
    retries: 2,
    onProgress: (value) => progress.push(value),
  });
  assert.equal(result.size, bytes.length);
  assert.deepEqual(fs.readFileSync(target), bytes);
  assert.equal(attempts, 2);
  assert.ok(progress.length >= 1);

  await assert.rejects(
    downloadArtifact({
      url: "https://api.atomgit.com/x",
      fetchImpl: async () => body(Buffer.from("tampered")),
      allowedHosts: ["api.atomgit.com"],
      expected: { size: bytes.length, sha512 },
      targetPath: target,
      retries: 1,
    }),
    /size mismatch|hash mismatch/,
  );
});


test("stalled bodies and oversize streams are aborted within the deadline", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-stall-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stalled = new ReadableStream({ start() {} });
  await assert.rejects(
    downloadArtifact({
      url: "https://api.atomgit.com/stall",
      fetchImpl: async () => ({ status: 200, body: stalled }),
      allowedHosts: ["api.atomgit.com"],
      expected: { size: bytes.length, sha512 },
      targetPath: path.join(dir, "stall.exe"),
      timeoutMs: 150,
      overallTimeoutMs: 300,
      retries: 1,
    }),
    /deadline|aborted|size mismatch/,
  );
  assert.equal(fs.existsSync(path.join(dir, "stall.exe")), false, "partial file removed");

  const huge = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(68 * 1024));
      controller.close();
    },
  });
  await assert.rejects(
    fetchJson({
      url: "https://api.atomgit.com/huge",
      fetchImpl: async () => ({ status: 200, body: huge }),
      allowedHosts: ["api.atomgit.com"],
      maxBytes: 64 * 1024,
    }),
    /oversize/,
  );
  assert.equal(isAllowedUrl("https://api.atomgit.com:8443/x", ["api.atomgit.com"]), false);
});
