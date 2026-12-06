"use strict";
// Verify the staged application closure produced by stage-app.cjs.
// Run after staging (build-installer.ps1 -StageOnly or stage-app.cjs).
const fs = require("node:fs");
const path = require("node:path");
function scanRequires(appDir, entryFiles) {
  const missing = [];
  const scanned = new Set();
  const queue = entryFiles.filter((file) => fs.existsSync(path.join(appDir, file)));
  while (queue.length) {
    const relative = queue.pop();
    if (scanned.has(relative)) continue;
    scanned.add(relative);
    const source = fs
      .readFileSync(path.join(appDir, relative), "utf8")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const match of source.matchAll(/require\("(\.[^"]+)"\)/g)) {
      const target = path
        .normalize(path.join(path.dirname(relative), match[1]))
        .split(path.sep)
        .join("/");
      if (!fs.existsSync(path.join(appDir, target))) {
        missing.push({ from: relative, require: match[1], expected: target });
        continue;
      }
      if (/\.(cjs|js|mjs)$/.test(target)) queue.push(target);
    }
  }
  return { scanned: [...scanned], missing };
}

function checkContract(repoRoot, appDir, contract, { final = false } = {}) {
  const staged = [];
  const pending = [];
  const problems = [];
  for (const entry of contract.integration || contract.entries || []) {
    const source = path.join(repoRoot, entry.source);
    const destination = path.join(appDir, entry.destination);
    if (fs.existsSync(source)) {
      if (fs.existsSync(destination)) staged.push(entry);
      else
        problems.push(
          "donor file present but not staged: " + entry.source + " (owner " + entry.owner + ")",
        );
    } else if (final && entry.required) {
      problems.push(
        "final build requires donor file: " + entry.source + " (owner " + entry.owner + ")",
      );
    } else {
      pending.push(entry);
    }
  }
  return { staged, pending, problems };
}


const loadContract = () => require("./staging-contract.json");

const app = path.resolve(__dirname, "app");
const repoRoot = path.resolve(__dirname, "../..");
const role = process.env.UUUCLASS_ROLE || "teacher";
const version = process.env.UUUCLASS_VERSION || "";
const final = process.env.UUUCLASS_FINAL_BUILD === "1";
const problems = [];
const requireFile = (relative) => {
  if (!fs.existsSync(path.join(app, relative))) problems.push("missing " + relative);
};

for (const file of [
  "main.original.cjs",
  "entry.cjs",
  "update-gate.cjs",
  "update-actions.cjs",
  "update-handoff.cjs",
  "update-lifecycle.cjs",
  "update-state.cjs",
  "update-window.cjs",
  "update-window.html",
  "update-window-preload.cjs",
  "version-pointer.cjs",
  "atomgit-resolver.cjs",
  "preload.cjs",
  "index.html",
  "desktop.css",
  "ui.js",
  "preview.js",
  "css-policy.cjs",
  "diagnostics.cjs",
  "material-cache.cjs",
  "window-policy-client.js",
  "statistics.cjs",
  "local-source.cjs",
  "local-document.cjs",
  "maintenance.cjs",
  "maintenance-ipc.cjs",
  "maintenance-payload.js",
  "version.txt",
  "update-config.json",
  "package.json",
  "notices/DEPENDENCIES.json",
  "notices/Electron-LICENSE.txt",
  "node_modules/codemirror/lib/codemirror.js",
  "integration/authority.mjs",
  "integration/teacher-host.mjs",
  "integration/student-client.mjs",
  "integration/join-bundle.mjs",
  "modules/classroom-transport/src/transport.mjs",
  "deployment/business-relay/frp-lifecycle.cjs",
])
  requireFile(file);

const pkgPath = path.join(app, "package.json");
if (fs.existsSync(pkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  if (pkg.main !== "entry.cjs") problems.push("package.json main is not entry.cjs");
  if (pkg.role !== role) problems.push("package.json role mismatch: " + pkg.role);
  if (version && pkg.version !== version)
    problems.push("package.json version mismatch: " + pkg.version);
  if (!pkg.dependencies || !pkg.dependencies.codemirror)
    problems.push("package.json lost production dependencies");
}
if (version) {
  const staged = fs
    .readFileSync(path.join(app, "version.txt"), "utf8")
    .trim();
  if (staged !== version) problems.push("version.txt mismatch: " + staged);
}
// Generic artifact: no private classroom deployment data, operator profile or
// provider secret may be staged. Vendor RTC assets are handled by the payload
// check below, not by this name filter.
const forbiddenNames = [
  "server-profiles.json",
  "update-config.local.json",
  "operator.uuuconfig",
  "token-issuer-references.json",
];
const forbidden = (name) =>
  name.endsWith(".uuuconfig") ||
  name.startsWith("appkey-") ||
  forbiddenNames.includes(name);
{
  const stack = [app];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const relative = path.relative(app, full).split(path.sep).join("/");
      if (entry.isDirectory()) stack.push(full);
      else if (forbidden(entry.name))
        problems.push("private deployment file staged: " + relative);
      else if (/^(frpc|frps)\.(exe|toml)$/i.test(entry.name) || /\.(pfx|p12)$/i.test(entry.name))
        problems.push("excluded vendor/private file staged: " + relative);
    }
  }
}
// Every local module the packaged entry can reach must exist in the staging
// closure; this catches a donor module that was added to the product source but
// not to the shared staging contract.
const closure = scanRequires(app, ["main.original.cjs", "entry.cjs"]);
for (const item of closure.missing)
  problems.push("staged module missing: " + item.expected + " (required by " + item.from + ")");
// Integration-time donor files that already exist in the shared tree must be
// staged; a final build additionally requires them to exist.
const contract = checkContract(repoRoot, app, loadContract(), { final });
problems.push(...contract.problems);

if (problems.length) {
  console.error("staging closure failed:\n" + problems.join("\n"));
  process.exit(1);
}
console.log(
  JSON.stringify({
    ok: true,
    role,
    version,
    final,
    files: fs.readdirSync(app).length,
    modulesScanned: closure.scanned.length,
    integration: {
      staged: contract.staged.map((entry) => entry.source),
      pending: contract.pending.map((entry) => entry.source),
    },
  }),
);
