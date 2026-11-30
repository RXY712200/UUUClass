"use strict";
// Focused verification of the §208 D3 runtime/staging closure mechanisms.
// Uses only local files and the reviewed candidate payload; no network, no SDK,
// no installer, no real RTC.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repo = process.argv[2];
if (!repo) throw new Error("usage: verify-runtime.cjs <repo root>");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-runtime-verify-"));
const results = [];
function step(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail === undefined ? "" : detail });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
}

const { stageIntegration, stageApplication } = require(path.join(repo, "build-demo.cjs"));
const preflight = require(path.join(repo, "packaging/windows/runtime-preflight.cjs"));
const contract = preflight.loadContract(path.join(repo, "packaging/windows"));
const layout = preflight.loadLayout(path.join(repo, "packaging/windows"));

// 1. A donor file that exists in the tree is staged automatically.
step("integration: present donor file is staged", () => {
  const root = path.join(scratch, "donor-root");
  const app = path.join(scratch, "app-staged");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(root, "student-maintenance-ipc.cjs"), "module.exports = {};\n");
  const report = stageIntegration(app, { root, final: false });
  assert.equal(report.staged.length, 1);
  assert.equal(report.staged[0].source, "student-maintenance-ipc.cjs");
  assert.equal(report.pending.length, contract.integration.length - 1);
  assert.ok(fs.existsSync(path.join(app, "student-maintenance-ipc.cjs")));
  return report.staged[0].owner + " staged, " + report.pending.map((e) => e.source).join(",") + " pending";
});

// 2. A final build refuses to stage without every required donor file.
step("integration: final build refuses missing donor files", () => {
  const root = path.join(scratch, "donor-root");
  const app = path.join(scratch, "app-final");
  fs.mkdirSync(app, { recursive: true });
  assert.throws(() => stageIntegration(app, { root, final: true }), /final staging requires donor files/);
  return "threw as required";
});

// 3. A donor file present in the tree but missing from the staged app is a hard
//    problem (the silent-omission guard).
step("integration: present-but-unstaged donor file is a problem", () => {
  const root = path.join(scratch, "donor-root");
  const app = path.join(scratch, "app-unstaged");
  fs.mkdirSync(app, { recursive: true });
  const report = preflight.checkContract(root, app, contract, { final: false });
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0], /donor file present but not staged: student-maintenance-ipc\.cjs/);
  return report.problems[0];
});

// 4. The packaged entry's relative-require closure is checked for real.
step("staging: missing required app module is detected", () => {
  const app = path.join(scratch, "app-requires");
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, "main.original.cjs"), 'require("./domain.cjs");\nrequire("./preview.js");\n');
  fs.writeFileSync(path.join(app, "preview.js"), "module.exports = {};\n");
  fs.writeFileSync(path.join(app, "entry.cjs"), 'require("./main.original.cjs");\n');
  const scan = preflight.scanRequires(app, ["main.original.cjs", "entry.cjs"]);
  assert.equal(scan.missing.length, 1);
  assert.equal(scan.missing[0].expected, "domain.cjs");
  fs.writeFileSync(path.join(app, "domain.cjs"), "module.exports = {};\n");
  assert.equal(preflight.scanRequires(app, ["main.original.cjs", "entry.cjs"]).missing.length, 0);
  return "detected domain.cjs, clean after restore";
});

// 5. D2 adapter/manifest pairing is reconciled, not duplicated.
step("staging: D2 runtime-assets adapter requires its JSON", () => {
  const app = path.join(scratch, "app-d2");
  fs.mkdirSync(path.join(app, "integration", "media"), { recursive: true });
  fs.writeFileSync(path.join(app, "integration", "media", "runtime-assets.mjs"), "export const x = 1;\n");
  const report = preflight.checkServerRuntimeContract(app, path.join(scratch, "empty-repo"), layout);
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0], /without modules\/server-media\/runtime-assets\.json/);
  return report.problems[0];
});

