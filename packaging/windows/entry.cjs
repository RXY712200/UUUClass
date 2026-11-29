"use strict";
// Packaged entrypoint: fixed packaged role, explicit role-scoped user data,
// one bounded startup update attempt, then the intact application.
const fs = require("node:fs");
const path = require("node:path");
const { app, dialog, BrowserWindow } = require("electron");
const { createUpdateLifecycle } = require("./update-lifecycle.cjs");
const pkg = require("./package.json");

const ROLE = pkg.role === "student" ? "student" : "teacher";

// The package owns the role. Remove any conflicting --role argument and pin the
// environment value so neither argv nor a caller environment can switch it.
process.argv = process.argv.filter((value) => !/^--role(?:=|$)/.test(value));
process.argv.push("--role=" + ROLE);
process.env.UUUCLASS_ROLE = ROLE;
// Lets shared main skip its duplicate single-instance bootstrap (D1-HOOKS.md).
process.env.UUUCLASS_PACKAGED_ENTRY = "1";

// Explicit, stable, role-scoped user data before the single-instance lock and
// the update gate. An explicitly authorized test directory may override it.
function resolveUserData() {
  const override = process.env.UUUCLASS_TEST_USER_DATA || "";
  if (override) return override;
  const argument = process.argv.find((value) => value.startsWith("--user-data-dir="));
  if (argument) return argument.slice("--user-data-dir=".length);
  const base = app.getPath("appData");
  return path.join(base, ROLE === "teacher" ? "uuuclass-teacher" : "uuuclass-student");
}
const USER_DATA = resolveUserData();
app.setPath("userData", USER_DATA);
try {
  fs.mkdirSync(USER_DATA, { recursive: true });
} catch {}

// One lifecycle for startup and every future manual entry point. D1 reads it
// from globalThis.__uuuclassUpdates inside the product menu template; no second
// controller is created there.
const updates = createUpdateLifecycle({
  app,
  dialog,
  role: ROLE,
  dir: __dirname,
  // D1 defines this global once the product knows whether a classroom is
  // active; until then manual checks fail closed (unknown state).
  onProgress: (progress) => {
    try {
      const win = BrowserWindow.getAllWindows()[0];
      if (!win || typeof win.setProgressBar !== "function") return;
      if (progress && progress.done) win.setProgressBar(-1);
      else if (progress && progress.total) win.setProgressBar(Math.min(1, progress.received / progress.total));
    } catch {}
  },
  canUpdate: async () => {
    const probe = globalThis.__uuuclassCanUpdate;
    if (typeof probe !== "function") return null;
    try {
      return await probe();
    } catch {
      return null;
    }
  },
});
globalThis.__uuuclassUpdates = updates;

function writeRoleMarker() {
  try {
    fs.writeFileSync(
      path.join(USER_DATA, "packaged-role.json"),
      JSON.stringify({ role: ROLE, version: app.getVersion(), userData: USER_DATA }),
    );
  } catch {}
}

function enterApp() {
  require("./main.original.cjs");
}

if (!app.requestSingleInstanceLock()) {
  // One bootstrap owner: a second launch never runs another update attempt.
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });

  app
    .whenReady()
    .then(async () => {
      writeRoleMarker();
      let result;
      try {
        result = await updates.checkStartup();
      } catch {
        result = { action: "enter", notice: "更新检查失败，已进入当前版本。" };
      }
      if (result.notice && process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
        try {
          await dialog.showMessageBox({
            type: "warning",
            title: "UUUCLASS 更新",
            message: result.notice,
            buttons: ["确定"],
          });
        } catch {}
      }
      if (result.action === "restart") return; // the installer relaunches the new version
      enterApp();
    })
    .catch(async () => {
      writeRoleMarker();
      if (process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
        try {
          await dialog.showMessageBox({
            type: "warning",
            title: "UUUCLASS",
            message: "更新检查失败，已进入当前版本。",
            buttons: ["确定"],
          });
        } catch {}
      }
      enterApp();
    });
}
