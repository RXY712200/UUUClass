// Local end-to-end verification of the real update gate: local HTTPS feed,
// signed disposable manifest, real artifact file, streaming + SHA-512, mirror
// fallback and bounded deadlines. Injecting applyUpdate keeps this to the
// gate's own contract; the installer spawn is verified separately on CI.
"use strict";
const { spawn, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { runStartupGate } = require("./update-gate.cjs");

const arg = (name, fallback) => {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const dir = path.resolve(arg("dir", fs.mkdtempSync(path.join(os.tmpdir(), "uuu-gate-e2e-"))));
const certPath = arg("cert", path.join(dir, "cert.pem"));
const keyPath = arg("key", path.join(dir, "key.pem"));
const useHttp = process.argv.includes("--http");
if (!useHttp && (!fs.existsSync(certPath) || !fs.existsSync(keyPath))) throw new Error("cert/key missing");

const artifact = crypto.randomBytes(2 * 1024 * 1024);
fs.writeFileSync(path.join(dir, "artifact.bin"), artifact);
const publicKeyPath = path.join(dir, "public.pem");
const manifestPath = path.join(dir, "latest.json");
const port = Number(arg("port", String(19000 + Math.floor(Math.random() * 500))));
const made = spawnSync(process.execPath, [
  "packaging/windows/make-test-manifest.cjs",
  "--artifact", path.join(dir, "artifact.bin"),
  "--version", "0.1.1",
  "--role", "teacher",
  "--url", `${useHttp ? "http" : "https"}://127.0.0.1:${port}/artifact.bin`,
  "--mirror", `https://127.0.0.1:${port}/missing.bin`,
  "--out", manifestPath,
  "--public-key-out", publicKeyPath,
  "--private-key", keyPath,
], { encoding: "utf8" });
if (made.status !== 0) throw new Error(made.stderr || "manifest failed");

const serverArgs = ["packaging/windows/update-feed-server.cjs", "--dir", dir, "--port", String(port)];
if (!useHttp) serverArgs.push("--cert", certPath, "--key", keyPath);
const server = spawn(process.execPath, serverArgs, { stdio: ["ignore", "pipe", "inherit"] });

(async () => {
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("READY")) resolve();
    });
    server.once("exit", (code) => reject(new Error("server exited " + code)));
    setTimeout(() => reject(new Error("server start timeout")), 5000);
  });
  let applied = null;
  const started = Date.now();
  const result = await runStartupGate({
    currentVersion: "0.1.0",
    role: "teacher",
    arch: "x64",
    metadataUrl: `${useHttp ? "http" : "https"}://127.0.0.1:${port}/latest.json`,
    allowInsecureHttp: useHttp,
    allowedHosts: ["127.0.0.1"],
    trustedPublicKeyPem: fs.readFileSync(publicKeyPath, "utf8"),
    metadataTimeoutMs: 3000,
    transferTimeoutMs: 30000,
    maxMirrors: 3,
    tempDir: dir,
    applyUpdate: async ({ filePath, manifest }) => {
      const bytes = fs.readFileSync(filePath);
      applied = {
        size: bytes.length,
        sha512: crypto.createHash("sha512").update(bytes).digest("base64"),
        manifestSha512: manifest.sha512,
        matches: bytes.equals(artifact),
      };
      fs.rmSync(filePath, { force: true });
      return { restart: false };
    },
  });
  const elapsed = Date.now() - started;
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(JSON.stringify({ result, applied, elapsed, port }, null, 2));
  if (result.action !== "enter" || !result.updated) process.exit(1);
  if (!applied || !applied.matches || applied.sha512 !== applied.manifestSha512) process.exit(2);
  if (elapsed > 20000) process.exit(3);
  console.log("GATE_E2E_OK");
})().catch((error) => {
  console.error(error);
  server.kill();
  process.exit(1);
});
