"use strict";
// Windows media runtime and staging preflight (packaging-owned).
// One reusable check set used by the build (stage-app.cjs, staging-check.cjs)
// and by hand before a role build or an operator deployment:
//
//   node packaging/windows/runtime-preflight.cjs --json
//   node packaging/windows/runtime-preflight.cjs --source <payload tree> --final --mode public
//   node packaging/windows/runtime-preflight.cjs --source <pack root> --mode operator --json
//
// Profiles:
//   local-media  owned LGPL FFmpeg + owned presenter/capturer (bundlable)
//   rtc-runtime  Volcengine receiver helper + vendor DLLs (approval/record gated)
//
// Claim policy: a candidate build can only claim local-encode-decode. A complete
// public product requires a recorded public approval for the vendor runtime; a
// private operator deployment requires an operator entitlement record. Neither
// is fabricated here.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { inspectPe, isSystemDll } = require("./pe-check.cjs");

const LAYOUT_FILE = "runtime-layout.json";
const CONTRACT_FILE = "staging-contract.json";
const MODES = ["candidate", "public", "operator"];

function loadLayout(dir = __dirname) {
  return JSON.parse(fs.readFileSync(path.join(dir, LAYOUT_FILE), "utf8"));
}

function loadContract(dir = __dirname) {
  return JSON.parse(fs.readFileSync(path.join(dir, CONTRACT_FILE), "utf8"));
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

function excludedName(name, layout) {
  const excluded = layout.excluded || {};
  if ((excluded.names || []).includes(name)) return true;
  if ((excluded.prefixes || []).some((prefix) => name.startsWith(prefix))) return true;
  return (excluded.suffixes || []).some((suffix) => name.endsWith(suffix));
}

function isVendorRuntimePath(relative, layout) {
  const vendor = layout.profiles["rtc-runtime"];
  if (relative === vendor.required[0]) return true;
  return (vendor.vendorRequired || []).includes(relative);
}

// A recorded approval/entitlement is the only thing that unlocks vendor assets.
// v2 records distinguish the two lawful scopes; the v1 key is accepted as a
// public approval for compatibility.
function readApproval(dir = __dirname, layout = loadLayout(dir)) {
  const file = path.join(dir, layout.approval.record);
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const rtc = value.volcengineRtc;
  if (rtc && typeof rtc === "object") {
    const mode = rtc.mode === "public-approved" || rtc.mode === "operator-private" ? rtc.mode : "";
    if (!mode || typeof rtc.approvedBy !== "string" || !rtc.approvedBy) return null;
    return {
      mode,
      operator: typeof rtc.operator === "string" ? rtc.operator : "",
      agreementReference: typeof rtc.agreementReference === "string" ? rtc.agreementReference : "",
      scope: typeof rtc.scope === "string" ? rtc.scope : "",
      approvedBy: rtc.approvedBy,
      at: typeof rtc.at === "string" ? rtc.at : "",
    };
  }
  if (value.volcengineRtcRedistribution === "approved" && typeof value.approvedBy === "string" && value.approvedBy)
    return {
      mode: "public-approved",
      operator: "",
      agreementReference: "",
      scope: "",
      approvedBy: value.approvedBy,
      at: typeof value.at === "string" ? value.at : "",
    };
  return null;
}

function checkLocalMedia(payloadDir, layout) {
  const problems = [];
  const warnings = [];
  const profile = layout.profiles["local-media"];
  for (const relative of profile.required) {
    const file = path.join(payloadDir, relative);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile())
      problems.push("missing local media file: " + relative);
  }
  const manifestPath = path.join(payloadDir, layout.discovery.manifest);
  let manifest = null;
  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    } catch {
      problems.push("runtime-manifest.json is not valid JSON");
    }
  } else {
    problems.push("runtime-manifest.json missing");
  }
  if (manifest) {
    if (manifest.profile !== layout.discovery.manifestProfile)
      problems.push("unexpected runtime profile: " + String(manifest.profile));
    if (manifest.gpl !== false) problems.push("GPL build refused");
    if (manifest.nonfree !== false) problems.push("nonfree build refused");
    if (manifest.sdkIncluded !== false) problems.push("SDK-linked local media refused");
    for (const encoder of layout.discovery.requiredEncoders || [])
      if (!Array.isArray(manifest.encoders) || !manifest.encoders.includes(encoder))
        problems.push("required encoder missing: " + encoder);
    const listed = new Set();
    for (const entry of manifest.files || []) {
      listed.add(entry.path);
      const file = path.join(payloadDir, entry.path);
      if (!fs.existsSync(file)) {
        problems.push("manifest file missing: " + entry.path);
        continue;
      }
      const bytes = fs.statSync(file).size;
      if (bytes !== entry.bytes)
        problems.push("size mismatch: " + entry.path + " (" + bytes + " != " + entry.bytes + ")");
      else if (sha256(file) !== entry.sha256) problems.push("sha256 mismatch: " + entry.path);
    }
    for (const relative of profile.required)
      if (relative !== layout.discovery.manifest && !listed.has(relative))
        warnings.push("not covered by runtime manifest: " + relative);
  }
  const present =
    fs.existsSync(path.join(payloadDir, "ffmpeg/bin/ffmpeg.exe")) &&
    fs.existsSync(path.join(payloadDir, "native/surface.exe"));
  return { present, problems, warnings, manifest };
}

