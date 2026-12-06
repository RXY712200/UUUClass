const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("classroom", {
  act: (op, a) => ipcRenderer.invoke("command", op, a),
  uploadSubmissionThumbnail: (value) => ipcRenderer.invoke("submit-thumbnail", value),
  importRoster: (bytes) => ipcRenderer.invoke("import-roster", bytes),
  thumbnail: (a) => ipcRenderer.invoke("thumbnail", a),
  review: (a) => ipcRenderer.invoke("review", a),
  transport: () => ipcRenderer.invoke("transport"),
  sendImage: (payload) => ipcRenderer.invoke("send-image", payload),
  retrieveMaterial: (material) => ipcRenderer.invoke("retrieve-material", material),
  readLocalImage: (filePath) => ipcRenderer.invoke("read-local-image", filePath),
  filePath: (file) => {
    try { return webUtils.getPathForFile(file) || ""; } catch { return ""; }
  },
  applyWindowPolicy: (policy) => ipcRenderer.invoke("apply-window-policy", policy),
  isRemoteStudent: () => ipcRenderer.invoke("is-remote-student"),
  appVersion: () => ipcRenderer.invoke("app-version"),
  studentMaintenanceStatus: () => ipcRenderer.invoke("student-maintenance-status"),
  authenticateStudentMaintenance: (password) => ipcRenderer.invoke("student-maintenance-authenticate", password),
  revokeStudentMaintenance: (password) => ipcRenderer.invoke("student-maintenance-revoke", password),
  exportStudentMaintenanceDiagnostics: () => ipcRenderer.invoke("student-maintenance-export-diagnostics"),
  maintenanceStatus: () => ipcRenderer.invoke("maintenance-status"),
  maintenanceToggle: (password, enable) => ipcRenderer.invoke("maintenance-toggle", password, enable),
  maintenanceCorrect: (action, payload) => ipcRenderer.invoke("maintenance-correct", action, payload),
  serverProfilesStatus: () => ipcRenderer.invoke("server-profiles-status"),
  saveServerProfile: (profile) => ipcRenderer.invoke("server-profiles-save", profile),
  selectServerProfile: (id) => ipcRenderer.invoke("server-profiles-select", id),
  deleteServerProfile: (id) => ipcRenderer.invoke("server-profiles-delete", id),
  checkServerProfile: () => ipcRenderer.invoke("server-profiles-check"),
  exportServerProfiles: () => ipcRenderer.invoke("server-profiles-export"),
  importServerProfiles: (value, confirmed) => ipcRenderer.invoke("server-profiles-import", value, confirmed),
  chooseServerProfileFile: () => ipcRenderer.invoke("server-profiles-choose"),
  confirmServerProfileFile: (replace) => ipcRenderer.invoke("server-profiles-confirm", replace === true),
  cancelServerProfileFile: () => ipcRenderer.invoke("server-profiles-cancel"),
  joinBundle: () => ipcRenderer.invoke("join-bundle"),
  exportJoin: () => ipcRenderer.invoke("export-join"),
  copyJoinText: () => ipcRenderer.invoke("copy-join-text"),
  importJoin: (value) => ipcRenderer.invoke("import-join", value),
  joinStatus: () => ipcRenderer.invoke("join-status"),
  pendingArchive: () => ipcRenderer.invoke("pending-archive"),
  dismissPending: (id) => ipcRenderer.invoke("dismiss-pending", id),
  student: () => ipcRenderer.invoke("student"),
  openLocalSource: (filePath) => ipcRenderer.invoke("local-open", filePath),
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
      if (["import", "members", "server-profile", "about"].includes(name)) callback(name);
    });
  },
});
