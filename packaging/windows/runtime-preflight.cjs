"use strict";
// Windows media runtime and staging preflight (packaging-owned).
// One reusable check set used by the build (stage-app.cjs, staging-check.cjs)
// and by hand before a role build:
//
//   node packaging/windows/runtime-preflight.cjs --json
//   node packaging/windows/runtime-preflight.cjs --source <runtime tree> --final
//
// It verifies the payload the installer would actually contain: required files,
// the pinned runtime-manifest hashes, LGPL source/notice closure, absence of
// vendor/SDK binaries and private files, the integration-time donor contract and
// the staged application's own relative-require closure.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const LAYOUT_FILE = "runtime-layout.json";
const CONTRACT_FILE = "staging-contract.json";
const APPROVAL_FILE = "vendor-approval.json";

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

// A vendor approval file is only effective when a human owner recorded it; the
// file is never committed and packaging never infers approval from a binary.
function vendorApproval(dir = __dirname) {
  const file = path.join(dir, APPROVAL_FILE);
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (value && value.volcengineRtcRedistribution === "approved" && value.approvedBy)
      return value;
  } catch {}
  return null;
}

function checkRuntimeSource(sourceDir, layout, { allowVendorReceiver = false, approvalDir = __dirname } = {}) {
  const problems = [];
  const warnings = [];
  const media = { encodeDecode: false, rtcReceiver: false, claim: "none" };
  if (!sourceDir || !fs.existsSync(sourceDir)) {
    return { ok: false, problems: ["runtime source directory missing"], warnings, media, files: 0, bytes: 0 };
  }
  const required = layout.profiles["local-media"].required;
  for (const relative of required) {
    const file = path.join(sourceDir, relative);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) problems.push("missing runtime file: " + relative);
  }
  const manifestPath = path.join(sourceDir, layout.discovery.manifest);
  let manifest = null;
  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    } catch {
      problems.push("runtime-manifest.json is not valid JSON");
    }
  }
  if (manifest) {
    if (manifest.profile !== layout.discovery.manifestProfile)
      problems.push("unexpected runtime profile: " + String(manifest.profile));
    if (manifest.gpl !== false) problems.push("GPL build refused");
    if (manifest.nonfree !== false) problems.push("nonfree build refused");
    if (manifest.sdkIncluded !== false) problems.push("SDK-linked runtime refused");
    for (const encoder of layout.discovery.requiredEncoders || [])
      if (!Array.isArray(manifest.encoders) || !manifest.encoders.includes(encoder))
        problems.push("required encoder missing: " + encoder);
    const listed = new Set();
    for (const entry of manifest.files || []) {
      listed.add(entry.path);
      const file = path.join(sourceDir, entry.path);
      if (!fs.existsSync(file)) {
        problems.push("manifest file missing: " + entry.path);
        continue;
      }
      const bytes = fs.statSync(file).size;
      if (bytes !== entry.bytes) problems.push("size mismatch: " + entry.path + " (" + bytes + " != " + entry.bytes + ")");
      else if (sha256(file) !== entry.sha256) problems.push("sha256 mismatch: " + entry.path);
    }
    for (const relative of required)
      if (relative !== layout.discovery.manifest && !listed.has(relative))
        warnings.push("not covered by runtime manifest: " + relative);
  }

  // Vendor/SDK binaries and private material are never allowed in a payload.
  for (const relative of walk(sourceDir)) {
    if (excludedName(path.basename(relative), layout)) {
      if (relative === "native/rtc-receiver.exe" && allowVendorReceiver && vendorApproval(approvalDir)) {
        warnings.push("vendor receiver included under recorded vendor approval");
        continue;
      }
      problems.push("excluded vendor/private file in runtime payload: " + relative);
    }
  }

  if (manifest) {
    media.encodeDecode = fs.existsSync(path.join(sourceDir, "ffmpeg/bin/ffmpeg.exe")) &&
      fs.existsSync(path.join(sourceDir, "native/surface.exe"));
    media.rtcReceiver = allowVendorReceiver && Boolean(vendorApproval(approvalDir)) &&
      fs.existsSync(path.join(sourceDir, "native/rtc-receiver.exe"));
    media.claim = media.encodeDecode ? "local-encode-decode" : "none";
  }
  const files = fs.existsSync(sourceDir) ? walk(sourceDir) : [];
  const bytes = files.reduce((total, relative) => total + fs.statSync(path.join(sourceDir, relative)).size, 0);
  return { ok: problems.length === 0, problems, warnings, media, files: files.length, bytes };
}

// The staged payload directory is always created (a README placeholder when no
// runtime is bundled); only a real payload counts as present.
function checkStagedRuntime(stagedDir, layout, options = {}) {
  if (!stagedDir || !fs.existsSync(stagedDir)) return { present: false, ok: true, problems: [], warnings: [], media: { claim: "none" } };
  const entries = fs.readdirSync(stagedDir);
  const real = entries.filter((name) => name !== "README.txt");
  if (!real.length) return { present: false, ok: true, problems: [], warnings: [], media: { claim: "none" } };
  for (const name of entries)
    if (!(layout.allowedTopLevel || []).includes(name))
      return {
        present: true,
        ok: false,
        problems: ["unexpected item in media-runtime: " + name],
        warnings: [],
        media: { claim: "none" },
      };
  return { present: true, ...checkRuntimeSource(stagedDir, layout, options) };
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

// D2 owns the runtime adapter and its asset manifest. Packaging cross-checks the
// installed payload shape against it instead of keeping a competing schema.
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
    problems.push(
      "D2 runtime root mismatch: " + String(windows.root) + " != " + layout.installedRoot,
    );
  const covered = new Set([
    ...layout.profiles["local-media"].required,
    ...(layout.profiles["rtc-receiver"].required || []),
  ]);
  for (const relative of windows.required || [])
    if (!covered.has(relative)) problems.push("D2 requires an unpackaged asset: " + relative);
  if (windows.rights && !(windows.rights === "FFmpeg LGPL source/notices required; SDK-linked receiver excluded until vendor redistribution approval."))
    warnings.push("D2 windows.rights text changed; review packaging notices: " + windows.rights);
  return { problems, warnings, pending: false };
}

