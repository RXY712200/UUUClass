const { app, BrowserWindow, ipcMain, Menu, dialog, shell, nativeImage, powerMonitor, clipboard } = require("electron");
const { createDiagnostics } = require("./diagnostics.cjs");
const { createMaintenance } = require("./maintenance.cjs");
const { registerMaintenanceIpc } = require("./maintenance-ipc.cjs");
const { registerStudentMaintenanceIpc } = require("./student-maintenance-ipc.cjs");
const { loadStore, storePath, startupRouting } = require("./server-profiles.cjs");
const { registerServerProfileIpc } = require("./server-profile-ipc.cjs");
const { createUpdateHooks } = require("./update-hooks.cjs");
const { saveMaterialFile, materialFile } = require("./material-cache.cjs");
const path = require("node:path");
const fs = require("node:fs");
const { Classroom } = require("./domain.cjs");
const {
  saveTempSnapshot,
  saveManualSnapshot,
  readStatisticsFile,
  renderStatisticsHtml,
  createStatisticsScheduler,
  createPromptBookkeeper,
  hasStatisticsWork,
} = require("./statistics.cjs");
const { readSourceFile, writeSourceFile } = require("./local-source.cjs");
const { FrpLifecycle } = require("./deployment/business-relay/frp-lifecycle.cjs");
let service, gateway, transportHost, authority, studentProxy, teacherCertificatePem, joinBundleModule;
let relayController = null;
let diagnostics = null;
let maintenance = null;
let serverProfileStoreFile = "";
let serverProfileStartup = null;
let relayQuitStarted = false;
const relayState = { requested: false, ready: false, error: "", endpoint: "", route: "" };
const roles = new Map();
// Automated GUI acceptance must never write into the owner's real application
// data directory, even when a launcher ignores Chromium's user-data switch.
if (process.env.UUUCLASS_TEST_USER_DATA) {
  app.setPath("userData", path.resolve(process.env.UUUCLASS_TEST_USER_DATA));
}
if (!process.env.UUUCLASS_PACKAGED_ENTRY && !app.requestSingleInstanceLock()) app.quit();
const argv = process.argv.slice(1);
function argValue(name, envName) {
  const prefix = `--${name}=`;
  const found = argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : envName ? process.env[envName] : "";
}
// A student application process joins a teacher-owned authority through a
// teacher-provided join bundle. Without one it keeps the local window mode.
const joinFile = argValue("join-file", "UUUCLASS_JOIN_FILE");
const explicitRole = argValue("role", "UUUCLASS_ROLE");
let mediaMain=null, remoteMedia=null;
let studentThumbnails=null;
const explicitStudent = explicitRole === "student";
const remoteStudent = !!joinFile || explicitStudent;
const transportPort = Number.parseInt(
  argValue("transport-port", "UUUCLASS_TRANSPORT_PORT") || "0",
  10,
);
const transportHostName =
  argValue("transport-host", "UUUCLASS_TRANSPORT_HOST") || "127.0.0.1";
