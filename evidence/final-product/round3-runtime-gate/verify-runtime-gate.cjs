"use strict";
// Focused verification of the corrected §211/§215/§216 Windows RTC packaging gate.
// Uses the real local SDK runtime DLLs and the real SDK-linked receiver build;
// nothing is executed, downloaded, activated or published. Vendor binaries only
// ever land in an OS temp directory.
//
//   node evidence/final-product/round3-runtime-gate/verify-runtime-gate.cjs <repo root>
//
// Optional environment overrides (defaults match this host's inspected assets):
//   UUU_SDK_BIN, UUU_RECEIVER, UUU_LGPL_PAYLOAD, UUU_FRP_DIR
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repo = process.argv[2];
if (!repo) throw new Error("usage: verify-runtime-gate.cjs <repo root>");
const pkgDir = path.join(repo, "packaging/windows");
const sdkBin =
  process.env.UUU_SDK_BIN ||
  "D:\\Ddoc\\deepseek-harness\\default-workspace\\sdk-cache\\volcengine-rtc\\VolcEngineRTC_Windows_3.60.107.2100_x64\\VolcEngineRTC_Windows_3.60.107.2100\\VolcEngineRTC\\bin\\x64";
const receiver =
  process.env.UUU_RECEIVER ||
  "C:\\Users\\rxy71\\Documents\\Codex\\2026-11-28\\files-pasted-by-the-user-uuuclass\\work\\UUUClass-local-screen-media\\modules\\local-screen-media\\.local\\receiver\\rtc-receiver.exe";
const lgplPayload =
  process.env.UUU_LGPL_PAYLOAD ||
  "C:\\Users\\rxy71\\Documents\\Codex\\2026-11-28\\files-pasted-by-the-user-uuuclass\\work\\UUUClass-local-screen-media\\modules\\local-screen-media\\.local\\media-runtime-candidate";
const frpDir =
  process.env.UUU_FRP_DIR ||
  "D:\\Ddoc\\deepseek-harness\\default-workspace\\UUUClass-business-relay\\.local\\frp\\frp_0.72.0_windows_amd64";

for (const [name, value] of Object.entries({ sdkBin, receiver, lgplPayload, frpDir }))
  if (!fs.existsSync(value)) throw new Error("missing local asset " + name + ": " + value);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-rtc-gate-"));
const workPkg = path.join(scratch, "pkg");
fs.mkdirSync(workPkg, { recursive: true });
for (const file of [
  "runtime-layout.json",
  "runtime-preflight.cjs",
  "runtime-pack.cjs",
  "pe-check.cjs",
  "staging-contract.json",
])
  fs.copyFileSync(path.join(pkgDir, file), path.join(workPkg, file));

const preflight = require(path.join(workPkg, "runtime-preflight.cjs"));
const layout = preflight.loadLayout(workPkg);
const { inspectPe } = require(path.join(workPkg, "pe-check.cjs"));

const operatorRecord = {
  mode: "operator-private",
  operator: "Verification Operator",
  agreementReference: "TEST-AGREEMENT-ONLY",
  scope: "private deployment to the operator's own machines",
  approvedBy: "verification",
  at: new Date().toISOString(),
};
const publicRecord = {
  ...operatorRecord,
  mode: "public-approved",
  scope: "public redistribution under written agreement",
};
function writeRecord(record) {
  fs.writeFileSync(
    path.join(workPkg, "vendor-approval.json"),
    JSON.stringify({ schema: "uuuclass.windows-vendor-approval/2", volcengineRtc: record }, null, 2),
  );
}