function checkRtcRuntime(payloadDir, layout, { approval = null, mode = "candidate" } = {}) {
  const problems = [];
  const warnings = [];
  const profile = layout.profiles["rtc-runtime"];
  const receiverRelative = profile.required[0];
  const receiver = path.join(payloadDir, receiverRelative);
  const vendorFiles = (profile.vendorRequired || []).map((relative) => ({
    relative,
    file: path.join(payloadDir, relative),
  }));
  const present =
    fs.existsSync(receiver) && vendorFiles.every((entry) => fs.existsSync(entry.file));
  const partial =
    fs.existsSync(receiver) || vendorFiles.some((entry) => fs.existsSync(entry.file));

  if (!present) {
    if (partial) problems.push("incomplete RTC runtime: receiver and every vendor DLL are required");
    return { present: false, partial, problems, warnings, receiver: null, claim: "none" };
  }

  let receiverPe = null;
  try {
    receiverPe = inspectPe(receiver);
    if (receiverPe.machine !== "x64")
      problems.push("receiver architecture is " + receiverPe.machine + ", expected x64");
  } catch (error) {
    problems.push("receiver is not a readable PE: " + error.message);
  }
  const available = new Set(vendorFiles.map((entry) => path.basename(entry.relative).toLowerCase()));
  for (const entry of vendorFiles) {
    try {
      const pe = inspectPe(entry.file);
      if (pe.machine !== "x64") problems.push("vendor DLL is not x64: " + entry.relative);
    } catch (error) {
      problems.push("unreadable vendor DLL: " + entry.relative + " (" + error.message + ")");
    }
  }
  if (receiverPe) {
    for (const name of [...receiverPe.imports, ...receiverPe.delayImports]) {
      if (isSystemDll(name)) continue;
      if (!available.has(name))
        problems.push("receiver import is not shipped in sdk/: " + name);
    }
    const expectsVendor = [...receiverPe.imports, ...receiverPe.delayImports].some(
      (name) => name === "volcenginertc.dll",
    );
    if (!expectsVendor)
      problems.push("receiver does not reference VolcEngineRTC.dll; wrong or rebuilt helper?");
  }

  const manifestPath = path.join(payloadDir, profile.manifest);
  if (!fs.existsSync(manifestPath)) {
    problems.push(profile.manifest + " missing");
  } else {
    let manifest = null;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    } catch {
      problems.push(profile.manifest + " is not valid JSON");
    }
    if (manifest) {
      const listed = new Set();
      for (const entry of manifest.files || []) {
        listed.add(entry.path);
        const file = path.join(payloadDir, entry.path);
        if (!fs.existsSync(file)) {
          problems.push("rtc manifest file missing: " + entry.path);
          continue;
        }
        if (fs.statSync(file).size !== entry.bytes) {
          problems.push("rtc size mismatch: " + entry.path);
          continue;
        }
        if (sha256(file) !== entry.sha256) problems.push("rtc sha256 mismatch: " + entry.path);
      }
      for (const relative of [receiverRelative, ...(profile.vendorRequired || [])])
        if (!listed.has(relative)) problems.push("rtc manifest does not cover: " + relative);
      if (manifest.distribution === "public" && !approval) problems.push("public RTC pack without approval");
    }
  }

  if (!approval) {
    problems.push("vendor approval/entitlement record missing: " + layout.approval.record);
  } else if (mode === "public") {
    if (approval.mode !== "public-approved")
      problems.push(
        "public build requires a public-approved record, found " + approval.mode,
      );
  } else if (mode === "operator") {
    if (!["operator-private", "public-approved"].includes(approval.mode))
      problems.push("operator pack requires an operator-private record");
    if (approval.mode === "operator-private" && (!approval.operator || !approval.agreementReference))
      problems.push("operator-private record needs operator and agreementReference");
  } else {
    problems.push("candidate build must not include vendor RTC runtime assets");
  }

  return {
    present: true,
    partial: false,
    problems,
    warnings,
    receiver: receiverPe,
    claim: problems.length ? "none" : "rtc-receive",
  };
}

