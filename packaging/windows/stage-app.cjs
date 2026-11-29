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
fs.copyFileSync(path.join(__dirname, "update-actions.cjs"), path.join(out, "update-actions.cjs"));
fs.copyFileSync(path.join(__dirname, "update-handoff.cjs"), path.join(out, "update-handoff.cjs"));
fs.copyFileSync(path.join(__dirname, "update-install-handoff.cjs"), path.join(out, "update-install-handoff.cjs"));
fs.writeFileSync(
  path.join(out, "update-config.json"),
  JSON.stringify({
    feedUrl: process.env.UUUCLASS_UPDATE_FEED || "",
    publicKeyPem: process.env.UUUCLASS_UPDATE_PUBLIC_KEY || "",
    allowedHosts: process.env.UUUCLASS_UPDATE_HOSTS || "",
  }, null, 2),
);
for (const file of ["authority.mjs", "teacher-host.mjs", "student-client.mjs", "join-bundle.mjs"]) {
  fs.mkdirSync(path.join(out, "integration"), { recursive: true });
  fs.copyFileSync(path.join(root, "integration", file), path.join(out, "integration", file));
}
fs.cpSync(path.join(root, "modules/classroom-transport/src"), path.join(out, "modules/classroom-transport/src"), { recursive: true });
fs.cpSync(path.join(root, "notices"), path.join(out, "notices"), { recursive: true });
if (process.env.UUUCLASS_SKIP_DEP_COPY === "1") {
  console.warn("WARNING: dependency copy explicitly skipped; installer is build-only");
} else {
  const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  let copied = 0;
  for (const [location, info] of Object.entries(lock.packages || {})) {
    if (!location || info.dev) continue;
    if (location === "node_modules/electron" || location.startsWith("node_modules/electron/")) continue;
    if (location.startsWith("node_modules/electron-builder")) continue;
    if (location.startsWith("node_modules/playwright")) continue;
    const src = path.join(root, location);
    if (!fs.existsSync(src)) throw new Error("missing production dependency: " + location);
    fs.cpSync(src, path.join(out, location), { recursive: true });
    copied += 1;
  }
  if (copied === 0) throw new Error("no production dependencies staged");
  console.log("staged production dependency entries=" + copied);
}
fs.writeFileSync(path.join(out, "version.txt"), process.env.UUUCLASS_VERSION || JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version);
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const deps = { ...pkg.dependencies };
const electronVersion = deps.electron;
delete deps.electron;
fs.writeFileSync(path.join(out, "package.json"), JSON.stringify({
  name: "uuuclass-" + role, version: process.env.UUUCLASS_VERSION || pkg.version, private: true, role,
  productName: role === "teacher" ? "UUUCLASS Teacher" : "UUUCLASS Student",
  main: "entry.cjs", dependencies: deps,
  devDependencies: electronVersion ? { electron: electronVersion } : {},
}, null, 2));
console.log(out);
