"use strict";
// Build a disposable signed update manifest for the Windows verification job.
// Test-only key material; never a production feed or release key.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function arg(name, fallback = "") {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const artifactPath = arg("artifact");
const version = arg("version");
const role = arg("role", "teacher");
const arch = arg("arch", "x64");
const url = arg("url");
const mirror = arg("mirror");
const artifactName = arg("artifact-name", "artifact.bin");
const outPath = arg("out", "latest.json");
const publicKeyPath = arg("public-key-out", "test-update-public.pem");
const privateKeyPath = arg("private-key", "");
if (!artifactPath || !version || !url) {
  console.error("usage: make-test-manifest.cjs --artifact <exe> --version <semver> --url <https> [--mirror <https>] [--out latest.json] [--public-key-out file]");
  process.exit(2);
}

let privateKey;
if (privateKeyPath && fs.existsSync(privateKeyPath)) {
  privateKey = crypto.createPrivateKey(fs.readFileSync(privateKeyPath));
} else {
  const pair = crypto.generateKeyPairSync("ed25519");
  privateKey = pair.privateKey;
  if (privateKeyPath) fs.writeFileSync(privateKeyPath, privateKey.export({ type: "pkcs8", format: "pem" }));
}
fs.writeFileSync(
  publicKeyPath,
  crypto.createPublicKey(privateKey).export({ type: "spki", format: "pem" }),
);

const artifact = fs.readFileSync(artifactPath);
const manifest = {
  version,
  role,
  arch,
  url,
  size: artifact.length,
  sha512: crypto.createHash("sha512").update(artifact).digest("base64"),
};
if (mirror) manifest.mirrors = [mirror, url];
const signature = crypto
  .sign(null, Buffer.from(JSON.stringify(manifest), "utf8"), privateKey)
  .toString("base64");
const metadata = {
  version,
  publishedAt: new Date().toISOString(),
  manifest,
  signature,
};
fs.writeFileSync(outPath, JSON.stringify(metadata, null, 2));
fs.writeFileSync(path.join(path.dirname(outPath), artifactName), artifact);
console.log(JSON.stringify({ outPath, size: manifest.size, version }));
