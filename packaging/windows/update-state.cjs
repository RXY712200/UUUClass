"use strict";
// Bounded record of an install that failed after a verified handoff.
// The handoff helper writes it (Python/PowerShell side, see update-handoff.cjs);
// the app reads it before a startup install so the same package is never tried
// forever, and clears it once the running version is the version that failed.
const fs = require("node:fs");
const path = require("node:path");

const STATE_FILE = "update-state.json";

function stateFile(app) {
  try {
    return path.join(app.getPath("userData"), STATE_FILE);
  } catch {
    return "";
  }
}

function readState(app, { fsImpl = fs } = {}) {
  const file = stateFile(app);
  if (!file) return null;
  try {
    const value = JSON.parse(fsImpl.readFileSync(file, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const failedVersion = typeof value.failedVersion === "string" ? value.failedVersion : "";
    if (!failedVersion) return null;
    const failures =
      Number.isSafeInteger(value.failures) && value.failures > 0 ? value.failures : 1;
    return {
      failedVersion,
      failures,
      lastError: typeof value.lastError === "string" ? value.lastError.slice(0, 200) : "",
      at: typeof value.at === "string" ? value.at : "",
    };
  } catch {
    return null;
  }
}

function clearState(app, { fsImpl = fs } = {}) {
  try {
    fsImpl.rmSync(stateFile(app), { force: true });
    return true;
  } catch {
    return false;
  }
}

// A failed install that is now the running version did succeed after all
// (for example the helper reported a version mismatch but the installer won).
function reconcileState(app, { fsImpl = fs } = {}) {
  const state = readState(app, { fsImpl });
  if (!state) return null;
  let running = "";
  try {
    running = app.getVersion();
  } catch {
    running = "";
  }
  if (running && state.failedVersion === running) {
    clearState(app, { fsImpl });
    return null;
  }
  return state;
}

module.exports = { STATE_FILE, stateFile, readState, clearState, reconcileState };
