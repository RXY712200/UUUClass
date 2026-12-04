// C.1 integration: the existing A Classroom/Gateway is the single teaching
// authority. This adapter exposes it through the transport authority contract
// (admitJoin/command/syncSession) without a second roster, session or
// persistence store. Transport sessions are opaque; student claims never
// become identities directly.
import { createHash, randomUUID } from "node:crypto";

const digest = (value) => createHash("sha256").update(value).digest("hex");

const ERROR_CODES = [
  [/^Operation conflict/i, "OPERATION_CONFLICT"],
  [/^Stale draft version/i, "STALE_REVISION"],
  [/^Invalid session|^Session mismatch/i, "SESSION_REVOKED"],
  [/^Classroom full/i, "CLASSROOM_FULL"],
  [/^Attendance confirmation pending/i, "ADMISSION_FAILED"],
  [/already has a session|^Identity already active|^Leave current identity/i, "ADMISSION_FAILED"],
  [/^Exercise closed|^Exercise unavailable|^Unknown operation/i, "EXPIRED"],
  [/^No open attendance check|^Unknown attendance check/i, "STALE_REVISION"],
  [/^Invalid resume credential|^Invalid session token|^ID is not on roster/i, "ADMISSION_FAILED"],
];

function errorCodeFor(message) {
  for (const [pattern, code] of ERROR_CODES) if (pattern.test(message)) return code;
  return "AUTHORITY_ERROR";
}