// 6. D2's manifest agrees with the packaging payload layout when it is present.
step("staging: D2 required assets are covered by the packaging layout", () => {
  const root = path.join(scratch, "repo-with-d2");
  fs.mkdirSync(path.join(root, "modules", "server-media"), { recursive: true });
  const json = {
    windows: {
      root: layout.installedRoot,
      required: ["ffmpeg/bin/ffmpeg.exe", "native/surface.exe", "native/rtc-receiver.exe", "runtime-manifest.json"],
      rights: "FFmpeg LGPL source/notices required; SDK-linked receiver excluded until vendor redistribution approval.",
    },
  };
  fs.writeFileSync(path.join(root, "modules", "server-media", "runtime-assets.json"), JSON.stringify(json));
  const app = path.join(scratch, "app-d2b");
  fs.mkdirSync(app, { recursive: true });
  const report = preflight.checkServerRuntimeContract(app, root, layout);
  assert.deepEqual(report.problems, []);
  assert.equal(report.pending, false);
  return "root/required set consistent, no problems";
});

// 7. A conflicting D2 manifest is rejected rather than silently trusted.
step("staging: conflicting D2 runtime root is rejected", () => {
  const root = path.join(scratch, "repo-with-bad-d2");
  fs.mkdirSync(path.join(root, "modules", "server-media"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "modules", "server-media", "runtime-assets.json"),
    JSON.stringify({ windows: { root: "somewhere-else", required: [] } }),
  );
  const report = preflight.checkServerRuntimeContract(path.join(scratch, "app-d2b"), root, layout);
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0], /D2 runtime root mismatch/);
  return report.problems[0];
});

// 9. The full staged-app check (what staging-check.cjs calls) passes on a
//    consistent app and fails when a required module is removed.
step("staging: complete staged app passes, incomplete one fails", () => {
  const app = path.join(scratch, "app-complete");
  const root = path.join(scratch, "repo-clean");
  fs.mkdirSync(path.join(app, "integration", "media"), { recursive: true });
  fs.mkdirSync(path.join(app, "modules", "server-media"), { recursive: true });
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(app, "main.original.cjs"), 'require("./student-maintenance-ipc.cjs");\n');
  fs.writeFileSync(path.join(app, "entry.cjs"), 'require("./main.original.cjs");\n');
  fs.writeFileSync(path.join(app, "student-maintenance-ipc.cjs"), "module.exports = {};\n");
  fs.writeFileSync(path.join(app, "integration", "media", "runtime-assets.mjs"), "export const x = 1;\n");
  fs.writeFileSync(
    path.join(app, "modules", "server-media", "runtime-assets.json"),
    JSON.stringify({ windows: { root: layout.installedRoot, required: ["ffmpeg/bin/ffmpeg.exe"] } }),
  );
  const clean = preflight.checkStagedApp(app, { repoRoot: root, layout, final: false });
  assert.deepEqual(clean.problems, []);
  assert.ok(clean.modulesScanned >= 3);
  fs.rmSync(path.join(app, "student-maintenance-ipc.cjs"));
  const broken = preflight.checkStagedApp(app, { repoRoot: root, layout, final: false });
  assert.equal(broken.problems.length, 1);
  assert.match(broken.problems[0], /staged module missing: student-maintenance-ipc\.cjs/);
  return "clean app accepted, removed module detected";
});

// 10. stageApplication is the canonical closure and still exports its contract.
step("staging: stageApplication remains the canonical entry", () => {
  assert.equal(typeof stageApplication, "function");
  assert.equal(typeof stageIntegration, "function");
  const source = fs.readFileSync(path.join(repo, "build-demo.cjs"), "utf8");
  assert.match(source, /stageIntegration\(application, options\)/);
  assert.match(fs.readFileSync(path.join(repo, "packaging/windows/stage-app.cjs"), "utf8"), /stageApplication\(out\)/);
  return "single closure, integration applied inside it";
});

const failed = results.filter((item) => !item.ok);
console.log(JSON.stringify({ schema: "uuuclass.runtime-closure-verification/1", scratch, results, ok: failed.length === 0 }, null, 2));
fs.rmSync(scratch, { recursive: true, force: true });
process.exit(failed.length ? 1 : 0);
