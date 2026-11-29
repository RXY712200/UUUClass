const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("classroom", {
  act: (op, a) => ipcRenderer.invoke("command", op, a),
  importRoster: (bytes) => ipcRenderer.invoke("import-roster", bytes),
  thumbnail: (a) => ipcRenderer.invoke("thumbnail", a),
  review: (a) => ipcRenderer.invoke("review", a),
  transport: () => ipcRenderer.invoke("transport"),
  student: () => ipcRenderer.invoke("student"),
  onPanel: (callback) => {
    ipcRenderer.on("show-panel", (_, name) => {
      if (name === "import" || name === "members") callback(name);
    });
  },
});
