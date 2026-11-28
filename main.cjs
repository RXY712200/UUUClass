const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
let service, gateway;
const roles = new Map(),
  identities = new Map();
if (!app.requestSingleInstanceLock()) app.quit();
function open(role) {
  const w = new BrowserWindow({
    width: 1440,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const client = w.webContents.id;
  roles.set(client, role);
  w.on("closed", () => {
    gateway?.release(client);
    roles.delete(client);
  });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.on("will-frame-navigate", (event, url) => {
    event.preventDefault();
  });
  w.loadFile("index.html", { query: { role } });
}
app.whenReady().then(() => {
  service = new Classroom(path.join(app.getPath("userData"), "classroom.json"));
  gateway = new (require("./gateway.cjs").Gateway)(service);
  ipcMain.handle("command", (event, op, a = {}) => {
    if (event.senderFrame !== event.sender.mainFrame)
      throw Error("Frame access denied");
    return gateway.command(roles.get(event.sender.id), event.sender.id, op, a);
  });
  const thumbnails = new (require("./thumbnails.cjs").Thumbnails)(service);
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
  ipcMain.handle("student", (event) => {
    if (roles.get(event.sender.id) !== "teacher") throw Error("Teacher only");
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
