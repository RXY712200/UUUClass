"use strict";
// Local-owner maintenance for the student host. This never changes another
// host's classroom records; it only authenticates the provisioned local owner,
// supports explicit revoke, and exports the local diagnostic log.
function registerStudentMaintenanceIpc({ ipcMain, roles, maintenance, diagnostics, dialog, classroom = null,initializationError=()=>'' }) {
  const student = (event) => {
    if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "student")
      throw Error("Student only");
  };
  ipcMain.handle("student-maintenance-status", (event) => {
    student(event);
    classroom?.current?.();return {...maintenance.status(),initializationError:initializationError()};
  });
  ipcMain.handle("student-maintenance-authenticate", async (event, password) => {
    student(event);
    const status = await maintenance.activateLocal(password, classroom?.current?.()?.id || "");
    diagnostics?.log("info", "maintenance", "local-activate", { ok: true });
    return { ok: true, scope: "local-host-owner", classroomId: null, ...status };
  });
  ipcMain.handle("student-maintenance-revoke", async (event, password) => {
    student(event);
    const status = await maintenance.deactivateLocal(password);
    diagnostics?.log("info", "maintenance", "local-revoke", { ok: true });
    return { ok: true, ...status };
  });
  ipcMain.handle("student-maintenance-export-diagnostics", async (event) => {
    student(event);
    maintenance.requireLocalActive();
    const result = await dialog.showSaveDialog({
      title: "导出本机诊断日志",
      defaultPath: "uuuclass-student-diagnostics.log",
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    diagnostics.exportTo(result.filePath);
    return { ok: true, path: result.filePath };
  });
  // The specifically approved student-local test release: only an authenticated
  // local host owner can lift this host's own window restrictions, for a bounded
  // time, with the action recorded in the diagnostics log.
  ipcMain.handle("student-maintenance-release-window", (event, minutes) => {
    student(event);
    maintenance.requireLocalActive();
    const release = maintenance.releaseWindow(minutes);
    diagnostics?.log("info", "maintenance", "local-window-release", { ok: true, minutes: Number(minutes) || 0 });
    return { ok: true, ...release };
  });
}
module.exports = { registerStudentMaintenanceIpc };
