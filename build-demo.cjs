const fs = require("node:fs"),
  path = require("node:path");
let lastIntegrationReport = { staged: [], pending: [] };

// Integration-time donor contract (packaging/windows/staging-contract.json).
// Donor files appear in the shared tree only after their owner head is composed,
// so this branch never copies their implementation: any entry that exists in the
// source tree must be staged, a present-but-unstaged file is an error, and a
// final build additionally requires every entry to exist.
function stageIntegration(
  application,
  { root = process.cwd(), final = process.env.UUUCLASS_FINAL_BUILD === "1" } = {},
) {
  const contract = JSON.parse(
    fs.readFileSync(path.join(__dirname, "packaging/windows/staging-contract.json"), "utf8"),
  );
  const staged = [];
  const pending = [];
  const missing = [];
  for (const entry of contract.integration || []) {
    const source = path.join(root, entry.source);
    if (!fs.existsSync(source)) {
      if (final && entry.required) missing.push(entry);
      else pending.push(entry);
      continue;
    }
    const destination = path.join(application, entry.destination);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
    staged.push(entry);
  }
  if (missing.length)
    throw new Error(
      "final staging requires donor files: " +
        missing.map((entry) => entry.source + " (" + entry.owner + ")").join(", "),
    );
  lastIntegrationReport = { staged, pending };
  return lastIntegrationReport;
}

function stageApplication(application, options = {}) {
fs.mkdirSync(application, { recursive: true });
for (const file of [
  "package.json",
  "main.cjs",
  "preload.cjs",
  "domain.cjs",
  "roster-import.cjs",
  "gateway.cjs",
  "thumbnails.cjs",
  "review.cjs",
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
  "server-profiles.cjs",
  "server-profile-ipc.cjs",
  "update-hooks.cjs",
])
  fs.copyFileSync(file, path.join(application, file));
fs.cpSync(
  "node_modules/codemirror",
  path.join(application, "node_modules/codemirror"),
  { recursive: true },
);
fs.mkdirSync(path.join(application, "integration"), { recursive: true });
for (const file of [
  "authority.mjs",
  "teacher-host.mjs",
  "student-client.mjs",
  "join-bundle.mjs",
])
  fs.copyFileSync(
    path.join("integration", file),
    path.join(application, "integration", file),
  );
fs.mkdirSync(path.join(application, "modules/classroom-transport"), {
  recursive: true,
});
fs.cpSync(
  "modules/classroom-transport/src",
  path.join(application, "modules/classroom-transport/src"),
  { recursive: true },
);
fs.mkdirSync(path.join(application, "deployment/business-relay"), { recursive: true });
fs.copyFileSync(
  "deployment/business-relay/frp-lifecycle.cjs",
  path.join(application, "deployment/business-relay/frp-lifecycle.cjs"),
);
// Only Windows runtime JS dependencies; no SDK binaries, fixtures, cache or Linux service.
fs.mkdirSync(path.join(application,"integration/media"),{recursive:true});
for(const file of ["app-main.mjs","coordinator.mjs","server-link.mjs","formal-client-runtime.mjs","windows-host.mjs","embedded-surface.mjs","live-grants.mjs","live-receiver.mjs"])
  fs.copyFileSync(path.join("integration/media",file),path.join(application,"integration/media",file));
fs.mkdirSync(path.join(application,"modules/local-screen-media/src"),{recursive:true});
for(const file of fs.readdirSync("modules/local-screen-media/src").filter(file=>file.endsWith(".mjs")))
  fs.copyFileSync(path.join("modules/local-screen-media/src",file),path.join(application,"modules/local-screen-media/src",file));
fs.writeFileSync(path.join(application,"MEDIA-RUNTIME.txt"),"Media source adapters are staged. The native media payload (owned LGPL FFmpeg + owned presenter/capturer) is staged separately by packaging/windows/stage-app.cjs under resources/media-runtime; when it is absent, teaching works and media capture/playback is unavailable. No RTC receiver, vendor SDK, server configuration or role-scoped grant is shipped. No live playback/RTC readiness is claimed here.\n");
const lock = require("./package-lock.json");
for (const [location, info] of Object.entries(lock.packages)) {
  if (
    !location ||
    info.dev ||
    location === "node_modules/electron" ||
    !fs.existsSync(location)
  )
    continue;
  fs.cpSync(location, path.join(application, location), { recursive: true });
}
stageIntegration(application, options);
return application;
}
function buildPortable() {
const target = path.resolve("demo/UUUCLASS");
const buildRoot = path.resolve("demo");
if (path.dirname(target) !== buildRoot)
  throw Error("Unexpected demo output path");
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
fs.cpSync("node_modules/electron/dist", path.join(target, "runtime"), {
  recursive: true,
});
const application = path.join(target,"runtime/resources/app");
stageApplication(application);
fs.cpSync("notices", path.join(target, "notices"), { recursive: true });
for (const role of ["teacher", "student"])
  fs.writeFileSync(
    path.join(target, role + ".cmd"),
    '@echo off\r\nstart "UUUCLASS" "%~dp0runtime\\electron.exe" ' +
      (role === "student" ? "--role=student" : "") +
      "\r\n",
  );
fs.writeFileSync(
  path.join(target, "README.txt"),
  "UUUCLASS Windows local teaching demonstration\r\nDouble-click teacher.cmd or student.cmd. No Node.js setup is required in this portable package.\r\nLocal windows share one authority process. No cross-device communication.\r\nData is stored in the Windows user application-data directory.\r\nThis demonstration is not a production installer or independent acceptance.\r\n",
);
console.log(target);


return target;
}
if(require.main===module)buildPortable();
module.exports={stageApplication,buildPortable,stageIntegration,lastIntegrationReport:()=>lastIntegrationReport};
