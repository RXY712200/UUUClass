"use strict";
// The single update lifecycle shared by the packaged startup check and every
// manual entry point. One controller, one in-flight attempt, one policy:
// manual checks require an explicit D1 reservation and fail closed while the
// classroom state is active or unknown. The helper commit is written only at a
// verified final quit decision (will-quit) and cancellation releases everything.
const { createUpdateActions } = require("./update-actions.cjs");

function refusedNotice(reason) {
  if (reason === "busy") return "课堂进行中，暂不检查更新。请在课堂结束后重试。";
  return "无法确认课堂状态，已暂不检查更新。";
}

function createUpdateLifecycle({
  app,
  dialog,
  role,
  dir,
  canUpdate,
  actions: injectedActions,
  spawnImpl,
  fsImpl,
  onProgress,
  onStatus,
  shutdownTimeoutMs = 8000,
}) {
  let pendingMode = "startup";
  let reservation = null;
  let pending = null;
  let inFlight = null;

  // One visible phase channel for the startup window (checking / downloading /
  // verified / installing). Downloading and verified come from the gate itself.
  function report(status) {
    if (typeof onStatus !== "function") return;
    try {
      onStatus(status);
    } catch {}
  }

  const actions =
    injectedActions ||
    createUpdateActions({
      app,
      dialog,
      role,
      dir,
      spawnImpl,
      fsImpl,
      onProgress,
      onStatus,
      beforeInstall: async () => {
        // Startup runs before the product exists. A manual attempt re-confirms
        // the underlying classroom state through the D1 reservation; the plain
        // canUpdate probe is reservation-blind and would deadlock.
        if (pendingMode !== "manual") return true;
        if (reservation && typeof reservation.valid === "function") {
          try {
            return (await reservation.valid()) === true;
          } catch {
            return false;
          }
        }
        return false;
      },
    });

  function releaseReservation() {
    try {
      reservation?.release?.();
    } catch {}
    reservation = null;
  }

  function cleanupPending() {
    if (!pending) return;
    try {
      if (pending.watchdog) clearTimeout(pending.watchdog);
    } catch {}
    try {
      if (pending.listener && app.removeListener) app.removeListener("will-quit", pending.listener);
    } catch {}
    pending.listener = null;
    pending.watchdog = null;
  }

  function finish(decision) {
    if (!pending) return;
    const resolve = pending.resolve;
    cleanupPending();
    releaseReservation();
    if (resolve) resolve(decision);
  }

  async function showManualNotice(notice) {
    if (!notice || process.env.UUUCLASS_TEST_NO_DIALOG === "1") return;
    await dialog
      .showMessageBox({ type: "info", title: "UUUCLASS 更新", message: notice, buttons: ["确定"] })
      .catch(() => {});
  }

  function cancelAttempt(result) {
    if (result && typeof result.cancelShutdown === "function") {
      try {
        result.cancelShutdown();
      } catch {}
    }
  }

  function run(mode, manual) {
    if (inFlight) return inFlight;
    pendingMode = mode;
    inFlight = (async () => {
      try {
        report({ phase: "checking" });
        if (manual) {
          if (typeof canUpdate !== "function") {
            const notice = refusedNotice("unknown");
            await showManualNotice(notice);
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
            await showManualNotice(notice);
            return {
              action: "enter",
              notice,
              reason: state === false ? "busy" : "unknown-state",
            };
          }
          const reserve = globalThis.__uuuclassReserveUpdate;
          if (typeof reserve !== "function") {
            const notice = "无法确认可安全安装更新的课堂状态，已取消本次更新。";
            await showManualNotice(notice);
            return { action: "enter", reason: "no-reservation", notice };
          }
          try {
            reservation = reserve();
          } catch {
            reservation = null;
          }
          if (!reservation) {
            const notice = "无法确认可安全安装更新的课堂状态，已取消本次更新。";
            await showManualNotice(notice);
            return { action: "enter", reason: "no-reservation", notice };
          }
        }
        const result = await actions.check({ manual });
        if (result && result.action === "restart") {
          // The package is verified and handed off: the install is mandatory,
          // so the window switches to its non-cancellable installing state.
          report({ phase: "installing", version: result.version || "" });
          if (reservation && typeof reservation.prepareQuit === "function") {
            let prepared = false;
            try {
              prepared = (await reservation.prepareQuit()) === true;
            } catch {
              prepared = false;
            }
            if (!prepared) {
              cancelAttempt(result);
              releaseReservation();
              const notice = "课堂或未保存工作尚未安全结束，已取消本次更新。";
              await showManualNotice(notice);
              return { action: "enter", notice, reason: "shutdown-refused" };
            }
          }
          if (
            typeof result.commitShutdown !== "function" ||
            typeof result.cancelShutdown !== "function"
          ) {
            cancelAttempt(result);
            releaseReservation();
            const notice = "更新准备不完整，已取消安装并进入当前版本。";
            await showManualNotice(notice);
            return { action: "enter", notice, reason: "missing-handoff" };
          }
          const terminal = new Promise((resolve) => {
            pending = { resolve, watchdog: null, listener: null };
          });
          pending.listener = (event) => {
            if (event && event.defaultPrevented) {
              cancelAttempt(result);
              finish("cancelled");
              return;
            }
            let committed = false;
            try {
              committed = result.commitShutdown() === true;
            } catch {
              committed = false;
            }
            if (!committed) {
              cancelAttempt(result);
              try {
                if (event && typeof event.preventDefault === "function") event.preventDefault();
              } catch {}
              finish("commit-failed");
              return;
            }
            finish("committed");
          };
          app.once("will-quit", pending.listener);
          pending.watchdog = setTimeout(() => {
            cancelAttempt(result);
            finish("timeout");
          }, shutdownTimeoutMs);
          try {
            app.quit();
          } catch {
            cancelAttempt(result);
            finish("quit-failed");
          }
          const decision = await terminal;
          if (decision === "committed") return result;
          const notice =
            decision === "commit-failed"
              ? "更新安装标记写入失败，已取消安装并进入当前版本。"
              : "更新安装已取消，已进入当前版本。";
          await showManualNotice(notice);
          return { action: "enter", notice, reason: "shutdown-" + decision };
        }
        releaseReservation();
        if (manual && result && result.notice && process.env.UUUCLASS_TEST_NO_DIALOG !== "1") {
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
        releaseReservation();
        if (pending) {
          try {
            if (pending.watchdog) clearTimeout(pending.watchdog);
            if (pending.listener && app.removeListener)
              app.removeListener("will-quit", pending.listener);
          } catch {}
          pending = null;
        }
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
      try {
        if (typeof onProgress === "function") onProgress({ done: true });
      } catch {}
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