// Minimal but structurally valid generic app/repo for the final-gate checks.
function buildGenericApp() {
  const app = path.join(scratch, "generic-app");
  const repoRoot = path.join(scratch, "generic-repo");
  fs.mkdirSync(path.join(app, "integration", "media"), { recursive: true });
  fs.mkdirSync(path.join(app, "modules", "server-media"), { recursive: true });
  fs.mkdirSync(path.join(app, "modules", "local-screen-media", "src"), { recursive: true });
  fs.mkdirSync(path.join(repoRoot, "integration", "media"), { recursive: true });
  fs.mkdirSync(path.join(repoRoot, "modules", "server-media"), { recursive: true });
  const donor = "module.exports = {};\n";
  const files = {
    "main.original.cjs": 'require("./student-maintenance-ipc.cjs");\n',
    "entry.cjs": 'require("./main.original.cjs");\n',
    "student-maintenance-ipc.cjs": donor,
    "integration/media/runtime-assets.mjs": "export const adapter = 1;\n",
    "modules/server-media/runtime-assets.json": JSON.stringify({ windows: { root: "media-runtime", required: [] } }),
    "modules/local-screen-media/src/runtime.mjs": "export const root = 'media-runtime';\n",
    "MEDIA-RUNTIME.txt":
      "Generic build. Native media payload staged at resources/media-runtime. RTC receive requires an operator-provisioned runtime; see packaging/windows/RUNTIME.md.\n",
  };
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(app, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  for (const relative of ["student-maintenance-ipc.cjs", "integration/media/runtime-assets.mjs", "modules/server-media/runtime-assets.json"]) {
    const target = path.join(repoRoot, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, files[relative]);
  }
  return { app, repoRoot };
}

const placeholder = path.join(scratch, "placeholder");
fs.mkdirSync(placeholder, { recursive: true });
fs.writeFileSync(path.join(placeholder, "README.txt"), "No native media runtime is included.\n");
const emptyRuntime = path.join(scratch, "no-runtime");

const results = [];
function step(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail === undefined ? "" : detail });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
}
function runGate(argv) {
  return preflight.run(argv);
}

// 1. Real binaries: architecture and vendor import evidence.
step("real receiver and SDK DLL are x64 and SDK-linked", () => {
  const pe = inspectPe(receiver);
  assert.equal(pe.machine, "x64");
  const imports = [...pe.imports, ...pe.delayImports];
  assert.ok(imports.includes("volcenginertc.dll"), "receiver must import VolcEngineRTC.dll");
  assert.equal(inspectPe(path.join(sdkBin, "VolcEngineRTC.dll")).machine, "x64");
  return "imports " + pe.imports.join(",") + " / delay " + pe.delayImports.join(",");
});

// 2. Generic LGPL payload is a complete generic claim.
step("generic payload claims local-encode-decode only", () => {
  const report = preflight.checkPayload(lgplPayload, layout, { approval: null, mode: "candidate" });
  assert.deepEqual(report.problems, []);
  assert.equal(report.claim, "local-encode-decode");
  assert.equal(report.genericReady, true);
  assert.equal(report.rtc.present, false);
  return report.claim + ", " + report.files + " files";
});

// 3. README-only placeholder is an intentional no-payload state, not an error.
step("README-only placeholder payload does not fail staging", () => {
  const report = preflight.checkPayload(placeholder, layout, { approval: null, mode: "candidate" });
  assert.equal(report.ok, true);
  assert.equal(report.present, false);
  assert.equal(report.placeholder, true);
  assert.deepEqual(report.problems, []);
  return "ok, present=false, no errors";
});

// 4. Build the operator pack from the real SDK + real receiver.
let packRoot = "";
step("operator pack builds from the operator SDK and the real receiver", () => {
  writeRecord(operatorRecord);
  packRoot = path.join(scratch, "operator-pack");
  const run = spawnSync(
    process.execPath,
    [
      path.join(workPkg, "runtime-pack.cjs"),
      "--base", lgplPayload,
      "--sdk-dir", sdkBin,
      "--receiver", receiver,
      "--sdk-version", "3.60.107.2100",
      "--operator", operatorRecord.operator,
      "--agreement", operatorRecord.agreementReference,
      "--out", packRoot,
    ],
    { cwd: workPkg, encoding: "utf8" },
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const payload = path.join(packRoot, "media-runtime");
  for (const relative of ["native/rtc-receiver.exe", "sdk/VolcEngineRTC.dll", "runtime-rtc-manifest.json", "RTC-RUNTIME-NOTICE.txt"])
    assert.ok(fs.existsSync(path.join(payload, relative)), relative);
  const manifest = JSON.parse(fs.readFileSync(path.join(payload, "runtime-rtc-manifest.json"), "utf8"));
  assert.equal(manifest.distribution, "operator-private");
  assert.equal(manifest.files.length, 13);
  return manifest.files.length + " RTC files + base payload, " + manifest.distribution;
});

// 5. Operator pack passes under its own record; an unrelated public record is
//    rejected because the pack identity does not match.
step("operator pack matches its record and rejects an unrelated public record", () => {
  const ok = preflight.checkPayload(packRoot, layout, { approval: operatorRecord, mode: "operator" });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.claim, "complete-rtc-operator");
  assert.equal(ok.operationalReady, true);
  const mismatched = preflight.checkPayload(packRoot, layout, { approval: publicRecord, mode: "public" });
  assert.equal(mismatched.ok, false);
  assert.ok(mismatched.problems.some((line) => /distribution mismatch/.test(line)));
  assert.ok(mismatched.problems.some((line) => /approval mode mismatch/.test(line)));
  const changedAgreement = preflight.checkPayload(packRoot, layout, {
    approval: { ...operatorRecord, agreementReference: "DIFFERENT-AGREEMENT" },
    mode: "operator",
  });
  assert.equal(changedAgreement.ok, false);
  assert.ok(changedAgreement.problems.some((line) => /agreement reference does not match/.test(line)));
  return "identity enforced (mode, distribution, agreement)";
});

