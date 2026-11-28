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

const ALLOWED_OPERATIONS = new Set(["state", "confirm", "draft", "submit"]);

function hash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function createFixtureAuthority({ maxStudents = 120, initialState } = {}) {
  let revision = 0;
  let participantCounter = 0;
  let sessionCounter = 0;
  const students = new Map(); // participantId -> record
  const sessions = new Map(); // sessionId -> { participantId, generation }
  const receipts = new Map(); // scoped key -> { payloadHash, result, revision }
  const changeListeners = new Set();
  const removalListeners = new Set();
  const deadline = 10_000_000;

  if (initialState) {
    revision = initialState.revision || 0;
    participantCounter = initialState.participantCounter || 0;
    sessionCounter = initialState.sessionCounter || 0;
    for (const [key, record] of Object.entries(initialState.students || {})) {
      students.set(key, record);
      sessions.set(record.sessionId, { participantId: key, generation: record.generation });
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
        // Listener failure is not authority failure.
      }
    }
    return revision;
  }

  function admitJoin({ classroomId, resumeCredential, studentId = "", name = "" }) {
    if (!classroomId) {
      return { ok: false, error: { code: FixtureErrorCode.ADMISSION_FAILED, message: "classroomId required" } };
    }
    if (resumeCredential) {
      const found = [...students.entries()].find(([, record]) => record.resumeCredential === resumeCredential);
      if (!found) {
        return { ok: false, error: { code: FixtureErrorCode.ADMISSION_FAILED, message: "resume credential unknown" } };
      }
      const [participantId, record] = found;
      if (record.revoked) {
        return { ok: false, error: { code: FixtureErrorCode.SESSION_REVOKED, message: "session revoked" } };
      }
      return {
        ok: true,
        sessionId: record.sessionId,
        participantId,
        generation: record.generation,
        revision,
        resumeCredential,
        snapshot: snapshot(),
      };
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
      generation: 1,
      resumeCredential: credential,
      classroomId,
      studentId: studentId || "",
      name: name || "",
      admittedAt: Date.now(),
      revoked: false,
      unknown: true,
      confirmedRound: null,
      draftVersion: 0,
      submitted: false,
    };
    students.set(participantId, record);
    sessions.set(sessionId, { participantId, generation: 1 });
    emitChange("join");
    return {
      ok: true,
      sessionId,
      participantId,
      generation: 1,
      revision,
      resumeCredential: credential,
      snapshot: snapshot(),
    };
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
    const binding = sessions.get(session?.sessionId);
    const record = students.get(binding?.participantId);
    if (!record || record.revoked || record.generation !== binding?.generation || record.generation !== session?.generation) {
      return { ok: false, error: { code: FixtureErrorCode.SESSION_REVOKED, message: "session revoked or replaced" } };
    }
    return { ok: true, record, participantId: binding.participantId };
  }

  function scopedKey(participantId, classroomId, generation, operationId) {
    return `${classroomId}:${participantId}:${generation}:${operationId}`;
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
    const key = scopedKey(found.participantId, found.record.classroomId, found.record.generation, operationId);
    const payloadHash = hash({ operation, args });
    const prior = receipts.get(key);
    if (prior) {
      if (prior.payloadHash !== payloadHash) {
        return { ok: false, error: { code: FixtureErrorCode.OPERATION_CONFLICT, message: "operationId reused with different payload" }, revision };
      }
      return { ok: true, result: prior.result, revision: prior.revision, durableCommit: true, readOnly: prior.readOnly, duplicate: true };
    }

    const record = found.record;
    let result;
    let readOnly = false;
    switch (operation) {
      case "state": {
        readOnly = true;
        result = { acknowledged: true, revision };
        break;
      }
      case "confirm": {
        if (!args || typeof args.round !== "number") {
          return { ok: false, error: { code: FixtureErrorCode.STALE_REVISION, message: "confirm requires round" }, revision };
        }
        record.confirmedRound = args.round;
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

    if (args?.__noDurableCommit === true) {
      // Test-only injection to exercise the unconfirmed-mutation path.
      return { ok: true, result, revision: revision + 1, durableCommit: false, readOnly: false };
    }

    const newRevision = emitChange(operation);
    receipts.set(key, { payloadHash, result, revision: newRevision, readOnly });
    return { ok: true, result, revision: newRevision, durableCommit: !readOnly, readOnly };
  }

  function syncSession({ session }) {
    const found = recordForSession(session);
    if (!found.ok) return found;
    return { ok: true, revision, snapshot: snapshot() };
  }

  function releaseSession(sessionId) {
    const binding = sessions.get(sessionId);
    if (!binding) return false;
    sessions.delete(sessionId);
    students.delete(binding.participantId);
    emitChange("release");
    return true;
  }

  function replaceSession(sessionId) {
    const binding = sessions.get(sessionId);
    const record = students.get(binding?.participantId);
    if (!record || record.revoked) return false;
    sessions.delete(sessionId);
    sessionCounter += 1;
    const newSessionId = `session-${sessionCounter}`;
    record.sessionId = newSessionId;
    record.generation += 1;
    sessions.set(newSessionId, { participantId: record.participantId, generation: record.generation });
    emitChange("replace");
    return { sessionId: newSessionId, participantId: record.participantId, generation: record.generation };
  }

  function revoke(sessionId, reason = "revoked") {
    const binding = sessions.get(sessionId);
    if (!binding) return false;
    const record = students.get(binding.participantId);
    record.revoked = true;
    for (const listener of removalListeners) {
      try {
        listener({ sessionId, participantId: binding.participantId, reason, revision });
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
    replaceSession,
    revoke,
    persist,
    snapshot,
    get studentCount() {
      return students.size;
    },
  };
}
