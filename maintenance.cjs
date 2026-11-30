"use strict";
// Host-owner maintenance gate. Disabled unless the owner provisions a verifier.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const FILE = "maintenance.json";
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 60_000;

function configPath(userData) { return path.join(userData, FILE); }
function loadProvisioning(userData) {
  try {
    const value = JSON.parse(fs.readFileSync(configPath(userData), "utf8"));
    if (value?.enabled !== true) return null;
    if (typeof value.salt !== "string" || typeof value.hash !== "string") return null;
    if (!Number.isSafeInteger(value.N) || !Number.isSafeInteger(value.r) || !Number.isSafeInteger(value.p)) return null;
    return value;
  } catch {
    return null;
  }
}
function verifyPassword(config, password) {
  if (!config || typeof password !== "string" || !password || password.length > 256) return false;
  const actual = crypto.scryptSync(password, Buffer.from(config.salt, "base64"), 32, {
    N: config.N, r: config.r, p: config.p, maxmem: 128 * 1024 * 1024,
  });
  const expected = Buffer.from(config.hash, "base64");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
function createMaintenance({ userData }) {
  let active = false;
  let classroomId = "";
  let localActive = false;
  let localUntil = 0;
  let attempts = [];
  let unsubscribe = null;
  function inspectClassroom(classroom) {
    if (!active) return;
    const current = classroom?.s?.classes?.at(-1);
    if (!current || current.ended || current.id !== classroomId) {
      active = false;
      classroomId = "";
    }
  }
  function bindClassroom(classroom) {
    if (unsubscribe) unsubscribe();
    unsubscribe = classroom.subscribe((event) => {
      if (event.kind === "change") inspectClassroom(classroom);
    });
    inspectClassroom(classroom);
    return () => { unsubscribe?.(); unsubscribe = null; };
  }
  function status() {
    if (localActive && Date.now() >= localUntil) localActive = false;
    return {
      provisioned: !!loadProvisioning(userData),
      active,
      classroomId,
      localActive,
      localUntil: localActive ? localUntil : 0,
    };
  }
  function activateLocal(password) {
    const config = loadProvisioning(userData);
    if (!config) throw Error("Maintenance is not provisioned by the host owner");
    const now = Date.now();
    attempts = attempts.filter((at) => now - at < WINDOW_MS);
    if (attempts.length >= MAX_ATTEMPTS) throw Error("Too many maintenance attempts");
    attempts.push(now);
    if (!verifyPassword(config, password)) throw Error("Maintenance authentication failed");
    localActive = true;
    localUntil = now + 15 * 60_000;
    attempts = [];
    return status();
  }
  function deactivateLocal(password) {
    if (!localActive) return status();
    const config = loadProvisioning(userData);
    if (!config || !verifyPassword(config, password)) throw Error("Maintenance authentication failed");
    localActive = false;
    localUntil = 0;
    return status();
  }
  function requireLocalActive() {
    const config = loadProvisioning(userData);
    if (!config) {
      localActive = false;
      localUntil = 0;
      throw Error("Maintenance provisioning was removed or disabled");
    }
    if (!localActive || Date.now() >= localUntil) {
      localActive = false;
      localUntil = 0;
      throw Error("Local maintenance session is not active");
    }
  }
  function activate(password, currentClassroomId) {
    if (!currentClassroomId) throw Error("No active classroom");
    const config = loadProvisioning(userData);
    if (!config) throw Error("Maintenance is not provisioned by the host owner");
    const now = Date.now();
    attempts = attempts.filter((at) => now - at < WINDOW_MS);
    if (attempts.length >= MAX_ATTEMPTS) throw Error("Too many maintenance attempts");
    attempts.push(now);
    if (!verifyPassword(config, password)) throw Error("Maintenance authentication failed");
    active = true;
    classroomId = currentClassroomId;
    attempts = [];
    return status();
  }
  function deactivate(password) {
    if (!active) return status();
    const config = loadProvisioning(userData);
    if (!config || !verifyPassword(config, password)) throw Error("Maintenance authentication failed");
    active = false;
    classroomId = "";
    return status();
  }
  function clear() { active = false; classroomId = ""; localActive = false; localUntil = 0; return status(); }
  function requireActive(currentClassroomId) {
    const config = loadProvisioning(userData);
    if (!config) {
      active = false;
      classroomId = "";
      throw Error("Maintenance provisioning was removed or disabled");
    }
    if (!active || !classroomId || classroomId !== currentClassroomId)
      throw Error("Maintenance mode is not active for this classroom");
  }
  function applyCorrection({ classroom, classroomId, action, payload }) {
    requireActive(classroomId);
    const operation = { connection: "adminConnection", attendance: "adminAttendance", check: "adminCheck", window: "adminWindow" }[action];
    if (!operation) throw Error("Unsupported maintenance action");
    return classroom.act(operation, payload);
  }
  function correct({ classroom, classroomId, action, payload }) {
    const result = applyCorrection({ classroom, classroomId, action, payload });
    const current = classroom.current();
    return { ok: true, action, result, audit: current.maintenanceAudit?.at(-1) || null };
  }
  return { status, activate, deactivate, clear, requireActive, activateLocal, deactivateLocal, requireLocalActive, applyCorrection, correct, bindClassroom };
}
module.exports = { createMaintenance, loadProvisioning, verifyPassword, configPath };
