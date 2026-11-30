"use strict";
// Packaged entrypoint: fixed packaged role, explicit role-scoped user data,
// one independent startup update window before the role product, then the
// intact application. The window is packaging-owned; the product never sees it.
const fs = require("node:fs");
const path = require("node:path");
const { app, dialog, BrowserWindow, ipcMain } = require("electron");
const { createUpdateLifecycle } = require("./update-lifecycle.cjs");
const { createUpdateWindow, DEFAULT_NOTICE_MS } = require("./update-window.cjs");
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
  // Finish/run-after-install must not keep using the bootstrap directory that
  // is removed when the installer exits. Future child processes use role-owned
  // runtime temp; this never changes the user's system environment.
  const runtimeTemp = path.join(USER_DATA, "temp");
  fs.mkdirSync(runtimeTemp, { recursive: true });
  app.setPath("temp", runtimeTemp);
  process.env.TEMP = runtimeTemp;
  process.env.TMP = runtimeTemp;
} catch {}

const NOTICE_MS = (() => {
  const value = Number(process.env.UUUCLASS_UPDATE_NOTICE_MS);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_NOTICE_MS;
})();

// The startup window is created inside whenReady; the controller may report
// state earlier, so every update is guarded and the last state is re-sent once
// the window can receive it.
let updateWindow = null;

function reportStatus(status) {
  try {
    if (updateWindow) updateWindow.status(status);
  } catch {}
}
// One lifecycle for the startup window and every future manual entry point. D1
// reads it from globalThis.__uuuclassUpdates inside the product menu template;
// no second controller is created there.
const updates = createUpdateLifecycle({
  app,
  dialog,
  role: ROLE,
  dir: __dirname,
  // D1 defines this global once the product knows whether a classroom is
  // active; until then manual checks fail closed (unknown state).
  onStatus: reportStatus,
  onProgress: (progress) => {
    try {
      const win = BrowserWindow.getAllWindows()[0];
      if (win && typeof win.setProgressBar === "function") {
        if (progress && progress.done) win.setProgressBar(-1);
        else if (progress && progress.total)
          win.setProgressBar(Math.min(1, progress.received / progress.total));
      }
    } catch {}
    try {
      if (updateWindow) updateWindow.progress(progress);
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

let entered = false;
function enterApp() {
  if (entered) return;
  entered = true;
  // Closing the only window before async product initialization completes
  // triggers Electron's default window-all-closed quit. Retain it until the
  // installed application's first window exists, then finish the handoff.
  app.once("browser-window-created", (_event, window) => {
    setImmediate(() => {
      try { if (!window.isDestroyed() && updateWindow) updateWindow.close(); } catch {}
    });
  });
  require("./main.original.cjs");
}

// A clean entry (current version, newer local build, no published version, or a
// build without update configuration) must not delay the classroom UI.
function isCleanEntry(result) {
  if (!result) return true;
  if (result.current === true) return true;
  if (result.warning === "local-newer") return true;
  if (result.configured === false) return true;
  return result.reason === "no-version";
}

async function finishStartup(result) {
  if (result && result.action === "restart") return; // installer relaunches the new version
  if (isCleanEntry(result)) {
    enterApp();
    return;
  }
  const notice = (result && result.notice) || "更新检查失败，已进入当前版本。";
  if (updateWindow && updateWindow.visible) {
    // Bounded notice inside the same window; no modal dialog blocks startup.
    await updateWindow.notice(notice);
    enterApp();
    return;
  }
  if (process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
    try {
      await dialog.showMessageBox({
        type: "warning",
        title: "UUUCLASS 更新",
        message: notice,
        buttons: ["确定"],
      });
    } catch {}
  }
  enterApp();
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
      updateWindow = createUpdateWindow({
        BrowserWindow,
        ipcMain,
        dir: __dirname,
        noticeMs: NOTICE_MS,
      });
      // Electron emits "before-quit" before it closes windows, so a mandatory
      // install is not blocked by the window's own close protection.
      try {
        app.once("before-quit", () => {
          try {
            if (updateWindow) updateWindow.allowClose();
          } catch {}
        });
      } catch {}
      writeRoleMarker();
      let result;
      try {
        result = await updates.checkStartup();
      } catch {
        result = { action: "enter", notice: "更新检查失败，已进入当前版本。" };
      }
      await finishStartup(result);
    })
    .catch(async () => {
      writeRoleMarker();
      try {
        await finishStartup({ action: "enter", notice: "更新检查失败，已进入当前版本。" });
      } catch {
        enterApp();
      }
    });
}
