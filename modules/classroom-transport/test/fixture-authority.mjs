// Test-only durable authority fixture for classroom-transport regression tests.
//
// It atomically mutates a logical mutation and a committed receipt in memory and
// can be serialized/restored to simulate a restart. It is NOT a production
// authority: production durability belongs to the teaching-domain authority.

import { randomBytes } from "node:crypto";
import { createHash } from "node:crypto";

export const FixtureErrorCode = Object.freeze({
  CLASSROOM_FULL: "CLASSROOM_FULL",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  SESSION_REVOKED: "SESSION_REVOKED",
  STALE_REVISION: "STALE_REVISION",
  EXPIRED: "EXPIRED",
  UNKNOWN_OPERATION: "UNKNOWN_OPERATION",
  OPERATION_CONFLICT: "OPERATION_CONFLICT",
  ADMISSION_FAILED: "ADMISSION_FAILED",
});

function hash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

const ALLOWED_OPERATIONS = new Set(["state", "confirm", "draft", "submit"]);

export function createFixtureAuthority({ maxStudents = 120, initialState } = {}) {
  let revision = 0;
  let participantCounter = 0;
  let sessionCounter = 0;
  const students = new Map(); // participantId -> record
  const sessions = new Map(); // sessionId -> participantId
  const receipts = new Map(); // operationId -> {payloadHash, result, revision}
  const changeListeners = new Set();
  const removalListeners = new Set();
  const deadline = 10_000_000;

  if (initialState) {
    revision = initialState.revision || 0;
    participantCounter = initialState.participantCounter || 0;
    sessionCounter = initialState.sessionCounter || 0;
    for (const [key, record] of Object.entries(initialState.students || {})) {
      students.set(key, record);
      sessions.set(record.sessionId, key);
    }
    for (const [key, receipt] of Object.entries(initialState.receipts || {})) {
      receipts.set(key, receipt);
    }
  }

  function emitChange(reason) {
    revision += 1;
    for (const listener of changeListeners) {
      try {
        listener({ classroomId: "fixture", revision, reason });
      } catch {
        // Listener failure is not transport authority failure.
      }
    }
    return revision;
  }

  function admitJoin({ classroomId, resumeCredential }) {
    if (!classroomId) {
      return { ok: false, error: { code: FixtureErrorCode.ADMISSION_FAILED, message: "classroomId required" } };
    }
    if (resumeCredential) {
      const found = [...sessions.entries()].find(([, participantId]) => students.get(participantId)?.resumeCredential === resumeCredential);
      if (!found) {
        return { ok: false, error: { code: FixtureErrorCode.ADMISSION_FAILED, message: "resume credential unknown" } };
      }
      const record = students.get(found[1]);
      if (record.revoked) {
        return { ok: false, error: { code: FixtureErrorCode.SESSION_REVOKED, message: "session revoked" } };
      }
      return { ok: true, sessionId: record.sessionId, participantId: record.participantId, revision, resumeCredential, snapshot: snapshot() };
    }
    if (students.size >= maxStudents) {
      return { ok: false, error: { code: FixtureErrorCode.CLASSROOM_FULL, message: "classroom full" } };
    }
    participantCounter += 1;
    sessionCounter += 1;
    const participantId = `participant-${participantCounter}`;
    const sessionId = `session-${sessionCounter}`;
    const credential = `cred-${randomBytes(16).toString("hex")}`;
    const record = {
      participantId,
      sessionId,
      resumeCredential: credential,
      classroomId,
      admittedAt: Date.now(),
      revoked: false,
      unknown: true,
      confirmedVersion: null,
      draftVersion: 0,
      submitted: false,
    };
    students.set(participantId, record);
    sessions.set(sessionId, participantId);
    emitChange("join");
    return { ok: true, sessionId, participantId, revision, resumeCredential: credential, snapshot: snapshot() };
  }

  function snapshot() {
    return {
      revision,
      deadline,
      currentExercise: "fixture-exercise",
      activeStudents: students.size,
    };
  }

  function recordForSession(session) {
    const participantId = sessions.get(session?.sessionId);
    const record = students.get(participantId);
    if (!record || record.revoked) {
      return { ok: false, error: { code: FixtureErrorCode.SESSION_REVOKED, message: "session revoked" } };
    }
    return { ok: true, record };
  }

  function command({ session, operationId, operation, args, expectedRevision }) {
    const found = recordForSession(session);
    if (!found.ok) return found;
    if (!ALLOWED_OPERATIONS.has(operation)) {
      return { ok: false, error: { code: FixtureErrorCode.UNKNOWN_OPERATION, message: "unknown operation" }, revision };
    }
    if (expectedRevision !== undefined && expectedRevision !== revision) {
      return { ok: false, error: { code: FixtureErrorCode.STALE_REVISION, message: "stale revision" }, revision };
    }
    const payloadHash = hash({ operation, args });
    const prior = receipts.get(operationId);
    if (prior) {
      if (prior.payloadHash !== payloadHash) {
        return { ok: false, error: { code: FixtureErrorCode.OPERATION_CONFLICT, message: "operationId reused with different payload" }, revision };
      }
      return { ok: true, result: prior.result, revision, durableCommit: true, duplicate: true };
    }

    const record = found.record;
    let result;
    switch (operation) {
      case "state": {
        result = { acknowledged: true, revision };
        break;
      }
      case "confirm": {
        if (!args || typeof args.round !== "number") {
          return { ok: false, error: { code: FixtureErrorCode.STALE_REVISION, message: "confirm requires round" }, revision };
        }
        record.confirmedVersion = revision + 1;
        result = { round: args.round, revision: revision + 1 };
        break;
      }
      case "draft": {
        if (!args || typeof args.exerciseId !== "string") {
          return { ok: false, error: { code: FixtureErrorCode.STALE_REVISION, message: "draft requires exerciseId" }, revision };
        }
        if (args.exerciseId !== snapshot().currentExercise) {
          return { ok: false, error: { code: FixtureErrorCode.EXPIRED, message: "exercise expired" }, revision };
        }
        record.draftVersion = (record.draftVersion || 0) + 1;
        result = { exerciseId: args.exerciseId, version: record.draftVersion, revision: revision + 1 };
        break;
      }
      case "submit": {
        if (!args || typeof args.exerciseId !== "string" || typeof args.version !== "number") {
          return { ok: false, error: { code: FixtureErrorCode.STALE_REVISION, message: "submit requires exerciseId and version" }, revision };
        }
        if (args.exerciseId !== snapshot().currentExercise) {
          return { ok: false, error: { code: FixtureErrorCode.EXPIRED, message: "exercise expired" }, revision };
        }
        record.submitted = true;
        result = { submitted: true, exerciseId: args.exerciseId, version: args.version, revision: revision + 1 };
        break;
      }
    }
    const newRevision = emitChange(operation);
    receipts.set(operationId, { payloadHash, result, revision: newRevision });
    return { ok: true, result, revision: newRevision, durableCommit: true };
  }

  function syncSession({ session }) {
    const found = recordForSession(session);
    if (!found.ok) return found;
    return { ok: true, revision, snapshot: snapshot() };
  }

  function releaseSession(sessionId) {
    const participantId = sessions.get(sessionId);
    if (!participantId) return false;
    const record = students.get(participantId);
    if (!record) return false;
    sessions.delete(sessionId);
    students.delete(participantId);
    emitChange("release");
    return true;
  }

  function revoke(sessionId, reason = "revoked") {
    const participantId = sessions.get(sessionId);
    if (!participantId) return false;
    const record = students.get(participantId);
    record.revoked = true;
    for (const listener of removalListeners) {
      try {
        listener({ sessionId, participantId, reason, revision });
      } catch {
        // Ignore listener errors.
      }
    }
    return true;
  }

  function persist() {
    return {
      revision,
      participantCounter,
      sessionCounter,
      students: Object.fromEntries(students),
      receipts: Object.fromEntries(receipts),
    };
  }

  function subscribeChanges(listener) {
    changeListeners.add(listener);
    return () => changeListeners.delete(listener);
  }

  function subscribeRemovals(listener) {
    removalListeners.add(listener);
    return () => removalListeners.delete(listener);
  }

  return {
    admitJoin,
    command,
    syncSession,
    subscribeChanges,
    subscribeRemovals,
    releaseSession,
    revoke,
    persist,
    snapshot,
    get studentCount() {
      return students.size;
    },
  };
}
