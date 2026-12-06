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
    { staged: role, version, integration },
    null,
    2,
  ),
);
