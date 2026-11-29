"use strict";
// Shared D1 update hook contract. A reservation blocks ordinary classroom start
// and only prepares shutdown; it does not install anything.
function createUpdateHooks({ canUpdate, prepareQuit, onCancel }) {
  let reservation = null;
  function cancel() {
    try { onCancel?.(); } catch {}
  }
  function safeIdle() {
    try { return canUpdate() === true; } catch { return false; }
  }
  function available() { return !reservation && safeIdle(); }
  function reserve() {
    if (!available()) return null;
    const token = Symbol("update-reservation");
    reservation = token;
    let used = false;
    return {
      valid() { return reservation === token && safeIdle(); },
      release() {
        if (reservation === token) {
          reservation = null;
          cancel();
        }
      },
      async prepareQuit() {
        if (used || reservation !== token) return false;
        used = true;
        try {
          const ready = (await prepareQuit()) === true;
          if (!ready && reservation === token) {
            reservation = null;
            cancel();
          }
          return ready;
        } catch {
          if (reservation === token) {
            reservation = null;
            cancel();
          }
          return false;
        }
      },
    };
  }
  return { canUpdate: available, reserveUpdate: reserve, get reserved() { return !!reservation; } };
}
module.exports = { createUpdateHooks };
