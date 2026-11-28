const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("classroom", {
  act: (op, a) => ipcRenderer.invoke("command", op, a),
  thumbnail: (a) => ipcRenderer.invoke("thumbnail", a),
  student: () => ipcRenderer.invoke("student"),
});
