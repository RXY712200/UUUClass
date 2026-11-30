"use strict";
// Stage the packaged application for electron-builder.
// The shared staging contract lives in build-demo.cjs (stageApplication); this
// script only adds the packaging entry/updater files, notices, version marker,
// the role-specific package manifest and the media payload. It never re-lists
// application files.
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const out = path.resolve(__dirname, "app");
const role = process.env.UUUCLASS_ROLE || "teacher";
if (!["teacher", "student"].includes(role)) throw new Error("invalid role");

const layout = require("./runtime-layout.json");
const { checkPayload, readApproval } = require("./runtime-preflight.cjs");

const mode = process.env[layout.modeEnv] || "candidate";
if (!["candidate", "public", "operator"].includes(mode))
  throw new Error("invalid " + layout.modeEnv + ": " + mode);
const final = process.env[layout.finalEnv] === "1";
const roleDefinition = layout.roles[role];
if (mode === "operator" && !(roleDefinition.rtcProfiles || []).includes("rtc-runtime"))
  throw new Error("role " + role + " has no RTC runtime profile");

process.chdir(root);
const { stageApplication, lastIntegrationReport } = require(path.join(root, "build-demo.cjs"));
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// Canonical staging closure (application, integration, media adapters,
// deployment helper, notices are added below, production dependencies).
stageApplication(out);
const integration = lastIntegrationReport();

// main.cjs becomes the original main; entry.cjs is the packaged entrypoint.
fs.renameSync(path.join(out, "main.cjs"), path.join(out, "main.original.cjs"));
for (const file of ["entry.cjs", "update-gate.cjs", "update-actions.cjs", "update-handoff.cjs", "update-lifecycle.cjs", "update-state.cjs", "update-window.cjs", "update-window.html", "update-window-preload.cjs", "version-pointer.cjs", "atomgit-resolver.cjs"]) {
  fs.copyFileSync(path.join(__dirname, file), path.join(out, file));
}
fs.cpSync(path.join(root, "notices"), path.join(out, "notices"), { recursive: true });

// Native media payload. The source tree is an explicit local path (never the
// repository, never a secret CLI argument in normal use) and may be either the
// payload root or a pack root containing media-runtime/. The staged directory is
// installed as <install dir>/resources/media-runtime, the path the product
// adapter resolves.
const approval = readApproval(__dirname, layout);
const runtimeRoot = path.join(__dirname, "runtime");
const runtimeOut = path.join(runtimeRoot, layout.installedRoot);
fs.rmSync(runtimeRoot, { recursive: true, force: true });
fs.mkdirSync(runtimeOut, { recursive: true });
const runtimeSource = process.env[layout.sourceEnv] || "";
let media = { staged: false, claim: "none", files: 0, bytes: 0, rtc: "none" };
if (runtimeSource) {
  const report = checkPayload(runtimeSource, layout, { approval, mode });
  if (!report.ok) {
    console.error("media runtime rejected:\n  " + report.problems.join("\n  "));
    process.exit(1);
  }
  if (mode === "operator" && !report.rtc.present) {
    console.error("operator build requires the complete RTC runtime payload");
    process.exit(1);
  }
  fs.cpSync(report.root, runtimeOut, { recursive: true });
  media = {
    staged: true,
    claim: report.claim,
    files: report.files,
    bytes: report.bytes,
    rtc: report.rtc.claim,
  };
  fs.writeFileSync(
    path.join(out, "MEDIA-RUNTIME.txt"),
    "Native media payload staged at resources/media-runtime (" +
      report.files +
      " files, " +
      report.bytes +
      " bytes). Media claim: " +
      report.claim +
      ". " +
      (report.rtc.present
        ? "Vendor RTC runtime included for a recorded distribution scope (" +
          (approval && approval.mode === "public-approved"
            ? "approved public bundle"
            : "private operator deployment") +
          "); this build is an operational runtime package."
        : "RTC receiver and vendor SDK are not included. Generic teaching and local screen mode work without them; RTC receive requires an operator-provisioned runtime at resources/media-runtime, documented in packaging/windows/RUNTIME.md.") +
      " Notices and corresponding FFmpeg source are inside resources/media-runtime/{notices,source} when present.\n",
  );
  fs.writeFileSync(
    path.join(out, "notices", "MEDIA-RUNTIME-NOTICES.md"),
    "Native media payload notices and corresponding FFmpeg source are shipped inside\nresources/media-runtime/notices and resources/media-runtime/source.\n" +
      (report.rtc.present
        ? "The Volcengine RTC runtime is included only under a recorded approval; see\npackaging/windows/runtime-notices/RIGHTS-RTC.md and EXCLUDED-VENDOR.md.\n"
        : "") +
      "See packaging/windows/RUNTIME.md and packaging/windows/runtime-notices/SOURCE-OFFER.md.\n",
  );
} else if (final || mode === "operator") {
  throw new Error(
    (mode === "operator" ? "operator pack" : "final build") +
      " requires " +
      layout.sourceEnv +
      " (native media payload)",
  );
} else {
  fs.writeFileSync(
    path.join(runtimeOut, "README.txt"),
    "No native media runtime is included in this development build.\n" +
      "Teaching works without it; media capture/playback and RTC receive are unavailable.\n" +
      "Set " +
      layout.sourceEnv +
      " to a reviewed runtime tree for a media-capable build.\n",
  );
}

fs.writeFileSync(
  path.join(out, "update-config.json"),
  JSON.stringify(
    {
      versionPointerUrl:
        process.env.UUUCLASS_UPDATE_VERSION_POINTER ||
        "https://quiveld.com/assets/updates/uuuclass/version.txt",
      feedUrl: process.env.UUUCLASS_UPDATE_FEED || "",
      publicKeyPem: process.env.UUUCLASS_UPDATE_PUBLIC_KEY || "",
      allowedHosts: process.env.UUUCLASS_UPDATE_HOSTS || "",
    },
    null,
    2,
  ),
);

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = process.env.UUUCLASS_VERSION || pkg.version;
const deps = { ...pkg.dependencies };
const electronVersion = deps.electron;
delete deps.electron;
fs.writeFileSync(path.join(out, "version.txt"), version);
fs.writeFileSync(
  path.join(out, "package.json"),
  JSON.stringify(
    {
      name: "uuuclass-" + role,
      description: "UUUCLASS " + (role === "teacher" ? "teacher" : "student") + " desktop application",
      author: "UUUCLASS",
      version,
      private: true,
      role,
      productName: role === "teacher" ? "UUUCLASS Teacher" : "UUUCLASS Student",
      main: "entry.cjs",
      dependencies: deps,
      devDependencies: electronVersion ? { electron: electronVersion } : {},
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify(
    { staged: role, version, mode, final, integration, media, approval: approval ? approval.mode : null },
    null,
    2,
  ),
);
