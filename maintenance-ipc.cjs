"use strict";
// Production maintenance IPC handlers, factored so an Electron-free fixture can
// exercise the same boundary as main.cjs.
function registerMaintenanceIpc({ ipcMain, roles, classroom, maintenance, diagnostics }) {
  function teacher(event) {
    if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "teacher")
      throw Error("Teacher only");
    const current = classroom.s.classes.at(-1);
    if (!current || current.ended) throw Error("请先创建课堂");
    return current;
  }
  const handlers = {
    "maintenance-status"(event) {
      if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "teacher")
        throw Error("Teacher only");
      const current = classroom.s.classes.at(-1);
      return { ...maintenance.status(), audit: (current?.maintenanceAudit || []).slice(-50) };
    },
    "maintenance-toggle"(event, password, enable) {
      const current = teacher(event);
      if (!enable) return maintenance.deactivate(password);
      const status = maintenance.activate(password, current.id);
      diagnostics?.log("info", "maintenance", "activate", { ok: true });
      return status;
    },
    "maintenance-correct"(event, action, payload) {
      const current = teacher(event);
      maintenance.requireActive(current.id);
      const result = maintenance.correct({ classroom, classroomId: current.id, action, payload });
      diagnostics?.log("info", "maintenance", "correction", { operation: action, ok: true });
      return result;
    },
  };
  for (const [channel, handler] of Object.entries(handlers)) ipcMain.handle(channel, handler);
  return handlers;
}
module.exports = { registerMaintenanceIpc };
