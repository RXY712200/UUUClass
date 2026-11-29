"use strict";
// Stage a provisional Electron app for electron-builder. No final product.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const out = path.resolve(__dirname, "app");
const role = process.env.UUUCLASS_ROLE || "teacher";
if (!["teacher", "student"].includes(role)) throw new Error("invalid role");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const file of ["main.cjs", "preload.cjs", "domain.cjs", "roster-import.cjs",
  "gateway.cjs", "thumbnails.cjs", "review.cjs", "index.html", "desktop.css",
  "ui.js", "preview.js", "css-policy.cjs"]) {
  fs.copyFileSync(path.join(root, file), path.join(out, file === "main.cjs" ? "main.original.cjs" : file));
}
fs.copyFileSync(path.join(__dirname, "entry.cjs"), path.join(out, "entry.cjs"));
fs.copyFileSync(path.join(__dirname, "update-gate.cjs"), path.join(out, "update-gate.cjs"));
for (const file of ["authority.mjs", "teacher-host.mjs", "student-client.mjs", "join-bundle.mjs"]) {
  fs.mkdirSync(path.join(out, "integration"), { recursive: true });
  fs.copyFileSync(path.join(root, "integration", file), path.join(out, "integration", file));
}
fs.cpSync(path.join(root, "modules/classroom-transport/src"), path.join(out, "modules/classroom-transport/src"), { recursive: true });
fs.cpSync(path.join(root, "notices"), path.join(out, "notices"), { recursive: true });
if (process.env.UUUCLASS_SKIP_DEP_COPY === "1") {
  console.warn("WARNING: dependency copy explicitly skipped; installer is build-only");
} else if (fs.existsSync(path.join(root, "node_modules"))) {
  fs.cpSync(path.join(root, "node_modules"), path.join(out, "node_modules"), { recursive: true });
} else {
  console.warn("WARNING: node_modules absent; staged app is incomplete for runtime");
}
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const deps = { ...pkg.dependencies };
const electronVersion = deps.electron;
delete deps.electron;
fs.writeFileSync(path.join(out, "package.json"), JSON.stringify({
  name: "uuuclass", version: pkg.version, private: true, role,
  main: "entry.cjs", dependencies: deps,
  devDependencies: electronVersion ? { electron: electronVersion } : {},
}, null, 2));
console.log(out);
