"use strict";
// Focused verification of the 搂211 Windows RTC runtime packaging gate.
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
const emptyRepo = path.join(scratch, "repo");
fs.mkdirSync(emptyRepo, { recursive: true });
const noApp = path.join(scratch, "no-app");

const preflight = require(path.join(workPkg, "runtime-preflight.cjs"));
const layout = preflight.loadLayout(workPkg);
const { inspectPe } = require(path.join(workPkg, "pe-check.cjs"));

const operatorRecord = {
  mode: "operator-private",
  operator: "Verification School",
  agreementReference: "TEST-AGREEMENT-ONLY",
  scope: "private deployment to the operator's own machines",
  approvedBy: "verification",
  at: new Date().toISOString(),
};
const publicRecord = { ...operatorRecord, mode: "public-approved", scope: "public redistribution" };

const results = [];
function step(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail === undefined ? "" : detail });
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) });
  }
}
function writeRecord(record) {
  fs.writeFileSync(
    path.join(workPkg, "vendor-approval.json"),
    JSON.stringify(
      { schema: "uuuclass.windows-vendor-approval/2", volcengineRtc: record },
      null,
      2,
    ),
  );
}

// 1. Real binaries: architecture and vendor import evidence.
step("real receiver and SDK DLL are x64 and SDK-linked", () => {
  const pe = inspectPe(receiver);
  assert.equal(pe.machine, "x64");
  const imports = [...pe.imports, ...pe.delayImports];
  assert.ok(imports.includes("volcenginertc.dll"), "receiver must import VolcEngineRTC.dll");
  const dll = inspectPe(path.join(sdkBin, "VolcEngineRTC.dll"));
  assert.equal(dll.machine, "x64");
  return pe.imports.length + " imports, " + pe.delayImports.length + " delay-load: " + pe.delayImports.join(",");
});

// 2. Candidate build stays LGPL-only.
step("candidate payload claims local-encode-decode only", () => {
  const report = preflight.checkPayload(lgplPayload, layout, { approval: null, mode: "candidate" });
  assert.deepEqual(report.problems, []);
  assert.equal(report.claim, "local-encode-decode");
  assert.equal(report.rtc.present, false);
  return report.claim + ", " + report.files + " files, " + report.bytes + " bytes";
});

// 3. A payload that is absent or structurally incomplete cannot pass.
step("missing payload directory is rejected", () => {
  const report = preflight.checkPayload(path.join(scratch, "missing-pack"), layout, {
    approval: null,
    mode: "candidate",
  });
  assert.equal(report.ok, false);
  assert.ok(report.problems.some((line) => /runtime payload directory missing/.test(line)));
  return "rejected";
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
  assert.ok(fs.existsSync(path.join(payload, "native/rtc-receiver.exe")));
  assert.ok(fs.existsSync(path.join(payload, "sdk/VolcEngineRTC.dll")));
  assert.ok(fs.existsSync(path.join(payload, "runtime-rtc-manifest.json")));
  assert.ok(fs.existsSync(path.join(payload, "RTC-RUNTIME-NOTICE.txt")));
  const manifest = JSON.parse(fs.readFileSync(path.join(payload, "runtime-rtc-manifest.json"), "utf8"));
  assert.equal(manifest.sdkVersion, "3.60.107.2100");
  assert.equal(manifest.distribution, "operator-private");
  assert.equal(manifest.files.length, 13);
  return manifest.files.length + " files recorded, " + manifest.distribution;
});

// 5. The pack passes the operator gate and fails the public gate.
step("operator pack passes operator gate, fails public gate", () => {
  const operator = preflight.checkPayload(packRoot, layout, {
    approval: operatorRecord,
    mode: "operator",
  });
  assert.deepEqual(operator.problems, []);
  assert.equal(operator.claim, "complete-rtc");
  assert.equal(operator.rtc.claim, "rtc-receive");
  const publicFail = preflight.checkPayload(packRoot, layout, {
    approval: operatorRecord,
    mode: "public",
  });
  assert.equal(publicFail.ok, false);
  assert.ok(publicFail.problems.some((line) => /public build requires a public-approved record/.test(line)));
  return "operator ok / public refused";
});