function payloadRoot(dir) {
  if (!dir || !fs.existsSync(dir)) return "";
  const nested = path.join(dir, "media-runtime");
  return fs.existsSync(nested) && fs.statSync(nested).isDirectory() ? nested : dir;
}

function checkPayload(sourceDir, layout, { approval = null, mode = "candidate" } = {}) {
  const root = payloadRoot(sourceDir);
  if (!root) {
    return {
      ok: false,
      present: false,
      problems: ["runtime payload directory missing"],
      warnings: [],
      media: { claim: "none", encodeDecode: false },
      rtc: { claim: "none", present: false },
      files: 0,
      bytes: 0,
    };
  }
  const local = checkLocalMedia(root, layout);
  const rtc = checkRtcRuntime(root, layout, { approval, mode });
  const problems = [...local.problems, ...rtc.problems];
  const warnings = [...local.warnings, ...rtc.warnings];
  for (const relative of walk(root)) {
    if (excludedName(path.basename(relative), layout) && !isVendorRuntimePath(relative, layout))
      problems.push("excluded vendor/private file in runtime payload: " + relative);
  }
  const files = walk(root);
  const bytes = files.reduce((total, relative) => total + fs.statSync(path.join(root, relative)).size, 0);
  const claim = local.present && rtc.present && !problems.length ? "complete-rtc" : local.present ? "local-encode-decode" : "none";
  return {
    ok: problems.length === 0,
    present: local.present || rtc.present,
    root,
    problems,
    warnings,
    media: { claim: local.present ? "local-encode-decode" : "none", encodeDecode: local.present },
    rtc: { claim: rtc.claim, present: rtc.present, receiver: rtc.receiver },
    claim,
    files: files.length,
    bytes,
    approval: approval ? { mode: approval.mode } : null,
  };
}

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

function checkServerRuntimeContract(appDir, repoRoot, layout) {
  const adapter = path.join(appDir, layout.discovery.serverAdapter);
  const stagedJson = path.join(appDir, "modules/server-media/runtime-assets.json");
  const repoJson = path.join(repoRoot, "modules/server-media/runtime-assets.json");
  const problems = [];
  const warnings = [];
  if (fs.existsSync(adapter) && !fs.existsSync(stagedJson))
    problems.push(
      "integration/media/runtime-assets.mjs is staged without modules/server-media/runtime-assets.json",
    );
  const source = fs.existsSync(stagedJson) ? stagedJson : fs.existsSync(repoJson) ? repoJson : "";
  if (!source) return { problems, warnings, pending: true };
  let value;
  try {
    value = JSON.parse(fs.readFileSync(source, "utf8"));
  } catch {
    return { problems: problems.concat("server runtime-assets.json is not valid JSON"), warnings, pending: false };
  }
  const windows = value.windows || {};
  if (windows.root !== layout.installedRoot)
    problems.push("D2 runtime root mismatch: " + String(windows.root) + " != " + layout.installedRoot);
  const covered = new Set([
    ...layout.profiles["local-media"].required,
    ...layout.profiles["rtc-runtime"].required,
    ...(layout.profiles["rtc-runtime"].vendorRequired || []).map((relative) =>
      relative.startsWith("sdk/") ? "native/" + path.posix.basename(relative) : relative,
    ),
  ]);
  for (const relative of windows.required || [])
    if (!covered.has(relative)) problems.push("D2 requires an unpackaged asset: " + relative);
  if (windows.rights && !/FFmpeg LGPL source\/notices required; SDK-linked receiver excluded/.test(windows.rights))
    warnings.push("D2 windows.rights text changed; review packaging notices: " + windows.rights);
  return { problems, warnings, pending: false };
}

