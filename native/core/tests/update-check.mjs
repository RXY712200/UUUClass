// Native update check: the real gate downloads and verifies a signed manifest,
// and the core hands the verified bytes to the installer as an MSI.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const node = process.env.UUUCLASS_NODE || process.execPath;
const coreEntry = path.join(repo, "native", "core", "main.cjs");

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startCore(args) {
  const child = spawn(node, [coreEntry, ...args], { cwd: repo, env: { ...process.env, UUUCLASS_UPDATE_TEST: "1" }, stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let nextId = 1;
  const waiting = new Map();
  const events = [];
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      if (message.id && waiting.has(message.id)) {
        const entry = waiting.get(message.id);
        waiting.delete(message.id);
        if (message.ok) entry.resolve(message.result);
        else entry.reject(new Error(message.error?.message || "core error"));
      } else if (message.event) events.push(message);
    }
  });
  // The core may exit during a call (for example after shutdown); a pipe write must
  // never escape as an unhandled test error.
  child.stdin.on("error", () => {});
  return {
    child,
    events,    ready: new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("core start timeout")), 20000);
      const check = setInterval(() => {
        if (events.some((item) => item.event === "core.ready")) {
          clearInterval(check);
          clearTimeout(timer);
          resolve();
        }
      }, 20);
    }),
    call(op, args = {}, timeout = 60000) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error("timeout: " + op));
        }, timeout);
        waiting.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        try {
          child.stdin.write(JSON.stringify({ id, op, args }) + "\n");
        } catch (error) {
          clearTimeout(timer);
          waiting.delete(id);
          reject(error);
        }
      });
    },
    async close() {
      try {
        await this.call("shutdown", { promptStatistics: false }, 10000);
      } catch {
        /* ignore */
      }
      child.kill();
    },
  };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-native-update-"));
const dataDir = path.join(dir, "data");
fs.mkdirSync(dataDir, { recursive: true });
// A real MSI compound-file signature so the type sniffing exercises the MSI branch.
const artifact = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), crypto.randomBytes(512 * 1024)]);
const artifactPath = path.join(dir, "teacher-0.3.0.msi");
fs.writeFileSync(artifactPath, artifact);
const publicKeyPath = path.join(dir, "public.pem");
const privateKeyPath = path.join(dir, "private.pem");
const manifestPath = path.join(dir, "latest.json");
const port = await freePort();

const made = spawnSync(
  node,
  [
    path.join(repo, "packaging", "windows", "make-test-manifest.cjs"),
    "--artifact", artifactPath,
    "--version", "0.3.0",
    "--role", "teacher",
    "--url", `http://127.0.0.1:${port}/teacher-0.3.0.msi`,
    "--artifact-name", "teacher-0.3.0.msi",
    "--out", manifestPath,
    "--public-key-out", publicKeyPath,
    "--private-key", privateKeyPath,
  ],
  { cwd: repo, encoding: "utf8" },
);
assert.equal(made.status, 0, made.stderr || "manifest generation failed");

const server = spawn(
  node,
  [path.join(repo, "packaging", "windows", "update-feed-server.cjs"), "--dir", dir, "--port", String(port)],
  { cwd: repo, stdio: ["ignore", "pipe", "inherit"] },
);
await new Promise((resolve, reject) => {
  server.stdout.on("data", (chunk) => {
    if (chunk.toString().includes("READY")) resolve();
  });
  server.once("exit", (code) => reject(new Error("feed server exited " + code)));
  setTimeout(() => reject(new Error("feed server start timeout")), 8000);
});

fs.writeFileSync(
  path.join(dataDir, "update.json"),
  JSON.stringify({
    feedUrl: `http://127.0.0.1:${port}/latest.json`,
    publicKeyPem: fs.readFileSync(publicKeyPath, "utf8"),
    allowedHosts: ["127.0.0.1"],
    testMode: true,
  }),
);

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  assert.ok(ok, name + " " + detail);
}

const core = startCore(["--role=teacher", "--data=" + dataDir, "--version=0.2.0", "--transport=off"]);
try {
  await core.ready;
  const result = await core.call("update-check", { manual: true }, 120000);
  check("update channel is configured", result.configured === true, JSON.stringify(result.notice));
  check("verified update is offered", result.action === "restart", JSON.stringify(result));
  check("verified version is reported", result.version === "0.3.0", String(result.version));
  check("installer keeps the MSI suffix", /\.msi$/i.test(result.installer?.path || ""), String(result.installer?.path));
  const bytes = fs.readFileSync(result.installer.path);
  check("downloaded bytes match the signed artifact", bytes.equals(artifact), String(bytes.length));
  const digest = crypto.createHash("sha512").update(bytes).digest("base64");
  check("SHA-512 matches the manifest", digest === result.installer.sha512);

  const second = await core.call("update-check", { manual: false }, 120000);
  check("a second check still reports the verified installer", second.action === "restart", JSON.stringify(second.action));
  const handoff = await core.call("update-installer");
  check("handoff remains bound to signed role/version/hash", handoff.role === "teacher" && handoff.version === "0.3.0" && handoff.sha512 === second.installer.sha512);
  fs.appendFileSync(second.installer.path, "tampered");
  const nativeHandoff = await core.call("update-installer");
  check("native handoff retains the signed hash for its final byte verification", nativeHandoff.sha512 === digest && nativeHandoff.size === artifact.length);
  await core.close();
  fs.rmSync(result.installer.path, { force: true });
} finally {
  server.kill();
  try {
    await core.close();
  } catch {
    /* already stopped */
  }
  const record = {
    at: new Date().toISOString(),
    core: "native/core/tests/update-check.mjs",
    checks,
    passed: checks.every((item) => item.ok),
  };
  fs.mkdirSync(path.join(repo, "native", "evidence"), { recursive: true });
  fs.writeFileSync(path.join(repo, "native", "evidence", "core-update-check.json"), JSON.stringify(record, null, 2));
  console.log(JSON.stringify(record, null, 2));
  fs.rmSync(dir, { recursive: true, force: true });
}