// 6. Vendor assets are refused outside a matching recorded scope.
step("vendor pack is refused in candidate and unapproved public modes", () => {
  const candidate = preflight.checkPayload(packRoot, layout, { approval: operatorRecord, mode: "candidate" });
  assert.equal(candidate.ok, false);
  assert.ok(candidate.problems.some((line) => /candidate build must not include/.test(line)));
  const publicNoRecord = preflight.checkPayload(packRoot, layout, { approval: operatorRecord, mode: "public" });
  assert.equal(publicNoRecord.ok, false);
  assert.ok(publicNoRecord.problems.some((line) => /public build with vendor assets requires a public-approved record/.test(line)));
  return "refused";
});

// 7. Pack integrity: missing DLL and tampered hash.
step("incomplete and tampered packs are rejected", () => {
  const missing = path.join(packRoot, "media-runtime/sdk/pthreadVC2.dll");
  const parked = missing + ".parked";
  fs.renameSync(missing, parked);
  try {
    const report = preflight.checkPayload(packRoot, layout, { approval: operatorRecord, mode: "operator" });
    assert.equal(report.ok, false);
    assert.ok(report.problems.some((line) => /incomplete RTC runtime/.test(line)));
  } finally {
    fs.renameSync(parked, missing);
  }
  const target = path.join(packRoot, "media-runtime/sdk/pthreadVC2.dll");
  const original = fs.readFileSync(target);
  const tampered = Buffer.from(original);
  tampered[0x1000] = tampered[0x1000] ^ 0xff;
  fs.writeFileSync(target, tampered);
  try {
    const report = preflight.checkPayload(packRoot, layout, { approval: operatorRecord, mode: "operator" });
    assert.equal(report.ok, false);
    assert.ok(report.problems.some((line) => /rtc sha256 mismatch/.test(line)));
  } finally {
    fs.writeFileSync(target, original);
  }
  return "missing DLL and hash mismatch detected";
});

// 8. Wrong helper, missing record, obsolete flag-only record.
step("wrong helper, missing record and flag-only record are refused", () => {
  writeRecord(operatorRecord);
  const wrongHelper = spawnSync(
    process.execPath,
    [path.join(workPkg, "runtime-pack.cjs"), "--base", lgplPayload, "--sdk-dir", sdkBin, "--receiver", path.join(lgplPayload, "native/surface.exe"), "--out", path.join(scratch, "wrong-receiver")],
    { cwd: workPkg, encoding: "utf8" },
  );
  assert.notEqual(wrongHelper.status, 0);
  assert.match(wrongHelper.stderr, /does not reference VolcEngineRTC\.dll/);

  fs.rmSync(path.join(workPkg, "vendor-approval.json"), { force: true });
  const noRecord = spawnSync(
    process.execPath,
    [path.join(workPkg, "runtime-pack.cjs"), "--base", lgplPayload, "--sdk-dir", sdkBin, "--receiver", receiver, "--out", path.join(scratch, "no-record")],
    { cwd: workPkg, encoding: "utf8" },
  );
  assert.notEqual(noRecord.status, 0);
  assert.match(noRecord.stderr, /no recorded vendor approval/);

  fs.writeFileSync(
    path.join(workPkg, "vendor-approval.json"),
    JSON.stringify({ volcengineRtcRedistribution: "approved", approvedBy: "verification", at: new Date().toISOString() }),
  );
  assert.equal(preflight.readApproval(workPkg, layout), null, "flag-only record must be refused");
  return "refused";
});