function checkStagedApp(appDir, { repoRoot = path.join(__dirname, "../.."), layout, contract, final = false } = {}) {
  const problems = [];
  const warnings = [];
  if (!fs.existsSync(appDir))
    return {
      present: false,
      problems: final ? ["staged application missing: " + appDir] : [],
      warnings,
      contract: { staged: [], pending: [] },
    };
  const scan = scanRequires(appDir, ["main.original.cjs", "entry.cjs"]);
  for (const item of scan.missing)
    problems.push("staged module missing: " + item.expected + " (required by " + item.from + ")");
  const result = checkContract(repoRoot, appDir, contract || loadContract(), { final });
  problems.push(...result.problems);
  const server = checkServerRuntimeContract(appDir, repoRoot, layout || loadLayout());
  problems.push(...server.problems);
  warnings.push(...server.warnings);
  for (const relative of walk(appDir)) {
    if (isVendorRuntimePath(relative, layout || loadLayout())) continue;
    if (excludedName(path.basename(relative), layout || loadLayout()))
      problems.push("excluded vendor/private file in staged app: " + relative);
  }
  return {
    present: true,
    problems,
    warnings,
    contract: { staged: result.staged, pending: result.pending },
    modulesScanned: scan.scanned.length,
  };
}

// Operator-supplied frp relay binaries are validated and recorded, never staged.
function checkFrp(frpc, layout) {
  const problems = [];
  const warnings = [];
  const frp = layout.frp;
  if (!frpc) return { present: false, problems, warnings };
  const file = path.resolve(frpc);
  if (!fs.existsSync(file)) return { present: false, problems: ["frpc not found: " + file], warnings };
  let pe = null;
  try {
    pe = inspectPe(file);
    if (pe.machine !== "x64") problems.push("frpc is not x64: " + pe.machine);
  } catch (error) {
    problems.push("frpc is not a readable PE: " + error.message);
  }
  const dir = path.dirname(file);
  const license = path.join(dir, frp.licenseFile);
  if (!fs.existsSync(license)) problems.push("frp LICENSE missing next to frpc: " + license);
  else {
    const text = fs.readFileSync(license, "utf8");
    if (!/Apache License/i.test(text) || !/Version 2\.0/i.test(text))
      problems.push("frp LICENSE is not Apache-2.0");
  }
  if (!new RegExp("frp[_\\-]?" + frp.version.replace(/\./g, "\\.")).test(file) &&
      !fs.existsSync(path.join(dir, "frps.exe")))
    warnings.push("frpc version not evident from path; operator must record " + frp.version);
  return {
    present: true,
    problems,
    warnings,
    file,
    sha256: sha256(file),
    version: frp.version,
    license: frp.license,
    pe: pe ? pe.machine : "",
  };
}

function resolveMode(argv, layout) {
  const index = argv.indexOf("--mode");
  const value = index >= 0 ? argv[index + 1] : process.env[layout.modeEnv] || "candidate";
  if (!MODES.includes(value)) throw new Error("invalid build mode: " + value);
  return value;
}

