const fs = require("node:fs"),
  path = require("node:path");
function stageApplication(application) {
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
fs.writeFileSync(path.join(application,"MEDIA-RUNTIME.txt"),"Media source adapters are staged. Native media/SDK assets, server configuration and role-scoped RTC grants are not shipped or enabled. Teaching works without them. No live playback readiness is claimed.\n");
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
module.exports={stageApplication,buildPortable};
