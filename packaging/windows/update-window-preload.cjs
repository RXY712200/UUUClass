"use strict";
// Minimal, isolated preload for the startup update window: it receives the
// packaging-owned update state and forwards only the user's "enter" request.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("uuuclassUpdate", {
  onState(handler) {
    if (typeof handler !== "function") return;
    ipcRenderer.on("uuuclass-update:state", (_event, state) => {
      try {
        handler(state);
      } catch {}
    });
  },
  enter() {
    ipcRenderer.send("uuuclass-update:enter");
  },
});
