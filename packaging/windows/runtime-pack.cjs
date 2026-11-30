"use strict";
// Build a private operator RTC runtime pack (packaging-owned).
//
// The Volcengine RTC terms grant a non-sublicensable, scope-limited licence and
// the SDK archive ships no redistribution text, so a public installer must not
// carry the vendor runtime. An operator that holds the SDK under its own
// agreement can build one pack for its own machines:
//
//   node packaging/windows/runtime-pack.cjs \
//     --base <reviewed LGPL payload> \
//     --sdk-dir <VolcEngineRTC\bin\x64> \
//     --receiver <rtc-receiver.exe built with modules/local-screen-media/scripts/build-receiver.ps1> \
//     --sdk-version 3.60.107.2100 --operator "<school>" \
//     --agreement "<contract/reference>" --out <private dir>
//
// The pack is laid out exactly like the installed payload:
//   <out>/media-runtime/{ffmpeg,native,notices,source,runtime-manifest.json,   <- base
//                        native/rtc-receiver.exe, sdk/*.dll, runtime-rtc-manifest.json}
// and is validated with the same preflight the installer uses. Nothing is
// downloaded, executed or published by this tool.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { inspectPe, isSystemDll } = require("./pe-check.cjs");
const preflight = require("./runtime-preflight.cjs");

function arg(argv, name, fallback = "") {
  const index = argv.indexOf("--" + name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function fail(message) {
  console.error("runtime-pack: " + message);
  process.exit(1);
}

function main(argv) {
  const layout = preflight.loadLayout();
  const sdkDir = arg(argv, "sdk-dir");
  const receiverPath = arg(argv, "receiver");
  const outRoot = arg(argv, "out");
  const sdkVersion = arg(argv, "sdk-version");
  const operator = arg(argv, "operator");
  const agreement = arg(argv, "agreement");
  const base = arg(argv, "base");
  if (!sdkDir || !receiverPath || !outRoot)
    fail("--sdk-dir, --receiver and --out are required");
  if (!base) fail("--base <reviewed LGPL payload> is required: a deployable pack needs the local media profile too");
  if (!fs.existsSync(sdkDir) || !fs.statSync(sdkDir).isDirectory())
    fail("SDK directory not found: " + sdkDir);
  if (!fs.existsSync(receiverPath)) fail("receiver not found: " + receiverPath);
  if (!fs.existsSync(base)) fail("base payload not found: " + base);

  const basePayload = preflight.payloadRoot(base);
  const baseCheck = preflight.checkLocalMedia(basePayload, layout);
  if (baseCheck.problems.length)
    fail("base payload is not a valid local media profile:\n  " + baseCheck.problems.join("\n  "));

  const approval = preflight.readApproval(__dirname, layout);
  if (!approval) fail("no recorded vendor approval/entitlement in packaging/windows/vendor-approval.json");
  if (approval.mode === "operator-private") {
    if (!approval.operator && !operator) fail("operator identity required for an operator-private pack");
    if (!approval.agreementReference && !agreement) fail("agreement reference required for an operator-private pack");
  }

  const profile = layout.profiles["rtc-runtime"];
  const receiverPe = (() => {
    try {
      return inspectPe(receiverPath);
    } catch (error) {
      return fail("receiver is not a readable PE: " + error.message);
    }
  })();
  if (receiverPe.machine !== "x64") fail("receiver is " + receiverPe.machine + ", expected x64");
  const vendorNames = profile.vendorRequired.map((relative) => path.posix.basename(relative));
  const available = new Set(vendorNames.map((name) => name.toLowerCase()));
  const referenced = new Set(
    [...receiverPe.imports, ...receiverPe.delayImports].filter((name) => !isSystemDll(name)),
  );
  for (const name of referenced)
    if (!available.has(name)) fail("receiver imports " + name + " but the pack has no such vendor DLL");
  if (!referenced.has("volcenginertc.dll"))
    fail("receiver does not reference VolcEngineRTC.dll; refusing to build a pack for the wrong helper");

  const payloadRoot = path.join(path.resolve(outRoot), layout.installedRoot);
  fs.rmSync(path.join(path.resolve(outRoot), layout.installedRoot), { recursive: true, force: true });
  fs.mkdirSync(payloadRoot, { recursive: true });
  // Start from the reviewed LGPL profile so the pack is a complete installed
  // payload, then add the gated RTC files on top.
  fs.cpSync(basePayload, payloadRoot, { recursive: true });
  fs.mkdirSync(path.join(payloadRoot, "native"), { recursive: true });
  fs.mkdirSync(path.join(payloadRoot, profile.sdkDirectory), { recursive: true });

  const files = [];
  function copy(sourceFile, relative) {
    const destination = path.join(payloadRoot, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(sourceFile, destination);
    files.push({
      path: relative,
      bytes: fs.statSync(destination).size,
      sha256: sha256(destination),
      machine: inspectPe(destination).machine,
    });
  }
  copy(receiverPath, profile.required[0]);
  for (const relative of profile.vendorRequired) {
    const name = path.posix.basename(relative);
    const sourceFile = path.join(sdkDir, name);
    if (!fs.existsSync(sourceFile)) fail("SDK directory has no " + name);
    copy(sourceFile, relative);
  }

  const manifest = {
    schema: "uuuclass.windows-rtc-runtime/1",
    product: "Volcengine RTC",
    sdkVersion: sdkVersion || "",
    receiver: profile.required[0],
    sdkDirectory: profile.sdkDirectory,
    distribution: approval.mode === "public-approved" ? "public" : "operator-private",
    operator: approval.operator || operator || "",
    agreementReference: approval.agreementReference || agreement || "",
    approvalMode: approval.mode,
    approvedBy: approval.approvedBy,
    approvedAt: approval.at,
    generatedAt: new Date().toISOString(),
    note: "Vendor runtime binaries copied from an operator-held SDK. Never publish a public installer with this payload unless the approval mode is public-approved.",
    files,
  };
  fs.writeFileSync(
    path.join(payloadRoot, profile.manifest),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  fs.writeFileSync(
    path.join(payloadRoot, "RTC-RUNTIME-NOTICE.txt"),
    [
      "Private operator RTC runtime payload.",
      "Contains Volcengine RTC binaries supplied by the operator under its own agreement.",
      "Distribution mode: " + manifest.distribution,
      "Operator: " + (manifest.operator || "<not recorded>"),
      "Agreement reference: " + (manifest.agreementReference || "<not recorded>"),
      "Do not publish, upload or attach this directory to a public release.",
      "See packaging/windows/runtime-notices/RIGHTS-RTC.md.",
      "",
    ].join("\n"),
  );

  const checked = preflight.checkPayload(payloadRoot, layout, { approval, mode: "operator" });
  if (!checked.ok) fail("pack verification failed:\n  " + checked.problems.join("\n  "));
  const result = {
    schema: "uuuclass.windows-rtc-runtime-pack/1",
    out: payloadRoot,
    mode: approval.mode,
    distribution: manifest.distribution,
    sdkVersion: manifest.sdkVersion,
    base: basePayload,
    baseFiles: preflight.walk(basePayload).length,
    files: files.length,
    bytes: files.reduce((total, entry) => total + entry.bytes, 0),
    claim: checked.claim,
    receiverImports: receiverPe.imports,
    receiverDelayImports: receiverPe.delayImports,
  };
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { main };