function checkStagedApp(appDir, { repoRoot = path.join(__dirname, "../.."), layout, contract, final = false } = {}) {
  const problems = [];
  const warnings = [];
  if (!fs.existsSync(appDir))
    return { present: false, problems: final ? ["staged application missing: " + appDir] : [], warnings, contract: { staged: [], pending: [] } };
  const scan = scanRequires(appDir, ["main.original.cjs", "entry.cjs"]);
  for (const item of scan.missing)
    problems.push("staged module missing: " + item.expected + " (required by " + item.from + ")");
  const result = checkContract(repoRoot, appDir, contract || loadContract(), { final });
  problems.push(...result.problems);
  const server = checkServerRuntimeContract(appDir, repoRoot, layout || loadLayout());
  problems.push(...server.problems);
  warnings.push(...server.warnings);
  for (const relative of walk(appDir)) {
    if (excludedName(path.basename(relative), layout || loadLayout()))
      problems.push("excluded vendor/private file in staged app: " + relative);
  }
  return { present: true, problems, warnings, contract: { staged: result.staged, pending: result.pending }, modulesScanned: scan.scanned.length };
}

function resolveOptions(argv) {
  const args = { json: false, final: false, allowVendorReceiver: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--json") args.json = true;
    else if (value === "--final") args.final = true;
    else if (value === "--allow-vendor-receiver") args.allowVendorReceiver = true;
    else if (value === "--source") args.source = argv[++index];
    else if (value === "--repo") args.repo = argv[++index];
    else if (value === "--app") args.app = argv[++index];
    else if (value === "--runtime") args.runtime = argv[++index];
  }
  return args;
}

function run(argv) {
  const args = resolveOptions(argv);
  const repoRoot = path.resolve(args.repo || path.join(__dirname, "../.."));
  const appDir = path.resolve(args.app || path.join(__dirname, "app"));
  const runtimeDir = path.resolve(args.runtime || path.join(__dirname, "runtime", "media-runtime"));
  const layout = loadLayout();
  const final = args.final || process.env[layout.finalEnv] === "1";
  const report = {
    schema: "uuuclass.windows-runtime-preflight/1",
    final,
    source: null,
    stagedRuntime: null,
    stagedApp: null,
    media: { claim: "none", encodeDecode: false, rtcReceiver: false },
    problems: [],
    warnings: [],
  };
  if (args.source) {
    const source = checkRuntimeSource(args.source, layout, {
      allowVendorReceiver: args.allowVendorReceiver,
    });
    report.source = { root: path.resolve(args.source), files: source.files, bytes: source.bytes };
    report.media = source.media;
    report.problems.push(...source.problems);
    report.warnings.push(...source.warnings);
  }
  const stagedRuntime = checkStagedRuntime(runtimeDir, layout, {
    allowVendorReceiver: args.allowVendorReceiver,
  });
  report.stagedRuntime = {
    root: runtimeDir,
    present: stagedRuntime.present,
    media: stagedRuntime.media,
  };
  report.problems.push(...(stagedRuntime.problems || []));
  report.warnings.push(...(stagedRuntime.warnings || []));
  if (!args.source && stagedRuntime.present) report.media = stagedRuntime.media;
  const stagedApp = checkStagedApp(appDir, { repoRoot, layout, final });
  report.stagedApp = {
    root: appDir,
    present: stagedApp.present,
    modulesScanned: stagedApp.modulesScanned || 0,
    contract: stagedApp.contract || { staged: [], pending: [] },
  };
  report.problems.push(...stagedApp.problems);
  report.warnings.push(...stagedApp.warnings);
  if (final && !stagedRuntime.present)
    report.problems.push("final build requires a staged media runtime payload");
  if (final && report.media.claim !== "local-encode-decode")
    report.problems.push("final build cannot claim media readiness without the local media profile");
  report.ok = report.problems.length === 0;
  report.claim = report.media.claim;
  return report;
}

function printReport(report, { json = false } = {}) {
  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return;
  }
  console.log("UUUCLASS windows runtime preflight");
  console.log("  final build      : " + (report.final ? "yes" : "no"));
  console.log("  media claim      : " + report.claim);
  console.log("  media runtime    : " + (report.stagedRuntime.present ? "present" : "absent"));
  console.log("  staged app       : " + (report.stagedApp.present ? "present" : "absent"));
  for (const warning of report.warnings) console.log("  warning: " + warning);
  for (const problem of report.problems) console.log("  problem: " + problem);
  console.log(report.ok ? "PREFLIGHT OK" : "PREFLIGHT FAILED");
}

if (require.main === module) {
  const args = resolveOptions(process.argv.slice(2));
  const report = run(process.argv.slice(2));
  printReport(report, { json: args.json });
  process.exit(report.ok ? 0 : 1);
}

module.exports = {
  LAYOUT_FILE,
  CONTRACT_FILE,
  APPROVAL_FILE,
  loadLayout,
  loadContract,
  vendorApproval,
  excludedName,
  walk,
  checkRuntimeSource,
  checkStagedRuntime,
  checkStagedApp,
  checkContract,
  checkServerRuntimeContract,
  scanRequires,
  run,
  printReport,
};
