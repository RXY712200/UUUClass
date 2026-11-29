const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("classroom", {
  act: (op, a) => ipcRenderer.invoke("command", op, a),
  importRoster: (bytes) => ipcRenderer.invoke("import-roster", bytes),
  thumbnail: (a) => ipcRenderer.invoke("thumbnail", a),
  review: (a) => ipcRenderer.invoke("review", a),
  transport: () => ipcRenderer.invoke("transport"),
  sendImage: (payload) => ipcRenderer.invoke("send-image", payload),
  retrieveMaterial: (material) => ipcRenderer.invoke("retrieve-material", material),
  readLocalImage: () => ipcRenderer.invoke("read-local-image"),
  applyWindowPolicy: (policy) => ipcRenderer.invoke("apply-window-policy", policy),
  isRemoteStudent: () => ipcRenderer.invoke("is-remote-student"),
  appVersion: () => ipcRenderer.invoke("app-version"),
  joinBundle: () => ipcRenderer.invoke("join-bundle"),
  exportJoin: () => ipcRenderer.invoke("export-join"),
  importJoin: (value) => ipcRenderer.invoke("import-join", value),
  joinStatus: () => ipcRenderer.invoke("join-status"),
  pendingArchive: () => ipcRenderer.invoke("pending-archive"),
  dismissPending: (id) => ipcRenderer.invoke("dismiss-pending", id),
  student: () => ipcRenderer.invoke("student"),
  onPanel: (callback) => {
    ipcRenderer.on("show-panel", (_, name) => {
      if (name === "import" || name === "members") callback(name);
    });
  },
});
