const { app, BrowserWindow, ipcMain, Menu } = require("electron");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
let service, gateway, transportHost, authority, studentProxy;
const roles = new Map();
if (!app.requestSingleInstanceLock()) app.quit();
const argv = process.argv.slice(1);
function argValue(name, envName) {
  const prefix = `--${name}=`;
  const found = argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : envName ? process.env[envName] : "";
}
// A student application process joins a teacher-owned authority over the C.1
// transport. Without these arguments the application keeps its local mode.
const remoteEndpoint = argValue("endpoint", "UUUCLASS_ENDPOINT");
const remoteClassroom = argValue("classroom", "UUUCLASS_CLASSROOM");
const remoteStudent = !!(remoteEndpoint && remoteClassroom);
const transportPort = Number.parseInt(
  argValue("transport-port", "UUUCLASS_TRANSPORT_PORT") || "0",
  10,
);
const transportHostName = argValue("transport-host", "UUUCLASS_TRANSPORT_HOST") || "127.0.0.1";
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
    {
      label: "窗口",
      submenu: [
        { label: "最小化", role: "minimize" },
        { label: "关闭", role: "close" },
      ],
    },
  ]);
  if (role === "teacher") Menu.setApplicationMenu(menu);
  w.setMenu(menu);
  const client = w.webContents.id;
  roles.set(client, role);
  w.on("closed", () => {
    if (!remoteStudent) gateway?.release(client);
    roles.delete(client);
    if (roles.size === 0) app.quit();
  });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.on("will-frame-navigate", (event, url) => {
    event.preventDefault();
  });
  w.loadFile("index.html", { query: { role } });
}
function teacherOnly() {
  throw Error("Teacher only");
}
app.whenReady().then(async () => {
  if (remoteStudent) {
    // Networked student process: no local Classroom, no teaching authority.
    const { createStudentTransportProxy } = await import(
      "./integration/student-client.mjs"
    );
    studentProxy = createStudentTransportProxy({
      endpoint: remoteEndpoint,
      classroomId: remoteClassroom,
      dataDir: app.getPath("userData"),
    });
    ipcMain.handle("command", (event, op, a = {}) => {
      if (event.senderFrame !== event.sender.mainFrame)
        throw Error("Frame access denied");
      return studentProxy.command(roles.get(event.sender.id), event.sender.id, op, a);
    });
    ipcMain.handle("transport", (event) => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error("Frame access denied");
      return studentProxy.info();
    });
    ipcMain.handle("import-roster", teacherOnly);
    ipcMain.handle("thumbnail", teacherOnly);
    ipcMain.handle("review", teacherOnly);
    ipcMain.handle("student", teacherOnly);
    app.on("before-quit", () => studentProxy?.close());
    open("student");
    return;
  }
  service = new Classroom(path.join(app.getPath("userData"), "classroom.json"));
  gateway = new (require("./gateway.cjs").Gateway)(service);
  const { createClassroomAuthority } = await import("./integration/authority.mjs");
  const { startTeacherTransport } = await import("./integration/teacher-host.mjs");
  authority = createClassroomAuthority({ classroom: service, gateway });
  if (!argv.includes("--no-transport")) {
    try {
      transportHost = await startTeacherTransport({
        authority,
        host: transportHostName,
        port: Number.isFinite(transportPort) ? transportPort : 0,
      });
    } catch (error) {
      console.error("Classroom transport unavailable:", error.message);
    }
  }
  ipcMain.handle("command", (event, op, a = {}) => {
    if (event.senderFrame !== event.sender.mainFrame)
      throw Error("Frame access denied");
    return gateway.command(roles.get(event.sender.id), event.sender.id, op, a);
  });
  const thumbnails = new (require("./thumbnails.cjs").Thumbnails)(service);
  app.on("before-quit", () => {
    thumbnails.close();
    authority?.close();
    transportHost?.close();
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
          endpoint: transportHost.endpoint,
          classroomId: current && !current.ended ? current.id : null,
        }
      : { enabled: false };
  });
  ipcMain.handle("student", (event) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      roles.get(event.sender.id) !== "teacher"
    )
      throw Error("Teacher only");
    open("student");
  });
  setInterval(() => {
    try {
      service.tick();
    } catch (error) {
      console.error("Classroom persistence failed", error);
    }
  }, 500);
  open(process.argv.includes("student") ? "student" : "teacher");
});
app.on("second-instance", (_, args) =>
  open(args.includes("student") ? "student" : "teacher"),
);
