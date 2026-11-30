"use strict";
// Startup cancellation fallback through the packaged entry: an enter result
// must load the intact app exactly once.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("entry loads the intact app once when startup update is cancelled", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-entry-fallback-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const appDir = path.join(dir, "app");
  fs.mkdirSync(path.join(appDir, "node_modules", "electron"), { recursive: true });
  const packaging = __dirname;
  for (const file of ["entry.cjs", "update-gate.cjs", "update-actions.cjs", "update-handoff.cjs", "update-state.cjs", "update-window.cjs", "update-window.html", "update-window-preload.cjs", "version-pointer.cjs", "atomgit-resolver.cjs"])
    fs.copyFileSync(path.join(packaging, file), path.join(appDir, file));
  fs.writeFileSync(
    path.join(appDir, "update-lifecycle.cjs"),
    '"use strict"; module.exports = { createUpdateLifecycle() { return { checkStartup: async () => ({ action: "enter" }), checkManual: async () => ({ action: "enter" }), menuItem: () => ({ label: "x" }) }; } };',
  );
  fs.writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ name: "uuuclass-teacher", version: "0.1.0", role: "teacher", main: "entry.cjs" }));
  fs.writeFileSync(path.join(appDir, "update-config.json"), "{}");
  fs.writeFileSync(
    path.join(appDir, "node_modules", "electron", "index.js"),
    '"use strict"; const path=require("node:path"); let userData=""; const base=process.env.ENTRY_TEST_BASE; const app={getPath(n){if(n==="appData")return base; if(n==="userData")return userData||base; return base;},setPath(n,v){if(n==="userData")userData=v;},getVersion(){return "0.1.0";},requestSingleInstanceLock(){return true;},quit(){},on(){},once(){},whenReady(){return Promise.resolve();}}; module.exports={app,dialog:{showMessageBox:async()=>({})},BrowserWindow:{getAllWindows:()=>[]}};',
  );
  fs.writeFileSync(
    path.join(appDir, "main.original.cjs"),
    '"use strict"; require("node:fs").writeFileSync(require("node:path").join(process.env.ENTRY_TEST_BASE, "entered.json"), JSON.stringify({ count: 1 }));',
  );
  const result = spawnSync(process.execPath, [path.join(appDir, "entry.cjs")], {
    cwd: appDir, env: { ...process.env, ENTRY_TEST_BASE: dir, UUUCLASS_TEST_NO_DIALOG: "1" }, encoding: "utf8", timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "entered.json"), "utf8")), { count: 1 });
});