// 9. Generic final build passes WITHOUT vendor RTC (the §216 correction).
step("generic public final build passes without vendor RTC", () => {
  const { app, repoRoot } = buildGenericApp();
  writeRecord(operatorRecord);
  const report = runGate([
    "--mode", "public",
    "--final",
    "--source", lgplPayload,
    "--repo", repoRoot,
    "--app", app,
    "--runtime", emptyRuntime,
  ]);
  assert.deepEqual(report.problems, []);
  assert.equal(report.claim, "local-encode-decode");
  assert.equal(report.generic.ready, true);
  assert.equal(report.operational.ready, false);
  return "final generic ok, claim local-encode-decode, no vendor assets";
});

// 10. The same build is refused as an operational runtime without the pack.
step("operator final build requires the complete RTC runtime", () => {
  const { app, repoRoot } = buildGenericApp();
  const report = runGate([
    "--mode", "operator",
    "--final",
    "--source", lgplPayload,
    "--repo", repoRoot,
    "--app", app,
    "--runtime", emptyRuntime,
  ]);
  assert.equal(report.ok, false);
  assert.ok(report.problems.some((line) => /operator pack requires the complete RTC runtime/.test(line)));
  return "refused";
});

// 11. Final generic build refuses a missing media payload and a missing module.
step("final generic build refuses missing media payload and missing module", () => {
  const { app, repoRoot } = buildGenericApp();
  const noMedia = runGate([
    "--mode", "public",
    "--final",
    "--source", placeholder,
    "--repo", repoRoot,
    "--app", app,
    "--runtime", emptyRuntime,
  ]);
  assert.equal(noMedia.ok, false);
  assert.ok(noMedia.problems.some((line) => /requires the lawful local media payload/.test(line)));

  fs.rmSync(path.join(app, "student-maintenance-ipc.cjs"));
  const missingModule = runGate([
    "--mode", "public",
    "--final",
    "--source", lgplPayload,
    "--repo", repoRoot,
    "--app", app,
    "--runtime", emptyRuntime,
  ]);
  assert.equal(missingModule.ok, false);
  assert.ok(missingModule.problems.some((line) => /staged module missing: student-maintenance-ipc\.cjs/.test(line)));
  return "missing media and missing module refused";
});

// 12. Operator final passes with the pack and a matching record; matches its
//     operational claim.
step("operator final passes with the pack and a matching record", () => {
  const { app, repoRoot } = buildGenericApp();
  writeRecord(operatorRecord);
  const report = runGate([
    "--mode", "operator",
    "--final",
    "--source", packRoot,
    "--repo", repoRoot,
    "--app", app,
    "--runtime", emptyRuntime,
  ]);
  assert.deepEqual(report.problems, []);
  assert.equal(report.claim, "complete-rtc-operator");
  assert.equal(report.operational.ready, true);
  assert.equal(report.generic.ready, true);
  return "operational ready, claim complete-rtc-operator";
});

// 13. frp: validated and recorded, never staged.
step("operator frpc is validated with its Apache-2.0 licence", () => {
  const ok = preflight.checkFrp(path.join(frpDir, "frpc.exe"), layout);
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.license, "Apache-2.0");
  assert.match(ok.sha256, /^[0-9a-f]{64}$/);
  const withoutLicense = path.join(scratch, "frp-no-license");
  fs.mkdirSync(withoutLicense, { recursive: true });
  fs.copyFileSync(path.join(frpDir, "frpc.exe"), path.join(withoutLicense, "frpc.exe"));
  const bad = preflight.checkFrp(path.join(withoutLicense, "frpc.exe"), layout);
  assert.ok(bad.problems.some((line) => /LICENSE missing/.test(line)));
  return "x64 + Apache-2.0 recorded; missing licence rejected";
});

const failed = results.filter((item) => !item.ok);
console.log(
  JSON.stringify(
    {
      schema: "uuuclass.windows-rtc-runtime-gate-verification/2",
      repo,
      assets: { sdkBin, receiver, lgplPayload, frpDir },
      results,
      ok: failed.length === 0,
    },
    null,
    2,
  ),
);
fs.rmSync(scratch, { recursive: true, force: true });
process.exit(failed.length ? 1 : 0);