let tlsCertPath = argValue("tls-cert", "UUUCLASS_TLS_CERT");
let tlsKeyPath = argValue("tls-key", "UUUCLASS_TLS_KEY");
let publicEndpoint = argValue("public-endpoint", "UUUCLASS_PUBLIC_ENDPOINT");
let transportRoute = argValue("route", "UUUCLASS_ROUTE");
let relayConfigPath = argValue("relay-config", "UUUCLASS_RELAY_CONFIG");
let mediaSdkDirectory = argValue("media-sdk-dir", "UUUCLASS_MEDIA_SDK_DIR");
let mediaHelperPath = argValue("media-helper", "UUUCLASS_MEDIA_HELPER");
let frpcPath = argValue("frpc", "UUUCLASS_FRPC");
const packagedRuntimeRoot = app.isPackaged ? path.join(process.resourcesPath, "media-runtime") : "";
let statsPrompted = createPromptBookkeeper();
const statisticsEligible = new Set();
function statisticsTempDir() {
  return path.join(app.getPath("userData"), "statistics-temp");
}
function currentClassroom() {
  try {
    return service?.s?.classes?.at(-1) || null;
  } catch {
    return null;
  }
}
function shouldPromptStatistics(c) {
  return !!c && statisticsEligible.has(c.id) && hasStatisticsWork(c) && statsPrompted.shouldPrompt(c.id);
}
async function saveStatisticsDialog(win) {
  const current = currentClassroom();
  if (!current) throw Error("没有可保存的课堂统计");
  const result = await dialog.showSaveDialog(win || undefined, {
    title: "保存学生统计文件",
    defaultPath: "uuuclass-statistics-" + current.id.slice(0, 8) + ".json",
    filters: [{ name: "学生统计 JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return { saved: false };
  saveManualSnapshot(result.filePath, current);
  return { saved: true, path: result.filePath };
}
function showStatisticsWindow(statistics) {
  const viewer = new BrowserWindow({
    width: 1080,
    height: 720,
    title: "学生统计（只读）",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  viewer.setMenu(null);
  viewer.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  viewer.loadURL(
    "data:text/html;charset=utf-8," + encodeURIComponent(renderStatisticsHtml(statistics)),
  );
  return viewer;
}
async function openStatisticsDialog(win) {
  const result = await dialog.showOpenDialog(win || undefined, {
    title: "打开学生统计文件（只读）",
    properties: ["openFile"],
    filters: [{ name: "学生统计 JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePaths?.length) return { opened: false };
  const statistics = readStatisticsFile(result.filePaths[0]);
  showStatisticsWindow(statistics);
  return { opened: true, path: result.filePaths[0] };
}
async function confirmDirtyForUpdate(win) {
  if (!win || !win.__localDirty) return true;
  const { response } = await dialog.showMessageBox(win, {
    type: "question",
    title: "更新前保存",
    message: "当前学生草稿尚未保存。更新前必须保存或放弃更改。",
    buttons: ["保存并继续", "放弃更改并继续", "取消更新"],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  if (response === 2) return false;
  if (response === 1) {
    // Do not erase the dirty flag before shutdown is actually committed. If
    // the update aborts while this window stays alive, the edits still count.
    return true;
  }
  return await new Promise((resolve) => {
    win.__updateSaveResolve = resolve;
    win.webContents.send("local-save-and-close");
    setTimeout(() => {
      if (win.__updateSaveResolve === resolve) {
        win.__updateSaveResolve = null;
        resolve(false);
      }
    }, 60_000).unref?.();
  });
}
async function promptStatisticsSave(win) {
  const current = currentClassroom();
  if (!shouldPromptStatistics(current)) return "skipped";
  const { response } = await dialog.showMessageBox(win || undefined, {
    type: "question",
    title: "保存学生统计",
    message: "是否保存本次课堂的学生统计文件？",
    detail: "统计文件只用于历史查看，不包含可恢复的课堂或练习源码。",
    buttons: ["保存统计文件…", "不保存", "取消"],
    defaultId: 0,
    cancelId: 2,
  });
  if (response === 2) return statsPrompted.record(current.id, "cancel");
  if (response === 0) {
    try {
      const result = await saveStatisticsDialog(win);
      if (!result.saved) return statsPrompted.record(current.id, "cancel");
      return statsPrompted.record(current.id, "saved");
    } catch (error) {
      await dialog.showMessageBox(win || undefined, {
        type: "warning",
        title: "保存失败",
        message: "统计文件保存失败：" + error.message,
        buttons: ["确定"],
      });
      return statsPrompted.record(current.id, "error");
    }
  }
  return statsPrompted.record(current.id, "skipped");
}
function registerLocalSourceIpc() {
  const studentWindow = (event) => {
    if (event.senderFrame !== event.sender.mainFrame) throw Error("Frame access denied");
    if (roles.get(event.sender.id) !== "student") throw Error("Student only");
    return roles.get(event.sender.id);
  };
  if (!remoteStudent)
    ipcMain.handle("join-status", (event) => {
      studentWindow(event);
      return {
        enabled: false,
        phase: "local",
        message: "本地演示课堂：不涉及跨设备连接",
        unresolved: { expired: 0, rejected: 0, quarantined: 0 },
      };
    });
  function droppedPath(value, extensions, maxBytes) {
    if (typeof value !== "string" || !value || value.length > 4096) throw Error("无效的拖放文件");
    const target = path.resolve(value);
    if (!extensions.includes(path.extname(target).toLowerCase())) throw Error("不支持的文件类型");
    const stat = fs.statSync(target);
    if (!stat.isFile() || stat.size > maxBytes) throw Error("文件过大或不是普通文件");
    return target;
  }
  ipcMain.handle("local-open", async (event, dropped) => {
    studentWindow(event);
    let filePath = null;
    if (dropped !== undefined) filePath = droppedPath(dropped, [".html", ".htm", ".css"], 5 * 1024 * 1024);
    else {
      const result = await dialog.showOpenDialog({
        title: "打开本地源代码",
        properties: ["openFile"],
        filters: [
          { name: "网页或样式", extensions: ["html", "htm", "css"] },
        ],
      });
      if (result.canceled || !result.filePaths?.length) return null;
      filePath = result.filePaths[0];
    }
    return readSourceFile(filePath);
  });
  ipcMain.handle("read-local-image", async (event, dropped) => {
    studentWindow(event);
    let file;
    if (dropped !== undefined) file = droppedPath(dropped, [".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"], 40 * 1024 * 1024);
    else {
      const picked = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }] });
      if (picked.canceled || !picked.filePaths[0]) return null;
      file = picked.filePaths[0];
    }
    if (fs.statSync(file).size > 40 * 1024 * 1024) throw Error("Local image too large");
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) throw Error("Unsupported or corrupted image");
    return { name: path.basename(file), dataUrl: "data:image/png;base64," + image.toPNG().toString("base64") };
  });
  ipcMain.handle("local-save", async (event, value) => {
    studentWindow(event);
    if (!value || typeof value.filePath !== "string") throw Error("缺少保存路径");
    return writeSourceFile(value.filePath, value);
  });
  ipcMain.handle("local-save-as", async (event, value) => {
    studentWindow(event);
    const result = await dialog.showSaveDialog({
      title: "保存本地源代码",
      defaultPath: (value?.suggestedName || "exercise") + ".html",
      filters: [{ name: "网页文件", extensions: ["html"] }],
    });
    if (result.canceled || !result.filePath) return null;
    if (value?.cssMode === "external") {
      const sibling = path.join(path.dirname(result.filePath), require("./css-policy.cjs").validateCSSFilename(value.cssFilename));
      if (fs.existsSync(sibling)) {
        const answer = await dialog.showMessageBox({type:"warning", message:"同名 CSS 文件已存在，是否覆盖？", detail:sibling, buttons:["覆盖", "取消"], defaultId:1, cancelId:1});
        if (answer.response !== 0) return null;
      }
    }
    return writeSourceFile(result.filePath, value || {});
  });
  ipcMain.handle("local-discard", async (event) => {
    studentWindow(event);
    const { response } = await dialog.showMessageBox({
      type: "question",
      title: "未保存的本地修改",
      message: "当前文档有未保存的本地修改。",
      buttons: ["保存", "不保存", "取消"],
      defaultId: 0,
      cancelId: 2,
    });
    return response === 0 ? "save" : response === 1 ? "discard" : "cancel";
  });
  ipcMain.on("local-dirty", (event, dirty) => {
    if (event.senderFrame !== event.sender.mainFrame) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.__localDirty = dirty === true;
  });
  ipcMain.on("local-save-done", (event) => {
    if (event.senderFrame !== event.sender.mainFrame) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.__localDirty = false;
    if (win?.__updateSaveResolve) {
      const resolve = win.__updateSaveResolve;
      win.__updateSaveResolve = null;
      resolve(true);
    }
    if (win?.__pendingClose) {
      win.__forceClose = true;
      win.__pendingClose = false;
      win.close();
    }
  });
  ipcMain.on("local-save-cancelled", (event) => {
    if (event.senderFrame !== event.sender.mainFrame) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      win.__pendingClose = false;
      if (win.__updateSaveResolve) {
        const resolve = win.__updateSaveResolve;
        win.__updateSaveResolve = null;
        resolve(false);
      }
    }
  });
}
function open(role) {
  const w = new BrowserWindow({
    title: role === "teacher" ? "UUU课堂 · 教师端" : "UUU课堂 · 学生端",
    width: 1440,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const panel = (name) => w.webContents.send("show-panel", name);
  const menu = Menu.buildFromTemplate([
    {
      label: "课堂",
      submenu: [
        ...(role === "teacher"
          ? [
              { label: "导入学生名单", click: () => panel("import") },
              { label: "学生名单与状态", click: () => panel("members") },
              { type: "separator" },
            ]
          : []),
        { label: "关闭窗口", role: "close" },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { label: "撤销", role: "undo" },
        { label: "重做", role: "redo" },
        { type: "separator" },
        { label: "剪切", role: "cut" },
        { label: "复制", role: "copy" },
        { label: "粘贴", role: "paste" },
        { label: "全选", role: "selectAll" },
      ],
    },
    {
      label: "查看",
      submenu: [
        { label: "放大", role: "zoomIn" },
        { label: "缩小", role: "zoomOut" },
        { label: "恢复原始大小", role: "resetZoom" },
        { label: "全屏", role: "togglefullscreen" },
      ],
    },
    ...(role === "teacher"
      ? [{
          label: "设置",
          submenu: [
            { label: "服务器配置…", click: () => panel("server-profile") },
          ],
        }]
      : []),
    {
      label: "诊断",
      submenu: [
        { label: "打开日志文件夹", click: () => diagnostics && shell.openPath(diagnostics.folder()) },
        {
          label: "导出诊断日志",
          click: async () => {
            if (!diagnostics) return;
            const result = await dialog.showSaveDialog({
              title: "导出诊断日志",
              defaultPath: "uuuclass-diagnostics.log",
            });
            if (!result.canceled && result.filePath) diagnostics.exportTo(result.filePath);
          },
        },
      ],
    },
    ...(role === "teacher"
      ? [
          {
            label: "统计",
            submenu: [
              {
                label: "保存统计文件…",
                click: async () => {
                  try {
                    await saveStatisticsDialog(w);
                  } catch (error) {
                    await dialog.showMessageBox(w, {
                      type: "warning",
                      title: "保存失败",
                      message: "统计文件保存失败：" + error.message,
                      buttons: ["确定"],
                    });
                  }
                },
              },
              {
                label: "打开统计文件（只读）…",
                click: async () => {
                  try {
                    await openStatisticsDialog(w);
                  } catch (error) {
                    await dialog.showMessageBox(w, {
                      type: "warning",
                      title: "打开失败",
                      message: "统计文件打开失败：" + error.message,
                      buttons: ["确定"],
                    });
                  }
                },
              },
            ],
          },
        ]
      : []),
    {
      label: "帮助",
      submenu: [
        { label: "关于 UUUCLASS", click: () => panel("about") },
        (() => {
          const updater = globalThis.__uuuclassUpdates;
          if (updater && typeof updater.menuItem === "function") return updater.menuItem();
          return { label: "检查更新…", click: () => dialog.showMessageBox({ type: "info", title: "检查更新", message: "当前本地通用应用未安装更新控制器。" }) };
        })(),
      ],
    },
    {
      label: "窗口",
      submenu: [
        { label: "最小化", role: "minimize" },
        { label: "关闭", role: "close" },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
  w.setMenu(menu);
  const client = w.webContents.id;
  roles.set(client, role);
  if (role === "student") {
    w.on("close", async (event) => {
      if (w.__forceClose || w.__updateQuitConfirmed || !w.__localDirty) return;
      event.preventDefault();
      const { response } = await dialog.showMessageBox(w, {
        type: "question",
        title: "未保存的本地修改",
        message: "当前文档有未保存的本地修改。",
        buttons: ["保存", "不保存", "取消"],
        defaultId: 0,
        cancelId: 2,
      });
      if (response === 2) return;
      if (response === 0) {
        w.__pendingClose = true;
        w.webContents.send("local-save-and-close");
        return;
      }
      w.__forceClose = true;
      w.close();
    });
  }
  if (role === "teacher") {
    w.on("close", async (event) => {
      if (w.__forceClose) return;
      const current = currentClassroom();
      if (!shouldPromptStatistics(current)) return;
      event.preventDefault();
      const decision = await promptStatisticsSave(w);
      if (decision === "cancel" || decision === "error") return;
      w.__forceClose = true;
      w.close();
    });
  }
  w.on("closed", () => {
    if(role==="teacher" && ![...roles.entries()].some(([id,r])=>id!==client&&r==="teacher"))void mediaMain?.shutdown();
    if (!remoteStudent) gateway?.release(client);
    roles.delete(client);
    if (roles.size === 0) app.quit();
  });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.on("will-frame-navigate", (event) => {
    event.preventDefault();
  });
  w.loadFile("index.html", { query: { role } });
}
function teacherOnly() {
  throw Error("Teacher only");
}
function verifyRouteTls(hostname, port) {
  return new Promise((resolve, reject) => {
    const socket = require("node:tls").connect({
      host: hostname,
      port,
      ca: [teacherCertificatePem],
      servername: hostname,
      rejectUnauthorized: true,
      timeout: 5000,
    }, () => { socket.end(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); reject(new Error("route TLS timeout")); });
    socket.once("error", reject);
  });
}

async function startOwnedRelay() {
  if (!relayConfigPath && !frpcPath) return;
  relayState.requested = true;
  if (relayState.ready && relayController) return;
  relayState.error = "";
  relayState.endpoint = publicEndpoint;
  relayState.route = transportRoute;
  if (!relayConfigPath || !frpcPath || !publicEndpoint || !teacherCertificatePem) {
    relayState.error = "relay configuration or teacher TLS identity missing";
    return;
  }
  try {
    const url = new URL(publicEndpoint);
    if (url.protocol !== "https:") throw new Error("relay endpoint must be https");
    const remotePort = Number(url.port || 443);
    const config = fs.readFileSync(relayConfigPath, "utf8");
    if (!new RegExp(`remotePort\\s*=\\s*${remotePort}(\\D|$)`).test(config))
      throw new Error("relay config remotePort does not match endpoint");
    relayController = new FrpLifecycle({
      frpc: frpcPath,
      config: relayConfigPath,
      remotePort,
      remoteHost: url.hostname,
      localPort: transportHost.port,
      onExit: () => {
        relayState.ready = false;
        relayState.error = "relay process exited";
      },
    });
    await relayController.start();
    await verifyRouteTls(url.hostname, remotePort);
    relayState.ready = true;
    diagnostics?.log("info", "relay", "ready", { relayReady: true });
  } catch (error) {
    relayState.error = error.message;
    diagnostics?.log("error", "relay", "startup-failed", { error: error.message });
    if (relayController) await relayController.stop().catch(() => {});
    relayController = null;
  }
}

async function stopOwnedRelay() {
  if (relayController) await relayController.stop().catch(() => {});
  relayController = null;
  relayState.ready = false;
  diagnostics?.log("info", "relay", "stopped", { relayReady: false });
}

function currentJoinBundle() {
  if (!transportHost || !teacherCertificatePem)
    throw Error("教师端未启用 TLS 课堂连接，无法生成加入信息");
  if (!joinBundleModule) throw Error("教师端尚未初始化");
  if (relayState.requested && !relayState.ready) throw Error("中继路由尚未就绪");
  const current = service.s.classes.at(-1);
  if (!current || current.ended) throw Error("请先创建课堂");
  const expiresAt = Date.now() + 8 * 60 * 60 * 1000;
  // Each export issues a fresh unpredictable, scoped, expiring join
  // capability that the teacher-side admission actually enforces.
  const joinCapability = service.issueJoinCapability({
    classroomId: current.id,
    route: transportRoute,
    expiresAt,
  });
  return joinBundleModule.createJoinBundle({
    endpoint: publicEndpoint || transportHost.endpoint,
    classroomId: current.id,
    certificatePem: teacherCertificatePem,
    expiresAt,
    route: transportRoute,
    joinCapability,
  });
}
app.whenReady().then(async () => {
  diagnostics = createDiagnostics({
    userData: app.getPath("userData"),
    role: remoteStudent ? "student" : "teacher",
    version: app.getVersion(),
  });
  diagnostics.log("info", "app", "startup", { phase: "ready" });
  const statisticsPromptFile = path.join(app.getPath("userData"), "statistics-prompted.json");
  let promptedClassIds = [];
  try {
    const storedPrompted = JSON.parse(fs.readFileSync(statisticsPromptFile, "utf8"));
    if (Array.isArray(storedPrompted)) promptedClassIds = storedPrompted.filter((id) => typeof id === "string");
  } catch {}
  statsPrompted = createPromptBookkeeper(promptedClassIds, (ids) => {
    try {
      const temporary = statisticsPromptFile + ".tmp";
      fs.writeFileSync(temporary, JSON.stringify(ids));
      fs.renameSync(temporary, statisticsPromptFile);
    } catch {}
  });
  maintenance = createMaintenance({ userData: app.getPath("userData") });
  app.on("before-quit", () => { maintenance?.clear(); diagnostics.log("info", "app", "exit", { phase: "quit" }); });
    ipcMain.handle("retrieve-material", async (event, material) => {
      if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "student")
        throw Error("Student only");
      // The authenticated material id is the only required retrieval key. A missing
      // or stale type must not fail before the authoritative payload is fetched;
      // the canonical type is taken from the getMaterial response instead and is
      // still validated against the existing format whitelist before saving.
      if (!material || typeof material.id !== "string") throw Error("Invalid material");
      const MATERIAL_TYPES = ["image/png", "image/jpeg", "image/webp", "image/bmp", "image/gif"];
      if (material.type !== undefined && !MATERIAL_TYPES.includes(material.type)) throw Error("Unsupported material");
      const dir = path.join(app.getPath("userData"), "materials");
      const file = materialFile(dir, material);
      if (fs.existsSync(file)) return { ok: true, path: file, cached: true, dataUrl: "data:image/png;base64," + fs.readFileSync(file).toString("base64") };
      let payload;
      if (remoteStudent) {
        const result = await studentProxy.command("student", event.sender.id, "getMaterial", { id: "", token: "", material: material.id });
        if (!result?.ok) throw Error("Image retrieval failed");
        payload = result.result?.material;
      } else {
        const result = gateway.command("student", event.sender.id, "getMaterial", { material: material.id });
        if (!result?.ok) throw Error("Image retrieval failed");
        payload = result.material;
      }
      if (!payload?.data) throw Error("Image retrieval failed");
      const bytes = Buffer.from(payload.data, "base64");
      if (!bytes.length || bytes.length > 700000) throw Error("Image too large");
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) throw Error("Invalid image");
      const png = image.toPNG();
      const saved = saveMaterialFile(dir, material, png);
      diagnostics.log("info", "student", "material", { operation: "retrieve", ok: true });
      return { ok: true, path: saved.path, dataUrl: "data:image/png;base64," + png.toString("base64") };
    });

  ipcMain.handle("app-version", (event) => {
    if (event.senderFrame !== event.sender.mainFrame) throw Error("Frame access denied");
    return app.getVersion();
  });
  ipcMain.handle("is-remote-student", (event) => {
    if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "student")
      throw Error("Student only");
    return remoteStudent === true;
  });
  ipcMain.handle("apply-window-policy", (event, policy) => {
    if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "student")
      throw Error("Student only");
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return false;
    window.setFullScreen(policy?.active === true);
    window.setAlwaysOnTop(policy?.onTop === true);
    return true;
  });
  if (remoteStudent) {
    // Networked student process: no local Classroom, no teaching authority.
    const { createStudentTransportProxy } = await import(
      "./integration/student-client.mjs"
    );
    studentProxy = createStudentTransportProxy({
      dataDir: app.getPath("userData"),
      appVersion: app.getVersion(),
    });
    if (joinFile) {
      try {
        studentProxy.configure(fs.readFileSync(joinFile, "utf8"));
      } catch (error) {
        // Surface the reason through join status; the UI stays usable so the
        // student can import a corrected bundle.
        console.error("Join information rejected:", error.message);
        diagnostics?.log("warn", "student", "join", { phase: "rejected", error: error.message });
      }
    }
    let privateLive = null;
    if (mediaSdkDirectory && mediaHelperPath && fs.existsSync(mediaSdkDirectory) && fs.existsSync(mediaHelperPath)) {
      privateLive = {
        sdkDirectory: mediaSdkDirectory,
        approved: true,
        fixture: false,
        port: {
          ready: () => studentProxy.info().phase === "ready",
          acquire: (binding) => studentProxy.claimMediaGrant(binding),
          renew: (id, binding, proof) => studentProxy.renewMediaGrant(id, binding, proof),
          retire: (id, binding, proof) => studentProxy.retireMediaGrant(id, binding, proof),
        },
      };
    }
    remoteMedia=await (await import("./integration/media/app-main.mjs")).installRemoteStudentMedia({ipcMain,proxy:studentProxy,roles,privateLive,helperPath:mediaHelperPath});
    const {Thumbnails}=require("./thumbnails.cjs");
    const {validateHtmlDocument}=require("./preview.js");
    studentThumbnails=new Thumbnails(null,{electron:require("electron")});
    ipcMain.handle("submit-thumbnail", async (event, a) => {
      if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "student") throw Error("Student only");
      try {
        if (!a || typeof a.exercise !== "string" || !Number.isSafeInteger(a.version) ||
            typeof a.html !== "string" || typeof a.css !== "string" ||
            a.html.length + a.css.length > 200000 || !validateHtmlDocument(a.html).ok) return {ok:false,reason:"invalid"};
        const rendered=await studentThumbnails.render({html:a.html,css:a.css,cssMode:a.cssMode,cssFilename:a.cssFilename});
        const image=rendered?.image;
        if (typeof image !== "string" || Buffer.byteLength(image,"utf8") > 180*1024) return {ok:false,reason:"image-bound"};
        await studentProxy.command("student",event.sender.id,"thumbnailUpload",{exercise:a.exercise,version:a.version,image,width:rendered.width,height:rendered.height});
        return {ok:true};
      } catch (error) { return {ok:false,reason:String(error.message||error).slice(0,160)}; }
    });
    app.on("before-quit", () => studentThumbnails?.close());
    ipcMain.handle("command", async (event, op, a = {}) => {
      if (event.senderFrame !== event.sender.mainFrame)
        throw Error("Frame access denied");
      const started = Date.now();
      try {
        if (studentUpdateHooks?.reserved && ["join", "importJoin"].includes(String(op)))
          throw Error("Update handoff in progress");
        const result = await studentProxy.command(roles.get(event.sender.id), event.sender.id, op, a);
        if (String(op) !== "state")
          diagnostics.log(result?.ok === false ? "warn" : "info", "student", "command", {
            operation: String(op).slice(0, 40), ok: result?.ok !== false, durationMs: Date.now() - started,
            correlationId: typeof a?.operationId === "string" ? a.operationId : undefined,
            classroomId: typeof a?.classroom === "string" ? a.classroom : undefined,
          });
        return remoteMedia.apply(event.sender,result);
      } catch (error) {
        diagnostics.log("error", "student", "command", { operation: String(op).slice(0, 40), ok: false, code: error.message });
        throw error;
      }
    });
    registerStudentMaintenanceIpc({ ipcMain, roles, maintenance, diagnostics, dialog });
    ipcMain.handle("join-status", (event) => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error("Frame access denied");
      const status = studentProxy.status();
      if (["revoked", "unconfigured"].includes(status.phase)) maintenance.clearLocal();
      return status;
    });
    ipcMain.handle("import-join", async (event, value) => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error("Frame access denied");
      if (studentUpdateHooks?.reserved) throw Error("Update handoff in progress");
      if (typeof value !== "string" || value.length > 64 * 1024)
        throw Error("课堂加入信息无效");
      const result = await studentProxy.configure(value);
      diagnostics.log("info", "student", "join", { phase: "configured", ok: true });
      return result;
    });
    ipcMain.handle("pending-archive", (event) => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error("Frame access denied");
      return studentProxy.listPendingArchive();
    });
    ipcMain.handle("dismiss-pending", (event, id) => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error("Frame access denied");
      return studentProxy.dismissPending(id);
    });
    ipcMain.handle("import-roster", teacherOnly);
    ipcMain.handle("thumbnail", teacherOnly);
    ipcMain.handle("review", teacherOnly);
    ipcMain.handle("student", teacherOnly);
    ipcMain.handle("join-bundle", teacherOnly);
    ipcMain.handle("export-join", teacherOnly);
    app.on("before-quit", () => studentProxy?.close());
    const studentUpdateHooks = createUpdateHooks({
      canUpdate: () => {
        const phase = studentProxy?.status?.()?.phase;
        return ["unconfigured", "error", "disconnected", "revoked"].includes(phase);
      },
      prepareQuit: async () => {
        const studentWindow = BrowserWindow.getAllWindows().find((w) => roles.get(w.webContents.id) === "student");
        if (!(await confirmDirtyForUpdate(studentWindow))) return false;
        if (studentWindow) studentWindow.__updateQuitConfirmed = true;
        studentProxy?.close();
        return true;
      },
      onCancel: () => {
        for (const w of BrowserWindow.getAllWindows()) {
          w.__updateQuitConfirmed = false;
        }
      },
    });
    globalThis.__uuuclassCanUpdate = studentUpdateHooks.canUpdate;
    globalThis.__uuuclassReserveUpdate = studentUpdateHooks.reserveUpdate;
    registerLocalSourceIpc();
    open("student");
    return;
  }
  service = new Classroom(path.join(app.getPath("userData"), "classroom.json"));
  maintenance.bindClassroom(service);
  registerStudentMaintenanceIpc({ ipcMain, roles, maintenance, diagnostics, dialog, classroom: service });
  gateway = new (require("./gateway.cjs").Gateway)(service);
  serverProfileStoreFile = storePath(app.getPath("userData"));
  const profileStore = loadStore(serverProfileStoreFile);
  serverProfileStartup = profileStore.profiles.find((profile) => profile.id === profileStore.selectedId) || null;
  if (serverProfileStartup?.mode === "volcengine-vps") {
    const routed = startupRouting(serverProfileStartup, { endpoint: publicEndpoint, route: transportRoute });
    publicEndpoint = routed.endpoint;
    transportRoute = routed.route;
    if (!relayConfigPath) relayConfigPath = serverProfileStartup.relayConfigPath;
if (!frpcPath) frpcPath = serverProfileStartup.frpcPath;
if (!mediaSdkDirectory && packagedRuntimeRoot) mediaSdkDirectory = path.join(packagedRuntimeRoot, "sdk");
if (!mediaHelperPath && packagedRuntimeRoot) mediaHelperPath = path.join(packagedRuntimeRoot, "native", "rtc-receiver.exe");
if (app.isPackaged && fs.existsSync(path.join(packagedRuntimeRoot, "runtime-manifest.json"))) process.env.UUUB_RUNTIME_MODE = "shipping";
    if (!tlsCertPath) tlsCertPath = serverProfileStartup.tlsCertPath;
    if (!tlsKeyPath) tlsKeyPath = serverProfileStartup.tlsKeyPath;
  }
  const { createClassroomAuthority } = await import("./integration/authority.mjs");
  const { startTeacherTransport } = await import("./integration/teacher-host.mjs");
  const { createJoinBundle, parseJoinBundle } = await import(
    "./integration/join-bundle.mjs"
  );
  joinBundleModule = { createJoinBundle, parseJoinBundle };
  authority = createClassroomAuthority({
    classroom: service,
    gateway,
    options: { requireJoinCapability: true },
  });
  let tls = null;
  if (tlsCertPath && tlsKeyPath) {
    try {
      teacherCertificatePem = fs.readFileSync(tlsCertPath, "utf8");
      tls = {
        cert: teacherCertificatePem,
        key: fs.readFileSync(tlsKeyPath, "utf8"),
      };
    } catch (error) {
      console.error("Teacher certificate unavailable:", error.message);
      teacherCertificatePem = "";
      tls = null;
    }
  }
  if (!argv.includes("--no-transport")) {
    try {
      transportHost = await startTeacherTransport({
        authority,
        host: transportHostName,
        port: Number.isFinite(transportPort) ? transportPort : 0,
        tls,
      });
    } catch (error) {
      console.error("Classroom transport unavailable:", error.message);
    }
  }
  await startOwnedRelay();
  // Recovered unfinished history is not live classroom/broadcast authorization.
  if(service.s.classes.at(-1) && !service.s.classes.at(-1).ended)service.act("end");
  // The selected profile was loaded before transport bootstrap; media remains
  // fail-closed until an actual backend is provisioned.
  // No live media configuration is invented for an unavailable backend.
  const mediaConfigPath = argValue("media-config");
  mediaMain=(await import("./integration/media/app-main.mjs")).installMediaMain({ipcMain,roles,BrowserWindow,powerMonitor,dialog,service,gateway,authority,transportHost,configPath:mediaConfigPath,profile:serverProfileStartup});
  registerMaintenanceIpc({ ipcMain, roles, classroom: service, maintenance, diagnostics });
  registerServerProfileIpc({ ipcMain, roles, classroom: service, storeFile: serverProfileStoreFile, startupSelectedId: serverProfileStartup?.id || "", dialog });
  const updateHooks = createUpdateHooks({
    canUpdate: () => {
      const current = service.s.classes.at(-1);
      const mediaState = mediaMain?.media?.snapshot?.state;
      return (!current || current.ended) && !relayState.ready && mediaState === "stopped";
    },
    prepareQuit: async () => {
      const teacherWindow = BrowserWindow.getAllWindows().find((w) => roles.get(w.webContents.id) === "teacher");
      if (teacherWindow) {
        const decision = await promptStatisticsSave(teacherWindow);
        if (decision === "cancel" || decision === "error") return false;
      }
      await mediaMain.shutdown().catch(() => {});
      await stopOwnedRelay();
      maintenance.clear();
      for (const w of BrowserWindow.getAllWindows()) w.__updateQuitConfirmed = true;
      return true;
    },
    onCancel: () => {
      for (const w of BrowserWindow.getAllWindows()) {
        w.__updateQuitConfirmed = false;
        w.__updateDirtyDiscard = false;
      }
    },
  });
  globalThis.__uuuclassCanUpdate = updateHooks.canUpdate;
  globalThis.__uuuclassReserveUpdate = updateHooks.reserveUpdate;
  diagnostics.log("info", "server-profile", "startup", { selected: serverProfileStartup?.id || "", mode: serverProfileStartup?.mode || "none" });
  ipcMain.handle("command", async (event, op, a = {}) => {
    if (event.senderFrame !== event.sender.mainFrame)
      throw Error("Frame access denied");
    const started = Date.now();
    const role=roles.get(event.sender.id);
    if (String(op).startsWith("admin"))
      throw Error("Maintenance operations require the owner-authorized boundary");
    if (op === "create" && updateHooks.reserved)
      throw Error("Update handoff in progress");
    const commandArgs = op === "create"
      ? { ...a, teacherVersion: app.getVersion() }
      : role === "student" ? { ...a, appVersion: app.getVersion() } : a;
    if(role==="student"&&["mediaDemand","mediaRelease","mediaStatus"].includes(op))return mediaMain.before(role,event.sender.id,op,commandArgs);
    const result = await gateway.command(role, event.sender.id, op, commandArgs);
    const currentId = result?.classes?.at(-1)?.id;
    if (currentId && (op === "create" || ["join", "draft", "submit", "confirm", "present", "attendance", "check", "checkAck", "checkRespond"].includes(op)))
      statisticsEligible.add(currentId);
    if (String(op) !== "state")
      diagnostics.log(result?.ok === false ? "warn" : "info", "teacher", "command", {
        operation: String(op).slice(0, 40), ok: result?.ok !== false, durationMs: Date.now() - started,
        correlationId: typeof a?.operationId === "string" ? a.operationId : undefined,
        classroomId: typeof a?.classroom === "string" ? a.classroom : undefined,
      });
    if (op === "end") {
      maintenance?.clear();
      await stopOwnedRelay();
    }
    if (op === "end" && result?.ok !== false)
      promptStatisticsSave(BrowserWindow.fromWebContents(event.sender)).catch(() => {});
    if (op === "create" && result?.ok !== false) {
      maintenance?.clear();
      await startOwnedRelay();
    }
    return mediaMain.after(role,event.sender,op,a,result);
  });
  const thumbnails = new (require("./thumbnails.cjs").Thumbnails)(service);
  const {validateHtmlDocument:validateAuthoredHtml}=require("./preview.js");
  ipcMain.handle("submit-thumbnail", async (event, a) => {
    if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "student") throw Error("Student only");
    try {
      if (!a || typeof a.exercise !== "string" || !Number.isSafeInteger(a.version) ||
          typeof a.html !== "string" || typeof a.css !== "string" ||
          a.html.length + a.css.length > 200000 || !validateAuthoredHtml(a.html).ok) return {ok:false,reason:"invalid"};
      const rendered=await thumbnails.render({html:a.html,css:a.css,cssMode:a.cssMode,cssFilename:a.cssFilename});
      const image=rendered?.image;
      if (typeof image !== "string" || Buffer.byteLength(image,"utf8") > 180*1024) return {ok:false,reason:"image-bound"};
      const binding=gateway.bindings.get(event.sender.id);
      if(!binding) throw Error("Invalid session");
      await gateway.command("student",event.sender.id,"thumbnailUpload",{
        exercise:a.exercise,version:a.version,image,width:rendered.width,height:rendered.height,
        id:binding.id,token:binding.token,
      });
      return {ok:true};
    } catch (error) { return {ok:false,reason:String(error.message||error).slice(0,160)}; }
  });
  ipcMain.handle("send-image", async (event, payload) => {
    if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "teacher")
      throw Error("Teacher only");
    if (!payload || typeof payload.dataUrl !== "string" || !/^data:image\/(png|jpeg|webp|bmp|gif);base64,/.test(payload.dataUrl))
      throw Error("Unsupported image");
    const bytes = Buffer.from(payload.dataUrl.split(",")[1] || "", "base64");
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw Error("Image too large");
    let image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) throw Error("Invalid image");
    const size = image.getSize();
    const scale = Math.min(1, 1600 / size.width, 1200 / size.height);
    if (scale < 1) image = image.resize({ width: Math.round(size.width * scale), height: Math.round(size.height * scale), quality: "good" });
    let png = image.toPNG();
    while (png.toString("base64").length > 900000 && image.getSize().width > 400) {
      const next = image.getSize();
      image = image.resize({ width: Math.round(next.width * 0.85), height: Math.round(next.height * 0.85), quality: "good" });
      png = image.toPNG();
    }
    const data = png.toString("base64");
    if (data.length > 900000) throw Error("Image too large after packaging");
    const result = await gateway.command("teacher", event.sender.id, "addMaterial", {
      name: String(payload.name || "课堂图片").slice(0, 120), type: "image/png", size: png.length, data,
    });
    diagnostics.log("info", "teacher", "material", { operation: "send", ok: result?.ok !== false });
    return result;
  });
  app.on("before-quit", (event) => {
    if ((relayController || mediaMain) && !relayQuitStarted) {
      event.preventDefault();
      relayQuitStarted = true;
      Promise.allSettled([mediaMain?.shutdown(),stopOwnedRelay()]).finally(() => app.quit());
      return;
    }
    thumbnails.close();
    authority?.close();
    transportHost?.close();
    maintenance?.clear();
    stopOwnedRelay();
  });
  ipcMain.handle("import-roster", async (event, bytes) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    const importClassroom = service.current().id;
    const records = await require("./roster-import.cjs").parseRoster(bytes);
    if (service.current().id !== importClassroom)
      throw Error("Classroom changed during import");
    return gateway.command("teacher", event.sender.id, "importRoster", {
      records,
    });
  });
  ipcMain.handle("thumbnail", (event, a) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    return thumbnails.get(a.classroom, a.exercise, a.student);
  });
  ipcMain.handle("review", (event, a) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    return require("./review.cjs").diagnose(
      service,
      a?.classroom,
      a?.exercise,
      a?.student,
    );
  });
  ipcMain.handle("transport", (event) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    const current = service.s.classes.at(-1);
    return transportHost
      ? {
          enabled: true,
          endpoint: publicEndpoint || transportHost.endpoint,
          classroomId: current && !current.ended ? current.id : null,
          tls: !!tls,
          relay: { ...relayState },
        }
      : { enabled: false };
  });
  ipcMain.handle("join-bundle", (event) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    return currentJoinBundle();
  });
  // Copies the existing authoritative join bundle as compact JSON; no extra
  // credential or non-JSON wrapping is introduced.
  ipcMain.handle("copy-join-text", async (event) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    const bundle = await currentJoinBundle();
    const text = JSON.stringify(bundle);
    clipboard.writeText(text);
    // Read back so the caller can verify the clipboard actually holds the
    // authoritative bundle; the text itself stays out of logs/evidence.
    return { ok: true, length: text.length, copied: clipboard.readText() === text };
  });
  ipcMain.handle("export-join", async (event) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    const bundle = currentJoinBundle();
    const result = await dialog.showSaveDialog({
      title: "保存课堂加入信息",
      defaultPath: "uuuclass-join.json",
      filters: [{ name: "课堂加入信息", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return { saved: false };
    fs.writeFileSync(result.filePath, JSON.stringify(bundle, null, 2));
    return { saved: true, path: result.filePath };
  });
  ipcMain.handle("student", (event) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    open("student");
  });
  const statisticsScheduler = createStatisticsScheduler({
    save: (classroom) => saveTempSnapshot(statisticsTempDir(), classroom),
  });
  let lastSnapshotErrorAt = 0;
  setInterval(() => {
    try {
      service.tick();
    } catch (error) {
      console.error("Classroom persistence failed", error);
    }
    const snapshot = statisticsScheduler.tick(currentClassroom());
    if (snapshot?.error && Date.now() - lastSnapshotErrorAt > 10 * 60 * 1000) {
      lastSnapshotErrorAt = Date.now();
      dialog
        .showMessageBox({
          type: "warning",
          title: "统计快照失败",
          message: "临时统计快照写入失败：" + snapshot.error.message,
          buttons: ["确定"],
        })
        .catch(() => {});
    }
  }, 500);
  registerLocalSourceIpc();
  open(process.argv.includes("student") || explicitStudent ? "student" : "teacher");
});
if (!process.env.UUUCLASS_PACKAGED_ENTRY) app.on("second-instance", (_, args) => {
  const packaged = process.env.UUUCLASS_PACKAGED_ENTRY === "1";
  const requested = packaged
    ? (explicitStudent ? "student" : "teacher")
    : (args.includes("student") || args.includes("--role=student") ? "student" : "teacher");
  const existing = BrowserWindow.getAllWindows().find((w) => roles.get(w.webContents.id) === requested && !w.isDestroyed());
  if (existing) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return;
  }
  open(requested);
});