export function createClassroomAuthority({ classroom, gateway, options = {} }) {
  const reconnectGraceMs = options.reconnectGraceMs ?? 30_000;
  const maxAdmissions = options.maxAdmissions ?? 512;
  const admissionTtlMs = options.admissionTtlMs ?? 10 * 60_000;
  const requireJoinCapability = options.requireJoinCapability === true;
  const sessions = new Map(); // transport sessionId -> record
  const admissions = new Map(); // `${classroomId}:${admissionId}` -> entry
  const generations = new Map(); // `${classroomId}:${identityId}` -> number
  const timers = new Map();
  const changeListeners = new Set();
  const removalListeners = new Set();
  let transport = null;
  let media = null;
  let closed = false;

  const unsubscribeDomain = classroom.subscribe((event) => {
    if (event.kind === "change") {
      for (const listener of changeListeners) {
        try {
          listener({
            classroomId: event.classroomId,
            revision: event.revision,
            reason: "change",
          });
        } catch {}
      }
      return;
    }
    if (event.kind !== "removal") return;
    for (const listener of removalListeners) {
      try {
        listener({
          sessionId: "",
          participantId: event.participantId,
          recordId: event.recordId,
          classroomId: event.classroomId,
          reason: event.reason,
          revision: event.revision,
        });
      } catch {}
    }
    // Bind the removal to the transport session(s) owned by that identity.
    for (const record of [...sessions.values()]) {
      if (
        record.classroomId === event.classroomId &&
        record.identityId === event.recordId &&
        digest(record.domainToken) === event.sessionGeneration
      )
        revoke(record.sessionId, event.reason, event.revision);
    }
  });

  function revision() {
    return classroom.s.revision || 0;
  }
  function currentClassroom() {
    const current = classroom.s.classes.at(-1);
    if (!current || current.ended) throw Error("No active classroom");
    return current;
  }
  function clearTimer(sessionId) {
    const timer = timers.get(sessionId);
    if (timer) clearTimeout(timer);
    timers.delete(sessionId);
  }
  function viewFor(record) {
    // tick() keeps authoritative deadline collection active even when the
    // teacher window is idle; the view itself is a projection, not a clone of
    // the whole classroom for every student poll.
    classroom.tick();
    const view = gateway.studentView(classroom.s, {
      id: record.identityId,
      classroom: record.classroomId,
      token: record.domainToken,
    });
    return media ? {...view,media:media.view(record)} : view;
  }
  function pruneAdmissions() {
    const now = Date.now();
    for (const [key, entry] of admissions) {
      if (now - entry.at > admissionTtlMs) admissions.delete(key);
    }
    if (admissions.size > maxAdmissions) {
      const keys = [...admissions.keys()];
      for (const key of keys.slice(0, admissions.size - maxAdmissions))
        admissions.delete(key);
    }
  }
  function sessionFor(classroomId, identityId) {
    for (const record of sessions.values())
      if (record.classroomId === classroomId && record.identityId === identityId)
        return record;
    return null;
  }
  function newRecord({
    classroomId,
    identityId,
    domainToken,
    admissionId,
    resumeCredential,
    socketId,
  }) {
    const current = currentClassroom();
    const key = `${classroomId}:${identityId}`;
    const generation = (generations.get(key) || 0) + 1;
    generations.set(key, generation);
    const presence = current.presence?.[identityId];
    const record = {
      sessionId: randomUUID(),
      classroomId,
      identityId,
      domainToken,
      socketId: socketId || "",
      participantId: presence?.participantId || randomUUID(),
      generation,
      admissionId,
      resumeCredential: resumeCredential || "",
      connected: true,
      revoked: false,
    };
    sessions.set(record.sessionId, record);
    try { classroom.markCheckPresence(identityId, "join"); } catch {}
    return record;
  }
  function resultFor(record, extra = {}) {
    return {
      ok: true,
      sessionId: record.sessionId,
      participantId: record.participantId,
      identityRef: classroom.identityRef(record.identityId),
      generation: record.generation,
      revision: revision(),
      resumeCredential: record.resumeCredential,
      admissionId: record.admissionId,
      snapshot: viewFor(record),
      ...extra,
    };
  }
  function rememberAdmission(record, claims, claimDigest) {
    admissions.set(`${record.classroomId}:${record.admissionId}`, {
      sessionId: record.sessionId,
      identityId: record.identityId,
      resumeCredential: record.resumeCredential,
      studentId: claims?.studentId || "",
      name: claims?.name || "",
      claimDigest: claimDigest || "",
      at: Date.now(),
    });
    pruneAdmissions();
  }
  function releaseSeat(record, reason) {
    void media?.removeSession?.(record)?.catch(() => {});
    try {
      const current = currentClassroom();
      if (current.sessions[record.identityId] === record.domainToken)
        classroom.act("disconnect", {
          id: record.identityId,
          token: record.domainToken,
          reason,
          revoke: false,
        });
    } catch {
      // A missing or replaced seat is already released; history is preserved.
    }
  }

  function revoke(sessionId, reason = "revoked", rev) {
    const record = sessions.get(sessionId);
    if (!record) return false;
    record.revoked = true;
    void media?.removeSession?.(record)?.catch(() => {});
    sessions.delete(sessionId);
    clearTimer(sessionId);
    for (const [key, entry] of admissions)
      if (entry.sessionId === sessionId || entry.identityId === record.identityId)
        admissions.delete(key);
    releaseSeat(record, reason);
    if (transport) {
      try {
        transport.revokeSession(sessionId, reason, rev);
      } catch {}
    }
    return true;
  }

  function supersede(existing, reason) {
    if (!existing) return;
    existing.revoked = true;
    void media?.removeSession?.(existing)?.catch(() => {});
    sessions.delete(existing.sessionId);
    clearTimer(existing.sessionId);
    releaseSeat(existing, reason);
    if (transport) {
      try {
        transport.revokeSession(existing.sessionId, reason, revision());
      } catch {}
    }
  }

  function admissionError(message, code = errorCodeFor(message)) {
    return { ok: false, error: { code, message } };
  }

  function admitKnownOrUnknown({ classroomId, admissionId, studentId, name }) {
    const current = currentClassroom();
    if (classroomId !== current.id)
      return admissionError("No active classroom", "ADMISSION_FAILED");
    const admitted = gateway.admit({
      id: typeof studentId === "string" ? studentId : "",
      name: typeof name === "string" ? name : "",
      token: randomUUID(),
    });
    return { ok: true, ...admitted };
  }

  function admitResume({ classroomId, resumeCredential }) {
    const current = currentClassroom();
    if (classroomId !== current.id)
      return admissionError("No active classroom", "ADMISSION_FAILED");
    if (typeof resumeCredential !== "string" || !resumeCredential)
      return admissionError("Invalid resume credential", "ADMISSION_FAILED");
    const token = randomUUID();
    const joined = classroom.act("resume", {
      credential: resumeCredential,
      classroom: current.id,
      token,
    });
    if (joined?.admissionPending)
      return admissionError("Attendance confirmation pending", "ADMISSION_FAILED");
    return {
      ok: true,
      identityId: joined.identityId,
      token,
      resumeCredential,
    };
  }

  function hintIdentity(current, { studentId, name, resumeCredential }) {
    if (resumeCredential) {
      const record = current.resume?.[digest(resumeCredential)];
      if (record && !record.revoked) return record.id;
    }
    const roster = current.students?.[studentId];
    const trimmed = typeof name === "string" ? name.trim() : "";
    if (roster?.name && roster.name === trimmed) return studentId;
    return null;
  }

  return {
    setTransport(value) {
      transport = value;
    },
    get transport() {
      return transport;
    },
    async admitJoin({
      classroomId,
      admissionId,
      resumeCredential,
      studentId,
      name,
      socketId,
      joinCapability = "",
      route = "",
    }) {
      if (closed) return admissionError("Authority closed", "AUTHORITY_ERROR");
      let current;
      try {
        current = currentClassroom();
      } catch (error) {
        return admissionError(error.message, "ADMISSION_FAILED");
      }
      if (classroomId !== current.id)
        return admissionError("No active classroom", "ADMISSION_FAILED");
      const claims = {
        studentId: typeof studentId === "string" ? studentId : "",
        name: typeof name === "string" ? name.trim() : "",
      };
      // The admission ID is a confidential retry secret: high entropy, bound to
      // the original claims. A retry may only resolve the same participant
      // when it presents the same secret and identical claims.
      const suppliedAdmissionId =
        typeof admissionId === "string" ? admissionId : "";
      if (socketId && suppliedAdmissionId && !/^[A-Za-z0-9_-]{32,128}$/.test(suppliedAdmissionId))
        return admissionError("admissionId must be a 32+ character secret", "ADMISSION_FAILED");
      const stableAdmissionId = suppliedAdmissionId || `admission-${randomUUID()}`;
      const claimDigest = digest(JSON.stringify({ classroomId, ...claims }));
      // A normal join must present a teacher-issued, unpredictable, scoped join
      // capability. An authenticated resume is proven by its credential.
      if (!resumeCredential && requireJoinCapability) {
        const capability = classroom.joinCapability(joinCapability, {
          classroomId,
          route,
        });
        if (!capability)
          return admissionError(
            "Join information is invalid, expired or revoked",
            "ADMISSION_FAILED",
          );
      }
      // Authenticated resume may replace a connected session: the credential
      // proves ownership, unlike a roster-claim join.
      if (resumeCredential) {
        const record = current.resume?.[digest(resumeCredential)];
        if (!record || record.revoked)
          return admissionError("Invalid resume credential", "ADMISSION_FAILED");
        const existing = sessionFor(classroomId, record.id);
        if (existing) supersede(existing, "superseded");
        let admitted;
        try {
          admitted = admitResume({ classroomId, resumeCredential });
        } catch (error) {
          return admissionError(error.message);
        }
        if (!admitted.ok) return admitted;
        const resumed = newRecord({
          classroomId,
          identityId: admitted.identityId,
          domainToken: admitted.token,
          admissionId: stableAdmissionId,
          resumeCredential: admitted.resumeCredential,
          socketId,
        });
        return resultFor(resumed, { resumed: true });
      }
      // A join retry with the same confidential admission secret resolves the
      // prior admission only when the claims match.
      const prior = admissions.get(`${classroomId}:${stableAdmissionId}`);
      if (prior) {
        if (prior.claimDigest && prior.claimDigest !== claimDigest)
          return admissionError(
            "Admission retry claims do not match the original admission",
            "ADMISSION_CONFLICT",
          );
        const live = sessions.get(prior.sessionId);
        if (live && !live.revoked) {
          live.connected = true;
          live.socketId = socketId || live.socketId;
          try { classroom.markCheckPresence(live.identityId, "join"); } catch {}
          clearTimer(live.sessionId);
          return resultFor(live, { idempotent: true });
        }
        const retry = prior.resumeCredential
          ? admitResume({ classroomId, resumeCredential: prior.resumeCredential })
          : admitKnownOrUnknown({
              classroomId,
              admissionId: stableAdmissionId,
              studentId: prior.studentId,
              name: prior.name,
            });
        if (!retry.ok) return retry;
        const existingRetry = sessionFor(classroomId, retry.identityId);
        if (existingRetry) supersede(existingRetry, "superseded");
        const record = newRecord({
          classroomId,
          identityId: retry.identityId,
          domainToken: retry.token,
          admissionId: stableAdmissionId,
          resumeCredential: retry.resumeCredential,
          socketId,
        });
        rememberAdmission(
          record,
          { studentId: prior.studentId, name: prior.name },
          prior.claimDigest,
        );
        return resultFor(record, { idempotent: true });
      }
      const hint = hintIdentity(current, { studentId, name, resumeCredential });
      if (hint) {
        const existing = sessionFor(classroomId, hint);
        if (existing && existing.connected && existing.admissionId !== stableAdmissionId)
          return admissionError("ID already has a session", "ADMISSION_FAILED");
        if (existing) supersede(existing, "superseded");
      }
      let admitted;
      try {
        admitted = admitKnownOrUnknown({
          classroomId,
          admissionId: stableAdmissionId,
          studentId,
          name,
        });
      } catch (error) {
        return admissionError(error.message);
      }
      if (!admitted.ok) return admitted;
      const existing = sessionFor(classroomId, admitted.identityId);
      if (existing) {
        if (existing.connected)
          return admissionError("ID already has a session", "ADMISSION_FAILED");
        supersede(existing, "superseded");
      }
      const record = newRecord({
        classroomId,
        identityId: admitted.identityId,
        domainToken: admitted.token,
        admissionId: stableAdmissionId,
        resumeCredential: admitted.resumeCredential,
        socketId,
      });
      rememberAdmission(record, claims, claimDigest);
      return resultFor(record);
    },

    async command({ session, socketId, operationId, operation, args, expectedRevision }) {
      const record = sessions.get(session?.sessionId);
      if (!record || record.revoked)
        return { ok: false, error: { code: "SESSION_REVOKED", message: "Invalid session" }, revision: revision() };
      if (socketId && record.socketId && socketId !== record.socketId)
        return {
          ok: false,
          error: { code: "SESSION_REVOKED", message: "Session belongs to another connection" },
          revision: revision(),
        };
      let current;
      try {
        current = currentClassroom();
      } catch (error) {
        return { ok: false, error: { code: "SESSION_EXPIRED", message: error.message }, revision: revision() };
      }
      if (
        current.id !== record.classroomId ||
        current.sessions[record.identityId] !== record.domainToken
      )
        return { ok: false, error: { code: "SESSION_REVOKED", message: "Invalid session" }, revision: revision() };
      const bound = {
        ...(args && typeof args === "object" ? args : {}),
        id: record.identityId,
        token: record.domainToken,
        classroom: record.classroomId,
      };
      const logicalArgs = { ...(args && typeof args === "object" ? args : {}) };
      delete logicalArgs.id;
      delete logicalArgs.token;
      delete logicalArgs.classroom;
      delete logicalArgs.requestId;
      delete logicalArgs.activity;
      const receiptKey = `${record.classroomId}:${record.identityId}:${operationId}`;
      const payloadDigest = digest(
        JSON.stringify({ operation, args: logicalArgs, id: record.identityId }),
      );
      // Every authenticated command refreshes authoritative liveness only; a
      // poll is never counted as attendance or meaningful activity.
      try {
        classroom.act("heartbeat", bound);
      } catch {}
      if(['administratorAuthenticate','administratorView','administratorCorrect'].includes(operation)){
        try{
          const admin=options.administrator;if(!admin)throw Error('Administrator identity is not authorized by the teacher');
          const result=operation==='administratorAuthenticate'?await admin.authorize(record,args?.password):operation==='administratorView'?await admin.view(record):await admin.correct(record,args||{},{receiptKey,digest:payloadDigest,identityKey:`${record.classroomId}:${record.identityId}`,classroomId:record.classroomId});
          return {ok:true,readOnly:operation!=='administratorCorrect',durableCommit:operation==='administratorCorrect',result,revision:revision()};
        }catch(error){return {ok:false,error:{code:error.persistence||error.retention?'COMMIT_UNCONFIRMED':'ADMIN_REFUSED',message:error.message},revision:revision()};}
      }
      if (["mediaGrantClaim", "mediaGrantRenew", "mediaGrantRetire"].includes(operation)) {
        if (!media)
          return { ok: false, error: { code: "MEDIA_UNAVAILABLE", message: "Media not provisioned" }, revision: revision() };
        try {
          if (operation === "mediaGrantClaim") {
            const grant = await media.grantForStudent(record);
            // The private grant is returned only over this authenticated student
            // transport; it is never placed in the classroom snapshot/renderer.
            return { ok: true, readOnly: true, result: { grant }, revision: revision() };
          }
          if (operation === "mediaGrantRenew") {
            const grant = await media.grantRenew(record, {...args,operationId});
            return { ok: true, readOnly: true, result: { grant }, revision: revision() };
          }
          const retirement = await media.grantRetire(record, args || {});
          return { ok: true, readOnly: true, result: retirement, revision: revision() };
        } catch (error) {
          return { ok: false, error: { code: "MEDIA_REFUSED", message: error.message }, revision: revision() };
        }
      }
      if (operation === "state") {
        // Bounded, validated save hints ride the read-only poll so remote seat
        // protection matches the local A behaviour. Liveness stays distinct.
        if (args?.activity && typeof args.activity === "object") {
          if(typeof args.activity.windowPresent === "boolean")record.windowPresent=args.activity.windowPresent;
          try {
            classroom.act("heartbeat", {
              id: record.identityId,
              token: record.domainToken,
              classroom: record.classroomId,
              pendingSave: args.activity.pendingSave === true,
              submitting: args.activity.submitting === true,
            });
          } catch {}
        }
        if (typeof args?.appVersion === "string" && args.appVersion.trim()) {
          try {
            classroom.act("setVersion", { studentId: record.identityId, version: args.appVersion.slice(0, 40) });
          } catch {}
        }
        return {
          ok: true,
          readOnly: true,
          durableCommit: false,
          result: viewFor(record),
          revision: revision(),
        };
      }
      if (["mediaDemand","mediaRelease","mediaStatus"].includes(operation)) {
        if(!media)return {ok:false,error:{code:"MEDIA_UNAVAILABLE",message:"Media not provisioned"},revision:revision()};
        try{return {ok:true,readOnly:true,result:{...viewFor(record),media:await media.command(record,operation,args)},revision:revision()};}
        catch(error){return {ok:false,error:{code:"MEDIA_REFUSED",message:error.message},revision:revision()};}
      }
      if (!["draft", "submit", "confirm", "present", "checkAck", "checkRespond", "getMaterial", "thumbnailUpload", "resourceMissing", "resourcePut", "resourceGet"].includes(operation))
        return { ok: false, error: { code: "UNKNOWN_OPERATION", message: "operation is not permitted" }, revision: revision() };
      // Deduplication precedes the revision and version gates: a retry of an
      // already committed operation must return its durable outcome or a
      // payload conflict even if the classroom moved on.
      const prior = classroom.receiptFor(receiptKey);
      if (prior) {
        if (prior.digest !== payloadDigest)
          return {
            ok: false,
            error: { code: "OPERATION_CONFLICT", message: "operationId reused with different payload" },
            revision: revision(),
          };
        return {
          ok: true,
          readOnly: false,
          durableCommit: true,
          duplicate: true,
          historicalRevision: prior.revision,
          historicalAt: prior.at,
          result: viewFor(record),
          revision: revision(),
        };
      }
      // A network draft/submit must carry a positive explicit version: the
      // domain version guard is what fences old retries once draft receipts are
      // compacted, so an unversioned network write is rejected instead of
      // allowing a late overwrite. The local/legacy domain path is unchanged.
      if (
        (operation === "draft" || operation === "submit") &&
        (!Number.isSafeInteger(bound.version) || bound.version < 1)
      )
        return {
          ok: false,
          error: { code: "MALFORMED_REQUEST", message: "version required" },
          revision: revision(),
        };
      if (
        expectedRevision !== undefined &&
        (!Number.isSafeInteger(expectedRevision) || expectedRevision !== revision())
      )
        return { ok: false, error: { code: "STALE_REVISION", message: "Stale draft version" }, revision: revision() };
      if (["resourceMissing","resourcePut","resourceGet"].includes(operation)) {
        try { return {ok:true,readOnly:operation!=="resourcePut",result:classroom.resourceCommand(operation,bound,{id:record.identityId,token:bound.token}),revision:revision()}; }
        catch(error){ return {ok:false,error:{code:"RESOURCE_ERROR",message:error.message},revision:revision()}; }
      }
      if (operation === "getMaterial") {
        try {
          return { ok: true, result: { material: classroom.act("getMaterial", bound) }, revision: revision() };
        } catch (error) {
          return { ok: false, error: { code: errorCodeFor(error.message), message: error.message }, revision: revision() };
        }
      }
      try {
        classroom.act(operation, bound, {
          receiptKey,
          digest: payloadDigest,
          identityKey: `${record.classroomId}:${record.identityId}`,
          classroomId: record.classroomId,
        });
      } catch (error) {
        if (error.retention || error.persistence)
          return {
            ok: false,
            error: {
              code: "COMMIT_UNCONFIRMED",
              message: "authority persistence was not confirmed; retry the same operation",
            },
            revision: revision(),
          };
        return {
          ok: false,
          error: { code: errorCodeFor(error.message), message: error.message },
          revision: revision(),
        };
      }
      if(media && ["checkAck","checkRespond"].includes(operation))await media.checkEvent(record,operation,args);
      const immutable = classroom.lastOutcome === "immutable-submission";
      return {
        ok: true,
        readOnly: false,
        durableCommit: true,
        duplicate: false,
        // A repeated submit of an immutable snapshot is confirmed, but it is
        // not a new durable mutation and has no fresh receipt.
        immutable,
        result: viewFor(record),
        revision: revision(),
      };
    },

    async syncSession({ session, socketId }) {
      const record = sessions.get(session?.sessionId);
      if (!record || record.revoked)
        return { ok: false, error: { code: "SESSION_REVOKED", message: "Invalid session" }, revision: revision() };
      if (socketId && record.socketId && socketId !== record.socketId)
        return {
          ok: false,
          error: { code: "SESSION_REVOKED", message: "Session belongs to another connection" },
          revision: revision(),
        };
      let current;
      try {
        current = currentClassroom();
      } catch (error) {
        return { ok: false, error: { code: "SESSION_EXPIRED", message: error.message }, revision: revision() };
      }
      if (
        current.id !== record.classroomId ||
        current.sessions[record.identityId] !== record.domainToken
      )
        return { ok: false, error: { code: "SESSION_REVOKED", message: "Invalid session" }, revision: revision() };
      return { ok: true, revision: revision(), snapshot: viewFor(record) };
    },

    releaseSession(sessionId, reason = "released", socketId = "") {
      const record = sessions.get(sessionId);
      if (!record) return false;
      // A late admission cleanup from an old socket must not release the seat
      // that its replacement already owns.
      if (socketId && record.socketId && socketId !== record.socketId) return false;
      sessions.delete(sessionId);
      clearTimer(sessionId);
      for (const [key, entry] of admissions)
        if (entry.sessionId === sessionId) admissions.delete(key);
      releaseSeat(record, reason);
      return true;
    },

    onTransportDisconnect({ session, socketId }) {
      const record = sessions.get(session?.sessionId);
      if (!record) return;
      // A replaced socket must not release the seat that its replacement now
      // owns; only the current socket may mark the session disconnected.
      if (socketId && record.socketId && socketId !== record.socketId) return;
      try { classroom.markCheckPresence(record.identityId, "leave"); } catch {}
      record.connected = false;
      record.disconnectedAt=Date.now();
      record.socketId = "";
      clearTimer(record.sessionId);
      if (reconnectGraceMs > 0) {
        const timer = setTimeout(() => {
          timers.delete(record.sessionId);
          const live = sessions.get(record.sessionId);
          if (live && !live.connected) {
            sessions.delete(live.sessionId);
            releaseSeat(live, "transport-disconnect");
          }
        }, reconnectGraceMs);
        timer.unref?.();
        timers.set(record.sessionId, timer);
      }
    },

    subscribeChanges(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    subscribeRemovals(listener) {
      removalListeners.add(listener);
      return () => removalListeners.delete(listener);
    },
    close() {
      closed = true;
      try {
        unsubscribeDomain();
      } catch {}
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      sessions.clear();
      admissions.clear();
      changeListeners.clear();
      removalListeners.clear();
    },
    setMedia(value){media=value;if(media)media.connectionState=(participantId,sessionId)=>{const r=sessions.get(sessionId);return r&&r.participantId===participantId&&!r.revoked?{online:!!(r.connected&&r.socketId),offline:!r.connected&&Date.now()-(r.disconnectedAt||Date.now())>=reconnectGraceMs}: {online:false,offline:true};};},
    windowPresence(classroomId){return Object.fromEntries([...sessions.values()].filter(r=>r.classroomId===classroomId&&r.connected).map(r=>[r.identityId,r.windowPresent!==false]));},
    liveConnections(classroomId){return Object.fromEntries([...sessions.values()].filter(r=>r.classroomId===classroomId&&r.connected&&r.socketId).map(r=>[r.identityId,true]));},
    // Test/diagnostic helpers.
    get sessionCount() {
      return sessions.size;
    },
    sessionFor,
  };
}