function run(argv) {
  const layout = loadLayout();
  const args = { json: argv.includes("--json"), final: argv.includes("--final") };
  const get = (name) => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : "";
  };
  const mode = resolveMode(argv, layout);
  const repoRoot = path.resolve(get("--repo") || path.join(__dirname, "../.."));
  const appDir = path.resolve(get("--app") || path.join(__dirname, "app"));
  const runtimeDir = path.resolve(get("--runtime") || path.join(__dirname, "runtime", "media-runtime"));
  const source = get("--source");
  const approval = readApproval(__dirname, layout);
  const report = {
    schema: "uuuclass.windows-runtime-preflight/2",
    mode,
    final: args.final,
    approval: approval ? { mode: approval.mode } : null,
    source: null,
    stagedRuntime: null,
    stagedApp: null,
    frp: null,
    media: { claim: "none", encodeDecode: false },
    rtc: { claim: "none", present: false },
    claim: "none",
    problems: [],
    warnings: [],
  };
  const add = (result) => {
    report.problems.push(...(result.problems || []));
    report.warnings.push(...(result.warnings || []));
  };

  if (source) {
    const checked = checkPayload(source, layout, { approval, mode });
    report.source = {
      root: checked.root || path.resolve(source),
      files: checked.files,
      bytes: checked.bytes,
    };
    report.media = checked.media;
    report.rtc = checked.rtc;
    report.claim = checked.claim;
    add(checked);
  }

  const staged = checkPayload(runtimeDir, layout, { approval, mode });
  report.stagedRuntime = {
    root: runtimeDir,
    present: staged.present,
    media: staged.media,
    rtc: staged.rtc,
  };
  if (!source) {
    report.media = staged.media;
    report.rtc = staged.rtc;
    report.claim = staged.claim;
    add(staged);
  }

  const stagedApp = checkStagedApp(appDir, { repoRoot, layout, final: args.final });
  report.stagedApp = {
    root: appDir,
    present: stagedApp.present,
    modulesScanned: stagedApp.modulesScanned || 0,
    contract: stagedApp.contract || { staged: [], pending: [] },
  };
  add(stagedApp);

  const frpc = get("--frpc");
  const frp = checkFrp(frpc, layout);
  report.frp = frp.present ? { file: frp.file, version: frp.version, sha256: frp.sha256, machine: frp.pe, license: frp.license } : null;
  add(frp);

  if (mode === "candidate" && args.final)
    report.problems.push("candidate build cannot be a final complete product");
  if (args.final && mode === "public") {
    if (!report.rtc.present)
      report.problems.push(
        "final public build requires the complete RTC runtime (receiver + vendor DLLs)",
      );
    else if (!approval || approval.mode !== "public-approved")
      report.problems.push("final public build requires a public-approved vendor record");
    if (!report.media.encodeDecode)
      report.problems.push("final public build requires the local media profile");
  }
  if (args.final && mode === "operator") {
    if (!report.rtc.present)
      report.problems.push("operator pack requires the complete RTC runtime");
    if (!approval || !["operator-private", "public-approved"].includes(approval.mode))
      report.problems.push("operator pack requires a recorded operator entitlement");
  }
  if (!args.final && mode === "candidate" && report.rtc.present)
    report.problems.push("candidate build must not contain vendor RTC runtime assets");

  report.claim = report.problems.length
    ? "none"
    : report.rtc.present
      ? approval && approval.mode === "public-approved" && mode === "public"
        ? "complete-rtc"
        : "complete-rtc-operator"
      : report.media.encodeDecode
        ? "local-encode-decode"
        : "none";
  report.ok = report.problems.length === 0;
  return report;
}

function printReport(report, { json = false } = {}) {
  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return;
  }
  console.log("UUUCLASS windows runtime preflight");
  console.log("  mode             : " + report.mode + (report.final ? " (final)" : ""));
  console.log("  approval record  : " + (report.approval ? report.approval.mode : "none"));
  console.log("  media claim      : " + report.media.claim);
  console.log("  rtc claim        : " + report.rtc.claim + (report.rtc.present ? " (payload present)" : ""));
  console.log("  overall claim    : " + report.claim);
  for (const warning of report.warnings) console.log("  warning: " + warning);
  for (const problem of report.problems) console.log("  problem: " + problem);
  console.log(report.ok ? "PREFLIGHT OK" : "PREFLIGHT FAILED");
}

if (require.main === module) {
  let report;
  try {
    report = run(process.argv.slice(2));
  } catch (error) {
    console.error("preflight failed: " + ((error && error.message) || error));
    process.exit(1);
  }
  printReport(report, { json: process.argv.includes("--json") });
  process.exit(report.ok ? 0 : 1);
}

module.exports = {
  LAYOUT_FILE,
  CONTRACT_FILE,
  MODES,
  loadLayout,
  loadContract,
  readApproval,
  excludedName,
  isVendorRuntimePath,
  walk,
  payloadRoot,
  checkLocalMedia,
  checkRtcRuntime,
  checkPayload,
  checkStagedApp,
  checkContract,
  checkServerRuntimeContract,
  checkFrp,
  scanRequires,
  run,
  printReport,
};
