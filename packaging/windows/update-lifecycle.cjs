"use strict";
// The single update lifecycle shared by the packaged startup check and every
// manual entry point. One controller, one in-flight attempt, one policy:
// manual checks fail closed while the classroom state is active or unknown, and
// the same recheck runs immediately before the executable handoff.
const { createUpdateActions } = require("./update-actions.cjs");

function refusedNotice(reason) {
  if (reason === "busy") return "课堂进行中，暂不检查更新。请在课堂结束后重试。";
  return "无法确认课堂状态，已暂不检查更新。";
}

function createUpdateLifecycle({ app, dialog, role, dir, canUpdate, actions: injectedActions }) {
  let pendingMode = "startup";
  const actions =
    injectedActions ||
    createUpdateActions({
      app,
      dialog,
      role,
      dir,
      beforeInstall: async () => {
        // The startup attempt runs before the product loads, so no classroom can
        // be active. A manual attempt must re-confirm the product state at the
        // last safe point before the handoff; unknown state fails closed.
        if (pendingMode !== "manual") return true;
        if (typeof canUpdate !== "function") return false;
        try {
          return (await canUpdate()) === true;
        } catch {
          return false;
        }
      },
    });
  let inFlight = null;

  function run(mode, manual) {
    if (inFlight) return inFlight;
    pendingMode = mode;
    let reservation = null;
    inFlight = (async () => {
      try {
        if (manual) {
          if (typeof canUpdate !== "function") {
            const notice = refusedNotice("unknown");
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
            return { action: "enter", notice, reason: "unknown-state" };
          }
          let state = null;
          try {
            state = await canUpdate();
          } catch {
            state = null;
          }
          if (state !== true) {
            const notice = refusedNotice(state === false ? "busy" : "unknown");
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
          const reserve = globalThis.__uuuclassReserveUpdate;
          if (typeof reserve !== "function") {
            return { action: "enter", reason: "no-reservation", notice: "无法确认可安全安装更新的课堂状态，已取消本次更新。" };
          }
          try {
            reservation = reserve();
          } catch {
            reservation = null;
          }
          if (!reservation) {
            return { action: "enter", reason: "no-reservation", notice: "无法确认可安全安装更新的课堂状态，已取消本次更新。" };
          }
        }
        const result = await actions.check({ manual });
        if (result && result.action === "restart") {
          if (reservation && typeof reservation.prepareQuit === "function") {
            let prepared = false;
            try {
              prepared = (await reservation.prepareQuit()) === true;
            } catch {
              prepared = false;
            }
            if (!prepared) {
              if (typeof result.cancelShutdown === "function") result.cancelShutdown();
              try {
                reservation.release?.();
              } catch {}
              const notice = "课堂或未保存工作尚未安全结束，已取消本次更新。";
              if (process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
                await dialog
                  .showMessageBox({ type: "info", title: "UUUCLASS 更新", message: notice, buttons: ["确定"] })
                  .catch(() => {});
              }
              return { action: "enter", notice, reason: "shutdown-refused" };
            }
          }
          if (typeof result.commitShutdown === "function") {
            let committed = false;
            app.once("will-quit", (event) => {
              setTimeout(() => {
                if (event && event.defaultPrevented) {
                  if (typeof result.cancelShutdown === "function") result.cancelShutdown();
                  try {
                    reservation?.release?.();
                  } catch {}
                  return;
                }
                committed = true;
                result.commitShutdown();
              }, 0);
            });
            const watchdog = setTimeout(() => {
              if (!committed && typeof result.cancelShutdown === "function") result.cancelShutdown();
              try {
                reservation?.release?.();
              } catch {}
            }, 8000);
            if (watchdog.unref) watchdog.unref();
          }
          app.quit();
          return result;
        }
        try {
          reservation?.release?.();
        } catch {}
        if (manual && result.notice && process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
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
        if (manual && process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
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

  return {
    checkStartup: () => run("startup", false),
    checkManual: () => run("manual", true),
    menuItem: () => ({
      label: "检查更新…",
      click: () => {
        run("manual", true).catch(() => {});
      },
    }),
    inFlight: () => inFlight !== null,
  };
}

module.exports = { createUpdateLifecycle };
