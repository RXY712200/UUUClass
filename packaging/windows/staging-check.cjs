"use strict";
// Verify the staged application closure produced by stage-app.cjs.
// Run after staging (build-installer.ps1 -StageOnly or stage-app.cjs).
const fs = require("node:fs");
const path = require("node:path");

const app = path.resolve(__dirname, "app");
const role = process.env.UUUCLASS_ROLE || "teacher";
const version = process.env.UUUCLASS_VERSION || "";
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
  "media-ui.js",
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
  "integration/media/app-main.mjs",
  "integration/media/server-link.mjs",
  "modules/classroom-transport/src/transport.mjs",
  "modules/local-screen-media/src",
  "deployment/business-relay/frp-lifecycle.cjs",
  "MEDIA-RUNTIME.txt",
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
// provider secret may be staged.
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
      if (entry.isDirectory()) stack.push(full);
      else if (forbidden(entry.name))
        problems.push("private deployment file staged: " + path.relative(app, full));
    }
  }
}
if (problems.length) {
  console.error("staging closure failed:\n" + problems.join("\n"));
  process.exit(1);
}
console.log(
  JSON.stringify({
    ok: true,
    role,
    version,
    files: fs.readdirSync(app).length,
  }),
);
