// Minimal Electron main for exercising the real student preload/renderer media
// lifecycle without a provider or native SDK. It is a test harness, not a
// production composition: classroom commands are synthetic and no live media
// readiness is claimed.
const path = require("node:path");
const {app, BrowserWindow, ipcMain} = require("electron");

app.setPath("userData", process.env.MEDIA_TEST_DATA || path.join(__dirname, ".media-test-data"));
let win = null;
app.whenReady().then(async () => {
  ipcMain.handle("command", (_event, op) => {
    if (op === "state") return {classes: [], library: [], identity: null, challenge: null};
    return {ok: true};
  });
  ipcMain.handle("app-version", () => "0.1.0-test");
  ipcMain.handle("is-remote-student", () => true);
  ipcMain.handle("join-status", () => ({phase: "ready", message: "synthetic test classroom", archived: false, unresolved: {}}));
  ipcMain.handle("apply-window-policy", () => true);
  ipcMain.handle("media-frame-ack", (_event, key) => {
    globalThis.__mediaAck = (globalThis.__mediaAck || 0) + 1;
    globalThis.__mediaAckKey = key;
    return true;
  });
  ipcMain.handle("media-control", (_event, op) => (op === "state" ? {state: "assigned", mode: "formal"} : null));
  win = new BrowserWindow({
    width: 1000, height: 700, show: true,
    webPreferences: {
      preload: path.join(__dirname, "../../../preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  globalThis.__win = win;
  await win.loadFile(path.join(__dirname, "../../../index.html"), {query: {role: "student"}});
});
app.on("window-all-closed", () => app.quit());
