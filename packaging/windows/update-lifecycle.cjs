"use strict";
// Packaging-owned manual update lifecycle. The packaged entry registers a
// Ctrl+Alt+U accelerator; D1 can add the returned menu item to each role's
// product menu (see D1-HOOKS.md). Checks are single-flight, never overlap an
// update attempt, and return/display a truthful result. `canUpdate` is supplied
// by the product layer so a check is refused during an active classroom.
const { createUpdateActions } = require("./update-actions.cjs");

function createUpdateLifecycle({ app, dialog, role, dir, canUpdate, actions: injectedActions }) {
  const actions = injectedActions || createUpdateActions({ app, dialog, role, dir });
  let inFlight = null;

  function checkManual() {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        if (typeof canUpdate === "function" && !(await canUpdate())) {
          const notice = "课堂进行中，暂不检查更新。请在课堂结束后重试。";
          if (process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
            await dialog
              .showMessageBox({
                type: "info",
                title: "UUUCLASS 更新",
                message: notice,
                buttons: ["确定"],
              })
              .catch(() => {});
          }
          return { action: "enter", notice, reason: "busy" };
        }
        const result = await actions.check({ manual: true });
        if (result.action !== "restart" && result.notice && process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
          await dialog
            .showMessageBox({
              type: "info",
              title: "UUUCLASS 更新",
              message: result.notice,
              buttons: ["确定"],
            })
            .catch(() => {});
        }
        return result;
      } catch (error) {
        const notice = "检查更新失败：" + (error && error.message ? error.message : "未知错误");
        if (process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
          await dialog
            .showMessageBox({
              type: "warning",
              title: "UUUCLASS 更新",
              message: notice,
              buttons: ["确定"],
            })
            .catch(() => {});
        }
        return { action: "enter", notice, reason: "error" };
      }
    })().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  function menuItem() {
    return {
      label: "检查更新…",
      click: () => {
        checkManual().catch(() => {});
      },
    };
  }

  return { checkManual, menuItem, inFlight: () => inFlight !== null };
}

module.exports = { createUpdateLifecycle };