// 6. Candidate builds never accept the pack.
step("operator pack is refused in candidate mode", () => {
  const report = preflight.checkPayload(packRoot, layout, { approval: operatorRecord, mode: "candidate" });
  assert.equal(report.ok, false);
  assert.ok(report.problems.some((line) => /candidate build must not include vendor RTC runtime assets/.test(line)));
  return "refused";
});

// 7. A recorded public approval unlocks the public claim.
step("public-approved record unlocks the public gate", () => {
  const report = preflight.checkPayload(packRoot, layout, { approval: publicRecord, mode: "public" });
  assert.deepEqual(report.problems, []);
  assert.equal(report.claim, "complete-rtc");
  return "complete-rtc with recorded public approval";
});

// 8. Missing vendor DLL breaks the pack (mutated in place, then restored).
step("incomplete pack is rejected", () => {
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
  return "missing pthreadVC2.dll detected";
});

// 9. Tampered hash breaks the pack (byte flipped in place, then restored).
step("tampered vendor DLL is rejected by hash", () => {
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
  return "hash mismatch detected";
});

// 10. The wrong helper (no vendor import) cannot be packed.
step("receiver without the vendor import is refused", () => {
  const run = spawnSync(
    process.execPath,
    [
      path.join(workPkg, "runtime-pack.cjs"),
      "--base", lgplPayload,
            "--sdk-dir", sdkBin,
      "--receiver", path.join(lgplPayload, "native/surface.exe"),
      "--sdk-version", "3.60.107.2100",
      "--operator", operatorRecord.operator,
      "--agreement", operatorRecord.agreementReference,
      "--out", path.join(scratch, "wrong-receiver"),
    ],
    { cwd: workPkg, encoding: "utf8" },
  );
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /does not reference VolcEngineRTC\.dll/);
  return "refused";
});

// 11. No approval record means no pack and no public claim.
step("missing approval record blocks the pack", () => {
  fs.rmSync(path.join(workPkg, "vendor-approval.json"), { force: true });
  const run = spawnSync(
    process.execPath,
    [
      path.join(workPkg, "runtime-pack.cjs"),
      "--base", lgplPayload,
            "--sdk-dir", sdkBin,
      "--receiver", receiver,
      "--sdk-version", "3.60.107.2100",
      "--out", path.join(scratch, "no-record"),
    ],
    { cwd: workPkg, encoding: "utf8" },
  );
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /no recorded vendor approval/);
  return "refused";
});

// 12. CLI: operator gate passes with the record, public final refuses it.
//     The isolated branch has no unified app/donor files, so the CLI runs use a
//     scratch repo/app; only the RTC-related outcomes are asserted.
step("preflight CLI honours mode and the record file", () => {
  writeRecord(operatorRecord);
  const operator = spawnSync(
    process.execPath,
    [
      path.join(workPkg, "runtime-preflight.cjs"),
      "--source", packRoot,
      "--mode", "operator",
      "--json",
      "--repo", emptyRepo,
      "--app", noApp,
    ],
    { cwd: workPkg, encoding: "utf8" },
  );
  assert.equal(operator.status, 0, operator.stdout + operator.stderr);
  const parsedOperator = JSON.parse(operator.stdout);
  assert.equal(parsedOperator.claim, "complete-rtc-operator");
  assert.equal(parsedOperator.approval.mode, "operator-private");
  const publicRun = spawnSync(
    process.execPath,
    [
      path.join(workPkg, "runtime-preflight.cjs"),
      "--source", packRoot,
      "--mode", "public",
      "--final",
      "--json",
      "--repo", emptyRepo,
      "--app", noApp,
    ],
    { cwd: workPkg, encoding: "utf8" },
  );
  assert.equal(publicRun.status, 1);
  const parsedPublic = JSON.parse(publicRun.stdout);
  assert.ok(parsedPublic.problems.some((line) => /public-approved/.test(line)));
  return "operator exit 0 (complete-rtc-operator), public final exit 1";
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
  assert.equal(bad.ok === false || bad.problems.length > 0, true);
  assert.ok(bad.problems.some((line) => /LICENSE missing/.test(line)));
  return "x64 + Apache-2.0 recorded; missing licence rejected";
});

const failed = results.filter((item) => !item.ok);
console.log(
  JSON.stringify(
    {
      schema: "uuuclass.windows-rtc-runtime-gate-verification/1",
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

