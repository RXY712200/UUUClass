"use strict";
// Shared D1 update hook contract. A reservation blocks ordinary classroom start
// and only prepares shutdown; it does not install anything.
function createUpdateHooks({ canUpdate, prepareQuit }) {
  let reservation = null;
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
      release() { if (reservation === token) reservation = null; },
      async prepareQuit() {
        if (used || reservation !== token) return false;
        used = true;
        try { return (await prepareQuit()) === true; }
        finally { if (reservation === token) reservation = null; }
      },
    };
  }
  return { canUpdate: available, reserveUpdate: reserve, get reserved() { return !!reservation; } };
}
module.exports = { createUpdateHooks };
