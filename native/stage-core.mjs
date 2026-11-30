// Stages the authoritative portable modules into native/core/app so the native
// client ships one reproducible copy of the classroom semantics instead of a
// divergent fork. The staged tree is build output and is not committed.
//
// Usage: node native/stage-core.mjs [--check]
//   --check  verify the staged tree matches the manifest without writing.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const target = path.join(here, "core", "app");

// Every entry keeps its repository-relative path so module-relative imports
// (integration/*.mjs -> ../modules/classroom-transport/src/transport.mjs) keep
// working inside the installed product.
export const SOURCE_FILES = [
  "domain.cjs",
  "gateway.cjs",
  "diagnostics.cjs",
  "maintenance.cjs",
  "statistics.cjs",
  "local-source.cjs",
  "review.cjs",
  "roster-import.cjs",
  "material-cache.cjs",
  "server-profiles.cjs",
  "update-hooks.cjs",
  "preview.js",
  "css-policy.cjs",
  "local-document.cjs",
  "classroom-zip.cjs",
  "maintenance-ipc.cjs",
  "server-profile-ipc.cjs",
  "student-maintenance-ipc.cjs",
  "integration/authority.mjs",
  "integration/teacher-host.mjs",
  "integration/student-client.mjs",
  "integration/join-bundle.mjs",
  "modules/classroom-transport/src/transport.mjs",
  "deployment/business-relay/frp-lifecycle.cjs",
  "packaging/windows/update-gate.cjs",
  "packaging/windows/version-pointer.cjs",
  "packaging/windows/atomgit-resolver.cjs",
  // Classroom media: the portable control plane and the native capture/playback
  // module it drives. Staged verbatim so the native client runs the same code.
  "integration/media/coordinator.mjs",
  "integration/media/server-link.mjs",
  "integration/media/formal-client-runtime.mjs",
  "integration/media/windows-host.mjs",
  "integration/media/embedded-surface.mjs",
  "integration/media/live-receiver.mjs",
  "integration/media/live-grants.mjs",
  "modules/local-screen-media/src/electron-adapter.mjs",
  "modules/local-screen-media/src/source.mjs",
  "modules/local-screen-media/src/settings.mjs",
  "modules/local-screen-media/src/protocol.mjs",
  "modules/local-screen-media/src/process.mjs",
  "modules/local-screen-media/src/runtime.mjs",
  "modules/local-screen-media/src/receiver.mjs",
  "modules/local-screen-media/src/player.mjs",
  "modules/local-screen-media/src/rtc-bridge.mjs",
  "modules/local-screen-media/src/rtc-ipc.mjs",
  "modules/local-screen-media/src/s3-adapter.mjs",
];

// Runtime dependencies of the staged files; the rest of the production install
// is development-only tooling and must not be shipped.
export const RUNTIME_PACKAGES = [
  "exceljs",
  "parse5",
  "entities",
  "jszip",
  "socket.io-client",
  "socket.io",
];

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function copyPackage(name) {
  const from = path.join(repo, "node_modules", name);
  const to = path.join(target, "node_modules", name);
  if (!fs.existsSync(from)) throw new Error(`missing production dependency: ${name}`);
  fs.cpSync(from, to, { recursive: true, dereference: true });
}

export function stage({ check = false } = {}) {
  if (!check) fs.rmSync(target, { recursive: true, force: true });
  const manifest = [];
  for (const relative of SOURCE_FILES) {
    const from = path.join(repo, relative);
    if (!fs.existsSync(from)) throw new Error(`missing staged source: ${relative}`);
    const to = path.join(target, relative);
    const hash = sha256(from);
    manifest.push({ path: relative, sha256: hash, bytes: fs.statSync(from).size });
    if (!check) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
  for (const name of RUNTIME_PACKAGES) {
    const packageJson = path.join(repo, "node_modules", name, "package.json");
    if (!fs.existsSync(packageJson)) {
      throw new Error(`missing production dependency: ${name} (run npm ci --omit=dev)`);
    }
    if (!check) copyPackage(name);
  }
  const record = {
    schema: "uuuclass.native-core-stage/1",
    sourceRoot: "repository root",
    stagedRoot: "native/core/app",
    dependencies: RUNTIME_PACKAGES,
    files: manifest,
  };
  if (!check) {
    fs.writeFileSync(
      path.join(here, "core", "stage-manifest.json"),
      JSON.stringify(record, null, 2) + "\n",
    );
  }
  return record;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const record = stage({ check: process.argv.includes("--check") });
  console.log(
    `${process.argv.includes("--check") ? "verified" : "staged"} ${record.files.length} modules, ` +
      `${record.dependencies.length} dependency packages`,
  );
}
