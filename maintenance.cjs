"use strict";
// Host-owner maintenance gate. Disabled unless the owner provisions a verifier.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const FILE = "maintenance.json";
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 60_000;
const WINDOW_RELEASE_MAX_MS = 60 * 60 * 1000;
const WINDOW_RELEASE_DEFAULT_MS = 10 * 60 * 1000;

function configPath(userData) { return path.join(userData, FILE); }
function loadProvisioning(userData) {
  try {
    const value = JSON.parse(fs.readFileSync(configPath(userData), "utf8"));
    if (value?.enabled !== true) return null;
    if (typeof value.salt !== "string" || typeof value.hash !== "string") return null;
    if (!Number.isSafeInteger(value.N) || !Number.isSafeInteger(value.r) || !Number.isSafeInteger(value.p)) return null;
    if(value.N<2||(value.N&(value.N-1))!==0||value.r<1||value.p<1||128*value.N*value.r>=128*1024*1024||Buffer.from(value.salt,'base64').length<16||Buffer.from(value.hash,'base64').length!==32)return null;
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
function initializePrivateMaintenance({userData,initializationFile,publicKey}){
  if(!initializationFile||!fs.existsSync(initializationFile))return false;
  const envelope=JSON.parse(fs.readFileSync(initializationFile,'utf8'));
  if(!publicKey||!crypto.verify(null,Buffer.from(JSON.stringify(envelope.provisioning)),publicKey,Buffer.from(envelope.signature||'','base64')))throw Error('本机维护初始化签名无效，请重新安装私有学生包');
  const value=envelope.provisioning;
  const existing=loadProvisioning(userData);
  if(existing){
    if(value.ownerRemoteAdministration===true && ['salt','hash','N','r','p'].every(k=>existing[k]===value[k])){
      fs.writeFileSync(configPath(userData),JSON.stringify({...existing,ownerRemoteAdministration:true}),{mode:0o600});
    }
    return false;
  }
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'uuu-maintenance-'));
  try{fs.writeFileSync(configPath(dir),JSON.stringify(value));if(!loadProvisioning(dir))throw Error('本机维护初始化无效，请重新安装私有学生包');}
  finally{fs.rmSync(dir,{recursive:true,force:true});}
  fs.mkdirSync(userData,{recursive:true});
  if(fs.existsSync(configPath(userData)))fs.copyFileSync(configPath(userData),configPath(userData)+'.invalid-backup');
  fs.writeFileSync(configPath(userData),JSON.stringify(value),{mode:0o600});return true;
}
function createMaintenance({ userData }) {
  let active = false;
  let classroomId = "";
  let localActive = false;
  let localClassroomId = "";
  let windowReleasedUntil = 0;
  let attempts = [];
  let unsubscribe = null;
  function inspectClassroom(classroom) {
    const current = classroom?.s?.classes?.at(-1);
    if (active && (!current || current.ended || current.id !== classroomId)) {
      active = false;
      classroomId = "";
    }
    if (localActive && localClassroomId && (!current || current.ended || current.id !== localClassroomId))
      clearLocal();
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
    return {
      provisioned: !!loadProvisioning(userData),
      active,
      classroomId,
      localActive,
      localClassroomId,
      windowRelease: windowReleaseStatus(),
    };
  }
  function activateLocal(password, currentClassroomId = "") {
    const config = loadProvisioning(userData);
    if (!config) throw Error("Maintenance is not provisioned by the host owner");
    const now = Date.now();
    attempts = attempts.filter((at) => now - at < WINDOW_MS);
    if (attempts.length >= MAX_ATTEMPTS) throw Error("Too many maintenance attempts");
    attempts.push(now);
    if (!verifyPassword(config, password)) throw Error("Maintenance authentication failed");
    localActive = true;
    localClassroomId = typeof currentClassroomId === "string" ? currentClassroomId : "";
    attempts = [];
    return status();
  }
  function deactivateLocal(password) {
    if (!localActive) return status();
    const config = loadProvisioning(userData);
    if (!config || !verifyPassword(config, password)) throw Error("Maintenance authentication failed");
    localActive = false;
    localClassroomId = "";
    windowReleasedUntil = 0;
    return status();
  }
  function clearLocal() {
    localActive = false;
    localClassroomId = "";
    windowReleasedUntil = 0;
    return status();
  }
  function bindLocalScope(scope){
    if(!localActive)return;
    if(localClassroomId&&localClassroomId!==scope)clearLocal();
    else if(scope)localClassroomId=scope;
  }
  function activateAuthorizedLocal(scope){localActive=true;localClassroomId=scope;windowReleasedUntil=8640000000000000;return status();}
  function windowReleaseStatus() {
    const released = windowReleasedUntil > Date.now();
    return { active: released, releasedUntil: released ? windowReleasedUntil : 0 };
  }
  // The approved student-local test capability: while the host owner has enabled
  // local maintenance, this host may temporarily stop enforcing its own window
  // restrictions. It is local-only, bounded in time and auditable; it never
  // weakens the teacher authority or another host's policy.
  function releaseWindow(minutes) {
    requireLocalActive();
    const requested = Number(minutes);
    const ms =
      Number.isFinite(requested) && requested > 0
        ? Math.min(requested * 60000, WINDOW_RELEASE_MAX_MS)
        : WINDOW_RELEASE_DEFAULT_MS;
    windowReleasedUntil = Date.now() + ms;
    return windowReleaseStatus();
  }
  function requireLocalActive() {
    const config = loadProvisioning(userData);
    if (!config) {
      clearLocal();
      throw Error("Maintenance provisioning was removed or disabled");
    }
    if (!localActive) throw Error("Local maintenance session is not active");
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
  function clear() { active = false; classroomId = ""; localActive = false; localClassroomId = ""; windowReleasedUntil = 0; return status(); }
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
  function applyCorrection({ classroom, classroomId, action, payload, receipt }) {
    // The teacher role is the classroom authority: corrections are audited by the
    // domain and need no maintenance password. The student-local gate is separate.
    if (!classroomId) throw Error("No active classroom");
    const operation = {
      connection: "adminConnection",
      attendance: "adminAttendance",
      check: "adminCheck",
      window: "adminWindow",
      submission: "adminSubmission",
    }[action];
    if (!operation) throw Error("Unsupported maintenance action");
    return classroom.act(operation, payload, receipt);
  }
  function correct({ classroom, classroomId, action, payload, receipt }) {
    const result = applyCorrection({ classroom, classroomId, action, payload, receipt });
    const current = classroom.current();
    return { ok: true, action, result, audit: (receipt?.receiptKey ? classroom.receiptFor(receipt.receiptKey)?.audit : current.maintenanceAudit?.at(-1)) || null };
  }
  return { status, activate, deactivate, clear, requireActive, activateLocal, deactivateLocal, clearLocal, bindLocalScope, activateAuthorizedLocal, requireLocalActive, releaseWindow, windowReleaseStatus, applyCorrection, correct, bindClassroom };
}
module.exports = { createMaintenance, loadProvisioning, verifyPassword, configPath, initializePrivateMaintenance };
