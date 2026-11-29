const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("classroom", {
  media: (op,args) => ipcRenderer.invoke("media-control",op,args),
  onMediaState: callback => ipcRenderer.on("uuu-media-state-v1",(_,state)=>callback(state)),
  onMediaFrame: callback => ipcRenderer.on("uuu-media-frame-v1",(_,frame)=>callback(frame)),
  mediaFrameAck: key => ipcRenderer.invoke("media-frame-ack",key),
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
  maintenanceStatus: () => ipcRenderer.invoke("maintenance-status"),
  maintenanceToggle: (password, enable) => ipcRenderer.invoke("maintenance-toggle", password, enable),
  maintenanceCorrect: (action, payload) => ipcRenderer.invoke("maintenance-correct", action, payload),
  joinBundle: () => ipcRenderer.invoke("join-bundle"),
  exportJoin: () => ipcRenderer.invoke("export-join"),
  importJoin: (value) => ipcRenderer.invoke("import-join", value),
  joinStatus: () => ipcRenderer.invoke("join-status"),
  pendingArchive: () => ipcRenderer.invoke("pending-archive"),
  dismissPending: (id) => ipcRenderer.invoke("dismiss-pending", id),
  student: () => ipcRenderer.invoke("student"),
  openLocalSource: () => ipcRenderer.invoke("local-open"),
  saveLocalSource: (value) => ipcRenderer.invoke("local-save", value),
  saveLocalSourceAs: (value) => ipcRenderer.invoke("local-save-as", value),
  confirmDiscard: () => ipcRenderer.invoke("local-discard"),
  setLocalDirty: (dirty) => ipcRenderer.send("local-dirty", dirty === true),
  onSaveAndClose: (callback) => {
    ipcRenderer.on("local-save-and-close", () => callback());
  },
  saveAndCloseDone: () => ipcRenderer.send("local-save-done"),
  saveAndCloseCancelled: () => ipcRenderer.send("local-save-cancelled"),
  onPanel: (callback) => {
    ipcRenderer.on("show-panel", (_, name) => {
      if (name === "import" || name === "members") callback(name);
    });
  },
});
