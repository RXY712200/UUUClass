"use strict";
// Packaged entrypoint: mandatory bounded update attempt, then the intact app.
const { app, dialog } = require("electron");
const { runStartupGate } = require("./update-gate.cjs");

async function start() {
  let result = { action: "enter", notice: "更新服务未配置，已进入当前版本。" };
  const url = process.env.UUUCLASS_UPDATE_FEED;
  const key = process.env.UUUCLASS_UPDATE_PUBLIC_KEY;
  const pkg = require("./package.json");
  const role = pkg.role || process.env.UUUCLASS_ROLE || "teacher";
  if (url && key) {
    result = await runStartupGate({
      currentVersion: app.getVersion(),
      role,
      arch: process.arch === "arm64" ? "arm64" : "x64",
      metadataUrl: url,
      allowedHosts: (process.env.UUUCLASS_UPDATE_HOSTS || "").split(",").filter(Boolean),
      trustedPublicKeyPem: key,
      applyUpdate: async () => {
        // Shipping hook: verify Authenticode publisher before launching the
        // installer. The provisional package has no signing certificate.
        throw new Error("installer publisher verification not provisioned");
      },
    });
  }
  if (result.notice && process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
    await dialog.showMessageBox({ type: "warning", title: "UUUCLASS 更新", message: result.notice, buttons: ["确定"] });
  }
  if (result.action === "restart") {
    app.relaunch();
    app.exit(0);
    return;
  }
  process.argv.push(role);
  require("./main.original.cjs");
}

app.whenReady().then(start).catch(async (error) => {
  try { await dialog.showMessageBox({ type: "warning", title: "UUUCLASS", message: "更新检查异常，已进入当前版本。" }); } catch {}
  process.argv.push(role);
  require("./main.original.cjs");
});
