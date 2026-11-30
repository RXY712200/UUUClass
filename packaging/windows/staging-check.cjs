"use strict";
// Verify the staged application closure produced by stage-app.cjs.
// Run after staging (build-installer.ps1 -StageOnly or stage-app.cjs).
const fs = require("node:fs");
const path = require("node:path");
const {
  loadLayout,
  loadContract,
  readApproval,
  scanRequires,
  checkContract,
  checkPayload,
  checkDiscoveryContract,
  excludedName,
  isVendorRuntimePath,
} = require("./runtime-preflight.cjs");

const app = path.resolve(__dirname, "app");
const repoRoot = path.resolve(__dirname, "../..");
const role = process.env.UUUCLASS_ROLE || "teacher";
const version = process.env.UUUCLASS_VERSION || "";
const layout = loadLayout();
const mode = process.env[layout.modeEnv] || "candidate";
const final = process.env[layout.finalEnv] === "1";
const approval = readApproval(__dirname, layout);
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
      else if (excludedName(entry.name, layout) && !isVendorRuntimePath(relative, layout))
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

// Native media payload. A README-only placeholder (no runtime source staged) is
// an intentional development state and must not fail ordinary staging. A public
// final build is the generic software product: it needs the lawful local media
// payload, not vendor RTC. An operator build is the operational runtime: it
// needs the complete RTC pack under a matching recorded entitlement.
const payloadDir = path.join(__dirname, layout.stagedDir);
const payload = fs.existsSync(payloadDir)
  ? checkPayload(payloadDir, layout, { approval, mode })
  : {
      present: false,
      problems: [],
      media: { claim: "none" },
      rtc: { claim: "none" },
    };
problems.push(...(payload.problems || []));
const mediaStaged = payload.present && payload.media.encodeDecode;
const rtcStaged = payload.present && payload.rtc.present;
if (mode === "operator" && !rtcStaged)
  problems.push("operator build requires the complete RTC runtime payload");
if (final && mode === "public" && !mediaStaged)
  problems.push("final public build requires the lawful local media payload");
if (final && mode === "candidate") problems.push("candidate build cannot be marked final");
if (final) problems.push(...checkDiscoveryContract(app, layout).problems);
const claim = problems.length
  ? "none"
  : rtcStaged
    ? payload.rtc.claim
    : mediaStaged
      ? "local-encode-decode"
      : "none";

if (problems.length) {
  console.error("staging closure failed:\n" + problems.join("\n"));
  process.exit(1);
}
console.log(
  JSON.stringify({
    ok: true,
    role,
    version,
    mode,
    final,
    claim,
    files: fs.readdirSync(app).length,
    modulesScanned: closure.scanned.length,
    integration: {
      staged: contract.staged.map((entry) => entry.source),
      pending: contract.pending.map((entry) => entry.source),
    },
    media: { staged: mediaStaged, claim: payload.media.claim },
    rtc: { staged: rtcStaged, claim: payload.rtc.claim, approval: approval ? approval.mode : null },
    generic: { ready: mediaStaged && !problems.length, media: payload.media.claim },
    operational: { ready: rtcStaged && !problems.length, rtc: payload.rtc.claim },
  }),
);
