"use strict";
// Packaged entrypoint: single instance, one bounded startup update attempt,
// then the intact application. Manual check is available from the app menu.
const { app, dialog, BrowserWindow } = require("electron");
const { createUpdateActions } = require("./update-actions.cjs");
const pkg = require("./package.json");

const role = pkg.role || process.env.UUUCLASS_ROLE || "teacher";
const actions = createUpdateActions({ app, dialog, role, dir: __dirname });

function enterApp() {
  process.argv.push(role);
  require("./main.original.cjs");
}

if (!app.requestSingleInstanceLock()) {
  // A second launch must not run a second update attempt; just exit.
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
      let result;
      try {
        result = await actions.check({ manual: false });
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
