import { Server as SocketIOServer } from "socket.io";
import { io as socketIOClient } from "socket.io-client";
import { Server as HttpsServer } from "node:https";
import { isIP } from "node:net";

export const TRANSPORT_PROTOCOL_VERSION = 1;

export const ErrorCode = Object.freeze({
  INVALID_VERSION: "INVALID_VERSION",
  MALFORMED_REQUEST: "MALFORMED_REQUEST",
  UNAUTHORIZED: "UNAUTHORIZED",
  ADMISSION_FAILED: "ADMISSION_FAILED",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  SESSION_REVOKED: "SESSION_REVOKED",
  STALE_REVISION: "STALE_REVISION",
  OPERATION_CONFLICT: "OPERATION_CONFLICT",
  UNKNOWN_OPERATION: "UNKNOWN_OPERATION",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  RATE_LIMITED: "RATE_LIMITED",
  NOT_CONNECTED: "NOT_CONNECTED",
  NOT_READY: "NOT_READY",
  ACK_TIMEOUT: "ACK_TIMEOUT",
  COMMIT_UNCONFIRMED: "COMMIT_UNCONFIRMED",
  AUTHORITY_ERROR: "AUTHORITY_ERROR",
});

export const ALLOWED_STUDENT_OPERATIONS = Object.freeze(["administratorAuthenticate", "administratorView", "administratorCorrect", "state", "confirm", "draft", "submit", "present", "checkAck", "checkRespond", "getMaterial", "resourceMissing", "resourcePut", "resourceGet", "mediaDemand", "mediaRelease", "mediaStatus", "mediaGrantClaim", "mediaGrantRenew", "mediaGrantRetire", "thumbnailUpload"]);

export const defaultLimits = Object.freeze({
  maxRequestIdBytes: 128,
  maxOperationIdBytes: 128,
  maxClassroomIdBytes: 256,
  maxJoinBytes: 8 * 1024,
  maxCommandBytes: 256 * 1024,
  maxHttpBufferSize: 1 * 1024 * 1024,
  pingTimeoutMs: 20_000,
  pingIntervalMs: 25_000,
  ackTimeoutMs: 10_000,
  maxPendingCommands: 64,
  pendingRetentionMs: 30 * 60 * 1000,
  commandWindowMs: 1_000,
  maxCommandsPerWindow: 200,
  maxAdmissionAttemptsPerWindow: 20,
  maxUnauthenticatedConnections: 1_000,
});

function byteLength(value) {
  return Buffer.byteLength(JSON.stringify(value ?? null), "utf8");
}

function isOpaqueId(value, maxBytes) {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value, "utf8") <= maxBytes;
}

class RateWindow {
  constructor(windowMs, max) {
    this.windowMs = windowMs;
    this.max = max;
    this.timestamps = [];
  }
  allow(now = Date.now()) {
    while (this.timestamps.length && now - this.timestamps[0] >= this.windowMs) {
      this.timestamps.shift();
    }
    if (this.timestamps.length >= this.max) return false;
    this.timestamps.push(now);
    return true;
  }
}

function errorEnvelope(requestId, code, message, revision) {
  const envelope = {
    version: TRANSPORT_PROTOCOL_VERSION,
    requestId: requestId || "",
    ok: false,
    error: { code, message },
  };
  if (revision !== undefined) envelope.revision = revision;
  return envelope;
}

function successEnvelope(requestId, result, revision) {
  return {
    version: TRANSPORT_PROTOCOL_VERSION,
    requestId,
    ok: true,
    result,
    revision,
  };
}

function validateJoinEnvelope(payload, limits) {
  if (!payload || payload.version !== TRANSPORT_PROTOCOL_VERSION) return "invalid version";
  if (!isOpaqueId(payload.requestId, limits.maxRequestIdBytes)) return "requestId required and bounded";
  if (!isOpaqueId(payload.operationId, limits.maxOperationIdBytes)) return "operationId required and bounded";
  if (!isOpaqueId(payload.classroomId, limits.maxClassroomIdBytes)) return "classroomId required and bounded";
  for (const field of ["joinCapability", "route"]) {
    const value = payload[field];
    if (value !== undefined && (typeof value !== "string" || Buffer.byteLength(value, "utf8") > 256))
      return `${field} must be a bounded string`;
  }
  return null;
}

function validateCommandEnvelope(payload, limits) {
  if (!payload || payload.version !== TRANSPORT_PROTOCOL_VERSION) return "invalid version";
  if (!isOpaqueId(payload.requestId, limits.maxRequestIdBytes)) return "requestId required and bounded";
  if (!isOpaqueId(payload.operationId, limits.maxOperationIdBytes)) return "operationId required and bounded";
  if (typeof payload.operation !== "string") return "operation required";
  return null;
}

function safeAuthorityError() {
  return errorEnvelope("", ErrorCode.AUTHORITY_ERROR, "authority rejected the operation");
}

function replaceRequestId(outcome, requestId) {
  if (!outcome) return outcome;
  return { ...outcome, requestId };
}

function isLoopbackHost(hostname) {
  return hostname === "127.0.0.1" || hostname === "::1" || hostname === "localhost";
}

export function createClassroomTransportServer({ server, authority, limits = {}, allowLoopbackHttp = false }) {
  if (!server) throw new TypeError("server is required (http.Server or https.Server)");
  if (!authority || typeof authority.admitJoin !== "function" || typeof authority.command !== "function" || typeof authority.syncSession !== "function") {
    throw new TypeError("authority must implement admitJoin(), command() and syncSession()");
  }
  if (!(server instanceof HttpsServer) && !allowLoopbackHttp) {
    throw new TypeError("production operation requires an HTTPS server; loopback HTTP requires allowLoopbackHttp: true");
  }

  const options = { ...defaultLimits, ...limits };
  const io = new SocketIOServer(server, {
    maxHttpBufferSize: options.maxHttpBufferSize,
    pingTimeout: options.pingTimeoutMs,
    pingInterval: options.pingIntervalMs,
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: false,
    },
  });

  const rateWindows = new Map();
  const changeSubscriptions = new Set();
  const removalSubscriptions = new Set();
  const unauthenticated = new Set();

  function isLoopbackAddress(address) {
    const normalized = String(address || "").replace(/^::ffff:/, "");
    return normalized === "127.0.0.1" || normalized === "::1";
  }

  io.use((socket, next) => {
    try {
      const auth = socket.handshake.auth || {};
      if (auth.version !== TRANSPORT_PROTOCOL_VERSION) {
        const error = new Error(ErrorCode.INVALID_VERSION);
        error.data = { code: ErrorCode.INVALID_VERSION };
        return next(error);
      }
      if (!(server instanceof HttpsServer) && !isLoopbackAddress(socket.handshake.address)) {
        const error = new Error(ErrorCode.UNAUTHORIZED);
        error.data = { code: ErrorCode.UNAUTHORIZED };
        return next(error);
      }
      if (unauthenticated.size >= options.maxUnauthenticatedConnections) {
        const error = new Error(ErrorCode.RATE_LIMITED);
        error.data = { code: ErrorCode.RATE_LIMITED };
        return next(error);
      }
      unauthenticated.add(socket.id);
      socket.data.version = auth.version;
      socket.data.resumeCredential = typeof auth.reconnectCredential === "string" ? auth.reconnectCredential : "";
      socket.data.admitted = false;
      socket.data.session = null;
      socket.data.joinPromise = null;
      socket.data.admissionWindow = new RateWindow(options.commandWindowMs, options.maxAdmissionAttemptsPerWindow);
      next();
    } catch {
      next(new Error(ErrorCode.MALFORMED_REQUEST));
    }
  });

  io.on("connection", (socket) => {
    socket.on("classroom:join", (payload, callback) => {
      if (typeof callback !== "function") return;
      const problem = validateJoinEnvelope(payload, options);
      if (problem) return callback(errorEnvelope(payload?.requestId || "", ErrorCode.MALFORMED_REQUEST, problem));
      if (byteLength(payload) > options.maxJoinBytes) {
        return callback(errorEnvelope(payload.requestId, ErrorCode.PAYLOAD_TOO_LARGE, "payload exceeds limit"));
      }
      if (!socket.data.admissionWindow.allow()) {
        return callback(errorEnvelope(payload.requestId, ErrorCode.RATE_LIMITED, "admission attempts exceeded"));
      }
      const requestId = payload.requestId;
      const admissionId = typeof payload.admissionId === "string" ? payload.admissionId : "";
      if (socket.data.admitted && socket.data.session?.classroomId === payload.classroomId) {
        const currentSession = socket.data.session;
        Promise.resolve()
          .then(() => authority.syncSession({ session: currentSession, socketId: socket.id }))
          .then((validated) => {
            if (!socket.connected || !socket.data.admitted) {
              return errorEnvelope(requestId, ErrorCode.SESSION_EXPIRED, "connection closed during admission");
            }
            if (!validated || validated.ok !== true) {
              return errorEnvelope(requestId, validated?.error?.code || ErrorCode.SESSION_REVOKED, validated?.error?.message || "session changed", validated?.revision);
            }
            currentSession.revision = validated.revision;
            const result = {
              sessionId: currentSession.sessionId,
              participantId: currentSession.participantId,
              identityRef: currentSession.identityRef || "",
              generation: currentSession.generation,
              revision: validated.revision,
              idempotent: true,
            };
            if (currentSession.resumeCredential) result.resumeCredential = currentSession.resumeCredential;
            if (currentSession.admissionId) result.admissionId = currentSession.admissionId;
            if (validated.snapshot) result.snapshot = validated.snapshot;
            return successEnvelope(requestId, result, validated.revision);
          })
          .catch(() => safeAuthorityError())
          .then((outcome) => callback(outcome));
        return;
      }
      if (socket.data.joinPromise) {
        const context = socket.data.joinContext;
        if (context && (context.classroomId !== payload.classroomId || context.admissionId !== admissionId)) {
          return callback(errorEnvelope(requestId, ErrorCode.ADMISSION_FAILED, "conflicting concurrent join"));
        }
        return socket.data.joinPromise.then((outcome) => callback(replaceRequestId(outcome, requestId)));
      }
      socket.data.joinContext = { classroomId: payload.classroomId, operationId: payload.operationId, admissionId };
      const run = (async () => {
        try {
          const admitted = await authority.admitJoin({
            classroomId: payload.classroomId,
            admissionId,
            operationId: payload.operationId,
            resumeCredential: typeof payload.resumeCredential === "string" ? payload.resumeCredential : socket.data.resumeCredential,
            studentId: typeof payload.studentId === "string" ? payload.studentId : "",
            name: typeof payload.name === "string" ? payload.name : "",
            socketId: socket.id,
            joinCapability:
              typeof payload.joinCapability === "string" ? payload.joinCapability : "",
            route: typeof payload.route === "string" ? payload.route : "",
            transportMeta: { address: socket.handshake.address },
          });
          if (!socket.connected) {
            if (admitted?.ok === true && admitted.sessionId && authority.releaseSession) {
              try {
                // Ownership-fenced cleanup: a late admission response must not
                // release a seat that a replacement socket already owns.
                authority.releaseSession(
                  admitted.sessionId,
                  "admission-aborted",
                  socket.id,
                );
              } catch {
                // Best-effort slot release on a socket lost during admission.
              }
            }
            return errorEnvelope(requestId, ErrorCode.SESSION_EXPIRED, "connection closed during admission");
          }
          if (!admitted || admitted.ok !== true) {
            const code = admitted?.error?.code || ErrorCode.ADMISSION_FAILED;
            const message = admitted?.error?.message || "admission failed";
            return errorEnvelope(requestId, code, message, admitted?.revision);
          }
          for (const existing of io.sockets.sockets.values()) {
            if (existing.id !== socket.id && existing.data.session?.sessionId === admitted.sessionId) {
              existing.data.session = null;
              existing.data.admitted = false;
              existing.disconnect(true);
            }
          }
          unauthenticated.delete(socket.id);
          socket.data.admitted = true;
          socket.data.session = {
            classroomId: payload.classroomId,
            sessionId: admitted.sessionId,
            participantId: admitted.participantId,
            identityRef: admitted.identityRef || "",
            generation: admitted.generation,
            revision: admitted.revision,
            admissionId: admitted.admissionId || admissionId,
            resumeCredential: admitted.resumeCredential || "",
          };
          const result = {
            sessionId: admitted.sessionId,
            participantId: admitted.participantId,
            identityRef: admitted.identityRef || "",
            generation: admitted.generation,
            revision: admitted.revision,
          };
          if (admitted.resumeCredential) result.resumeCredential = admitted.resumeCredential;
          if (admitted.snapshot) result.snapshot = admitted.snapshot;
          return successEnvelope(requestId, result, admitted.revision);
        } catch {
          return safeAuthorityError();
        }
      })();
      socket.data.joinPromise = run;
      run.finally(() => {
        if (socket.data.joinPromise === run) {
          socket.data.joinPromise = null;
          socket.data.joinContext = null;
        }
      });
      run.then((outcome) => callback(outcome));
    });

    socket.on("classroom:command", (payload, callback) => {
      if (typeof callback !== "function") return;
      const problem = validateCommandEnvelope(payload, options);
      if (problem) return callback(errorEnvelope(payload?.requestId || "", ErrorCode.MALFORMED_REQUEST, problem));
      if (byteLength(payload) > options.maxCommandBytes) {
        return callback(errorEnvelope(payload.requestId, ErrorCode.PAYLOAD_TOO_LARGE, "payload exceeds limit"));
      }
      const session = socket.data.session;
      if (!socket.data.admitted || !session) {
        return callback(errorEnvelope(payload.requestId, ErrorCode.UNAUTHORIZED, "join or resume before command"));
      }
      if (!ALLOWED_STUDENT_OPERATIONS.includes(payload.operation)) {
        return callback(errorEnvelope(payload.requestId, ErrorCode.UNKNOWN_OPERATION, "operation is not permitted"));
      }
      let window = rateWindows.get(session.sessionId);
      if (!window) {
        window = new RateWindow(options.commandWindowMs, options.maxCommandsPerWindow);
        rateWindows.set(session.sessionId, window);
      }
      if (!window.allow()) {
        return callback(errorEnvelope(payload.requestId, ErrorCode.RATE_LIMITED, "command rate exceeded"));
      }
      Promise.resolve()
        .then(() => authority.command({
          session,
          operationId: payload.operationId,
          operation: payload.operation,
          args: payload.args,
          expectedRevision: payload.expectedRevision,
          requestId: payload.requestId,
        }))
        .then((committed) => {
          if (!socket.connected || !socket.data.admitted || socket.data.session?.sessionId !== session.sessionId) {
            return errorEnvelope(payload.requestId, ErrorCode.SESSION_REVOKED, "session changed during operation");
          }
          if (!committed || committed.ok !== true) {
            return errorEnvelope(payload.requestId, committed?.error?.code || ErrorCode.AUTHORITY_ERROR, committed?.error?.message || "command rejected", committed?.revision);
          }
          const isMutation = !["administratorAuthenticate", "administratorView", "state", "getMaterial", "resourceMissing", "resourcePut", "resourceGet", "mediaDemand", "mediaRelease", "mediaStatus", "mediaGrantClaim", "mediaGrantRenew", "mediaGrantRetire"].includes(payload.operation);
          if (isMutation && committed.durableCommit !== true) {
            return errorEnvelope(payload.requestId, ErrorCode.COMMIT_UNCONFIRMED, "mutation commit not confirmed", committed.revision);
          }
          return successEnvelope(payload.requestId, committed.result, committed.revision);
        })
        .then((outcome) => callback(outcome))
        .catch(() => callback(errorEnvelope(payload.requestId, ErrorCode.COMMIT_UNCONFIRMED, "authority outcome unknown")));
    });

    socket.on("classroom:sync-request", (payload, callback) => {
      if (typeof callback !== "function") return;
      if (!payload || payload.version !== TRANSPORT_PROTOCOL_VERSION || !isOpaqueId(payload.sessionId, options.maxOperationIdBytes)) {
        return callback(errorEnvelope("", ErrorCode.MALFORMED_REQUEST, "invalid sync request"));
      }
      const session = socket.data.session;
      if (!socket.data.admitted || !session || session.sessionId !== payload.sessionId) {
        return callback(errorEnvelope("", ErrorCode.UNAUTHORIZED, "join or resume before sync"));
      }
      Promise.resolve()
        .then(() => authority.syncSession({ session, socketId: socket.id }))
        .then((sync) => {
          if (!socket.connected || !socket.data.admitted || socket.data.session?.sessionId !== session.sessionId) {
            return errorEnvelope("", ErrorCode.SESSION_REVOKED, "session changed during sync");
          }
          if (!sync || sync.ok !== true) {
            return errorEnvelope("", sync?.error?.code || ErrorCode.SESSION_EXPIRED, sync?.error?.message || "session expired", sync?.revision);
          }
          socket.data.session.revision = sync.revision;
          return successEnvelope("", { revision: sync.revision, snapshot: sync.snapshot }, sync.revision);
        })
        .then((outcome) => callback(outcome))
        .catch(() => callback(safeAuthorityError()));
    });

    socket.on("disconnect", () => {
      unauthenticated.delete(socket.id);
      const session = socket.data.session;
      if (session) {
        rateWindows.delete(session.sessionId);
        if (authority.onTransportDisconnect) {
          try {
            authority.onTransportDisconnect({ session, socketId: socket.id });
          } catch {
            // Authority notification failure is not transport failure.
          }
        }
      }
      socket.data.session = null;
      socket.data.admitted = false;
    });
  });

  function revokeSession(sessionId, reason = "revoked", revision) {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.session?.sessionId === sessionId) {
        socket.emit("classroom:sync", {
          version: TRANSPORT_PROTOCOL_VERSION,
          state: "revoked",
          reason,
          revision,
        });
        socket.data.admitted = false;
        socket.data.session = null;
        rateWindows.delete(sessionId);
        socket.disconnect(true);
      }
    }
  }

  function notifyChange(classroomId, revision, reason = "change") {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.session?.classroomId === classroomId) {
        socket.emit("classroom:changed", { version: TRANSPORT_PROTOCOL_VERSION, revision, reason });
      }
    }
  }

  if (authority.subscribeChanges) {
    const unsubscribe = authority.subscribeChanges((notification) => {
      notifyChange(notification.classroomId, notification.revision, notification.reason);
    });
    if (typeof unsubscribe === "function") changeSubscriptions.add(unsubscribe);
  }
  if (authority.subscribeRemovals) {
    const unsubscribe = authority.subscribeRemovals((notification) => {
      revokeSession(notification.sessionId, notification.reason, notification.revision);
    });
    if (typeof unsubscribe === "function") removalSubscriptions.add(unsubscribe);
  }

  async function close() {
    for (const unsubscribe of changeSubscriptions) unsubscribe();
    for (const unsubscribe of removalSubscriptions) unsubscribe();
    changeSubscriptions.clear();
    removalSubscriptions.clear();
    rateWindows.clear();
    io.disconnectSockets(true);
    await new Promise((resolve) => io.close(() => resolve()));
  }

  return { io, revokeSession, notifyChange, close };
}

export function createClassroomTransportClient({ endpoint, credentialStore, pendingStore, limits = {}, socketOptions = {}, allowLoopbackHttp = false }) {
  if (!endpoint) throw new TypeError("endpoint is required");
  let parsedEndpoint;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    throw new TypeError("endpoint must be a valid URL");
  }
  if (parsedEndpoint.username || parsedEndpoint.password) {
    throw new TypeError("endpoint must not contain credentials");
  }
  const disablesVerification = (value) =>
    !!value && typeof value === "object" && value.rejectUnauthorized === false;
  if (typeof socketOptions.checkServerIdentity === "function") {
    throw new TypeError("refusing a custom checkServerIdentity");
  }
  if (
    disablesVerification(socketOptions) ||
    disablesVerification(socketOptions.tls) ||
    disablesVerification(socketOptions.transportOptions) ||
    disablesVerification(socketOptions.transportOptions?.tls)
  ) {
    throw new TypeError("refusing to disable TLS certificate verification");
  }
  if (parsedEndpoint.protocol === "https:") {
    if (socketOptions.rejectUnauthorized === false) {
      throw new TypeError("refusing to disable TLS certificate verification");
    }
  } else if (parsedEndpoint.protocol === "http:") {
    if (!allowLoopbackHttp || !isLoopbackHost(parsedEndpoint.hostname)) {
      throw new TypeError("HTTP requires allowLoopbackHttp for a loopback endpoint");
    }
  } else {
    throw new TypeError("endpoint must be http: or https:");
  }
  const options = { ...defaultLimits, ...limits };
  const store = pendingStore || new Map();
  const handlers = new Set();
  let socket = null;
  let connectionGeneration = 0;
  let connectionEpoch = 0;
  let state = { connected: false, ready: false, session: null, snapshot: null, revision: null, identityRef: "", unresolved: { expired: 0, rejected: 0 } };
  const unresolved = { expired: [], rejected: [], quarantined: [] };
  function recordUnresolved(kind, entry, error) {
    const list = unresolved[kind === "quarantined-identity" ? "quarantined" : kind];
    if (!list) return;
    list.push({
      operation: entry?.envelope?.operation || "",
      operationId: entry?.envelope?.operationId || "",
      at: entry?.at || Date.now(),
      error: error?.message || "",
    });
    if (list.length > 32) list.shift();
    state.unresolved = {
      expired: unresolved.expired.length,
      rejected: unresolved.rejected.length,
      quarantined: unresolved.quarantined.length,
    };
  }

  function on(name, handler) {
    handlers.add({ name, handler });
    return () => {
      for (const entry of handlers) if (entry.handler === handler) handlers.delete(entry);
    };
  }

  function emitLocal(name, data) {
    for (const entry of [...handlers]) {
      if (entry.name === name) {
        try {
          entry.handler(data);
        } catch {
          // Application handlers must not tear down the transport.
        }
      }
    }
  }

  function connect() {
    if (socket) socket.close();
    connectionGeneration += 1;
    const generation = connectionGeneration;
    const activeSocket = socketIOClient(endpoint, {
      ...socketOptions,
      auth: { version: TRANSPORT_PROTOCOL_VERSION, reconnectCredential: credentialStore?.getResumeCredential ? credentialStore.getResumeCredential() : "" },
      transports: ["websocket"],
      reconnection: true,
      reconnectionDelayMax: 5_000,
    });
    socket = activeSocket;
    activeSocket.on("connect", () => {
      if (activeSocket !== socket || generation !== connectionGeneration) return;
      // Every physical connection gets a new epoch so a late acknowledgement
      // from an earlier connection can never be accepted as current.
      connectionEpoch += 1;
      state.connected = true;
      state.ready = false;
      emitLocal("connect", {});
    });
    activeSocket.on("disconnect", (reason) => {
      if (activeSocket !== socket) return;
      state.connected = false;
      state.ready = false;
      emitLocal("disconnect", { reason });
    });
    activeSocket.on("connect_error", (error) => {
      if (activeSocket !== socket) return;
      state.connected = false;
      emitLocal("connect_error", { error });
    });
    activeSocket.on("classroom:sync", (sync) => {
      if (activeSocket !== socket || generation !== connectionGeneration) return;
      if (sync?.state === "revoked" || sync?.state === "expired") {
        state.session = null;
        state.ready = false;
        updateRevision(sync.revision);
        emitLocal("sync", sync);
      } else if (sync?.state === "current") {
        state.snapshot = sync.snapshot;
        updateRevision(sync.revision);
        emitLocal("sync", sync);
      }
    });
    activeSocket.on("classroom:changed", (changed) => {
      if (activeSocket !== socket || generation !== connectionGeneration) return;
      updateRevision(changed?.revision);
      emitLocal("changed", changed);
    });
    return this;
  }

  function updateRevision(revision) {
    if (typeof revision === "number" && (state.revision === null || revision >= state.revision)) {
      state.revision = revision;
    }
  }

  function withAck(event, payload, timeoutMs = options.ackTimeoutMs) {
    if (!socket || !state.connected) {
      return Promise.resolve({ ok: false, error: { code: ErrorCode.NOT_CONNECTED, message: "not connected" } });
    }
    const epoch = connectionEpoch;
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "ack timed out" } });
        }
      }, timeoutMs);
      socket.timeout(timeoutMs).emit(event, payload, (error, response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (epoch !== connectionEpoch) {
          resolve({ ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "stale connection generation" } });
          return;
        }
        if (error) {
          resolve({ ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "ack lost" } });
        } else {
          resolve(response || { ok: false, error: { code: ErrorCode.AUTHORITY_ERROR, message: "empty ack" } });
        }
      });
    });
  }

  function sameLogicalPayload(left, right) {
    return left?.operationId === right?.operationId &&
      left?.operation === right?.operation &&
      JSON.stringify(left?.args) === JSON.stringify(right?.args) &&
      (left?.expectedRevision === right?.expectedRevision);
  }

  function isDefiniteRejection(response) {
    return response.ok === false &&
      response.error?.code !== ErrorCode.ACK_TIMEOUT &&
      response.error?.code !== ErrorCode.COMMIT_UNCONFIRMED &&
      response.error?.code !== ErrorCode.NOT_CONNECTED;
  }

  async function join({ classroomId, operationId, studentId, name, requestId, admissionId, allowReady = true, allowSessionChange = false, joinCapability = "", route = "" }) {
    const epoch = connectionEpoch;
    const previousSession = state.session;
    if (previousSession && previousSession.classroomId !== classroomId) {
      state.revision = null;
      state.snapshot = null;
    }
    const resolvedAdmissionId = admissionId || (credentialStore?.getAdmissionId ? credentialStore.getAdmissionId() : "");
    const resumeCredential = credentialStore?.getResumeCredential ? credentialStore.getResumeCredential() : "";
    const envelope = {
      version: TRANSPORT_PROTOCOL_VERSION,
      requestId: requestId || operationId,
      operationId,
      classroomId,
      resumeCredential,
      admissionId: resolvedAdmissionId,
    };
    if (studentId) envelope.studentId = studentId;
    if (name) envelope.name = name;
    if (typeof joinCapability === "string" && joinCapability)
      envelope.joinCapability = joinCapability;
    if (typeof route === "string" && route) envelope.route = route;
    const response = await withAck("classroom:join", envelope);
    if (epoch !== connectionEpoch) {
      return { ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "stale connection generation" } };
    }
    if (response.ok) {
      if (!allowSessionChange && previousSession && previousSession.classroomId === classroomId && previousSession.sessionId !== response.result.sessionId) {
        return { ok: false, error: { code: ErrorCode.SESSION_REVOKED, message: "session changed during admission" } };
      }
      state.session = {
        classroomId,
        sessionId: response.result.sessionId,
        participantId: response.result.participantId,
        identityRef:
          response.result.identityRef || response.result.participantId || "",
        generation: response.result.generation,
      };
      // The authority SHOULD provide a durable identity reference. Fixture
      // authorities that do not are scoped by their participant id instead.
      state.identityRef =
        response.result.identityRef || response.result.participantId || "";
      state.revision = response.revision;
      if (allowReady) state.ready = true;
      if (response.result.resumeCredential && credentialStore?.setResumeCredential) {
        credentialStore.setResumeCredential(response.result.resumeCredential);
      }
      if (response.result.admissionId && credentialStore?.setAdmissionId) {
        credentialStore.setAdmissionId(response.result.admissionId);
      } else if (resolvedAdmissionId && credentialStore?.setAdmissionId) {
        credentialStore.setAdmissionId(resolvedAdmissionId);
      }
      if (response.result.snapshot) state.snapshot = response.result.snapshot;
    }
    return response;
  }

  async function command({ operation, args, operationId, expectedRevision, requestId }) {
    if (!state.session || !state.ready) {
      return { ok: false, error: { code: state.session ? ErrorCode.NOT_READY : ErrorCode.UNAUTHORIZED, message: "authenticated resume required before command" } };
    }
    if (!state.identityRef) {
      return { ok: false, error: { code: ErrorCode.NOT_READY, message: "authoritative identity reference unavailable" } };
    }
    // Ephemeral grants are bound to the current authenticated connection.
    // Persisting them with homework could replay obsolete media operations.
    const direct = ["confirm", "present", "checkAck", "checkRespond", "mediaDemand", "mediaRelease", "mediaStatus", "administratorAuthenticate","administratorView","administratorCorrect","state", "getMaterial", "resourceMissing", "resourcePut", "resourceGet", "mediaGrantClaim", "mediaGrantRenew", "mediaGrantRetire"].includes(operation);
    if (!direct && store.size >= options.maxPendingCommands) {
      return { ok: false, error: { code: ErrorCode.RATE_LIMITED, message: "pending queue full" } };
    }
    if (!direct && store.archiveFull === true) {
      return { ok: false, error: { code: ErrorCode.RATE_LIMITED, message: "unresolved archive full; dismiss archived work first" } };
    }
    const envelope = {
      version: TRANSPORT_PROTOCOL_VERSION,
      requestId: requestId || operationId,
      operationId,
      operation,
      args,
    };
    if (expectedRevision !== undefined) envelope.expectedRevision = expectedRevision;
    // This ACK path still uses the exact session and connection fence.
    if (direct) {
      const fence = { epoch: connectionEpoch, sessionId: state.session.sessionId, identityRef: state.identityRef, socket };
      const response = await withAck("classroom:command", envelope,operation==='mediaGrantRenew'?105000:operation.startsWith('mediaGrant')?65000:options.ackTimeoutMs);
      if (!sameFence(fence))
        return { ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "session or connection changed during command" } };
      if (response.ok) updateRevision(response.revision);
      return response;
    }
    // Pending entries are bound to the teacher-issued stable identity reference
    // plus the unique operation id. A different authenticated identity on the
    // same device can never reconcile (replay) another identity's work.
    const pendingKey = `${state.session.classroomId}:${state.identityRef}:${operationId}`;
    const existing = store.get(pendingKey);
    if (existing) {
      if (!sameLogicalPayload(existing.envelope, envelope)) {
        return { ok: false, error: { code: ErrorCode.OPERATION_CONFLICT, message: "pending operationId reused with different payload" } };
      }
      const fence = { epoch: connectionEpoch, sessionId: state.session.sessionId, identityRef: state.identityRef, socket };
      const response = await withAck("classroom:command", existing.envelope);
      if (!sameFence(fence))
        return { ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "session or connection changed during command" } };
      if (response.ok) {
        updateRevision(response.revision);
        store.delete(pendingKey);
      }
      return response;
    }
    const entry = {
      envelope,
      status: "pending",
      at: Date.now(),
      classroomId: state.session.classroomId,
      identityRef: state.identityRef,
    };
    store.set(pendingKey, entry);
    const fence = { epoch: connectionEpoch, sessionId: state.session.sessionId, identityRef: state.identityRef, socket };
    const response = await withAck("classroom:command", envelope);
    // Same-connection session replacement or a new authenticated identity means
    // this attempt's outcome belongs to a stale scope: leave the entry to the
    // next reconciliation instead of deleting or rewriting it here.
    if (!sameFence(fence))
      return { ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "session or connection changed during command" } };
    if (response.ok) {
      updateRevision(response.revision);
      store.delete(pendingKey);
    } else if (isDefiniteRejection(response)) {
      archiveOrKeep(pendingKey, entry, "rejected", response.error);
    } else {
      store.set(pendingKey, { ...entry, status: "uncertain" });
    }
    return response;
  }

  function sameFence(fence) {
    return (
      fence.epoch === connectionEpoch &&
      socket === fence.socket &&
      state.session?.sessionId === fence.sessionId &&
      state.identityRef === fence.identityRef
    );
  }
  // Archive the full immutable envelope before removing it from the durable
  // pending store. If the bounded archive is full the entry stays pending
  // (uncertain) so no unconfirmed work is ever silently dropped.
  function archiveOrKeep(pendingKey, entry, reason, error) {
    if (typeof store.archive === "function") {
      const archived = store.archive(entry, reason, error);
      if (!archived) {
        store.archiveFull = true;
        store.set(pendingKey, { ...entry, status: "uncertain" });
        return false;
      }
    }
    store.delete(pendingKey);
    recordUnresolved(reason, entry, error);
    return true;
  }

  async function resync() {
    if (!socket || !state.session) {
      return { ok: false, error: { code: ErrorCode.UNAUTHORIZED, message: "no session" } };
    }
    const epoch = connectionEpoch;
    const sessionId = state.session.sessionId;
    const activeSocket = socket;
    return new Promise((resolve) => {
      activeSocket.timeout(options.ackTimeoutMs).emit("classroom:sync-request", {
        version: TRANSPORT_PROTOCOL_VERSION,
        sessionId,
      }, (error, response) => {
        if (epoch !== connectionEpoch || activeSocket !== socket) {
          resolve({ ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "stale connection generation" } });
          return;
        }
        if (error || !response || response.ok !== true) {
          resolve({ ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "sync failed" } });
          return;
        }
        state.snapshot = response.result?.snapshot || null;
        updateRevision(response.revision);
        resolve(response);
      });
    });
  }

  async function resumeAndSync({ classroomId } = {}) {
    if (!socket || !state.connected) return { ok: false, error: { code: ErrorCode.NOT_CONNECTED, message: "not connected" } };
    const resolvedClassroom = classroomId || state.session?.classroomId;
    const credential = credentialStore?.getResumeCredential ? credentialStore.getResumeCredential() : "";
    if (!resolvedClassroom || !credential) return { ok: false, error: { code: ErrorCode.UNAUTHORIZED, message: "no classroom or resume credential" } };
    const epoch = connectionEpoch;
    const joined = await join({ classroomId: resolvedClassroom, operationId: `resume-${Date.now()}`, allowReady: false, allowSessionChange: true });
    if (!joined.ok) return joined;
    const synced = await resync();
    if (synced.ok) {
      await reconcilePending();
      // Reconciliation is asynchronous: the connection may have dropped or
      // been replaced while pending commands were being replayed. Never report
      // ready against a stale connection.
      if (!socket || !state.connected || epoch !== connectionEpoch) {
        state.ready = false;
        return { ok: false, error: { code: ErrorCode.NOT_CONNECTED, message: "connection changed during reconciliation" } };
      }
      state.ready = true;
    }
    return synced;
  }

  async function reconcilePending() {
    if (typeof store.entries !== "function") return;
    const fence = {
      epoch: connectionEpoch,
      sessionId: state.session?.sessionId,
      identityRef: state.identityRef,
      socket,
    };
    const now = Date.now();
    for (const [pendingKey, entry] of store.entries()) {
      if (!entry || !entry.envelope) continue;
      if (entry.classroomId && entry.classroomId !== state.session?.classroomId) continue;
      if (!sameFence(fence)) return;
      // Durable work belongs to the teacher-issued identity that created it.
      // Work for another identity on a shared device is quarantined, never
      // replayed under the current session.
      if (!entry.identityRef || entry.identityRef !== state.identityRef) {
        archiveOrKeep(pendingKey, entry, "quarantined-identity");
        continue;
      }
      if (entry.at && now - entry.at > options.pendingRetentionMs) {
        // Never replay an operation beyond the retry horizon: archive the full
        // immutable envelope for the user instead of silently re-applying it.
        archiveOrKeep(pendingKey, entry, "expired");
        continue;
      }
      const response = await withAck("classroom:command", entry.envelope);
      // Fence after the await on the exact session/identity/connection.
      if (!sameFence(fence)) return;
      if (response.ok) {
        updateRevision(response.revision);
        store.delete(pendingKey);
      } else if (isDefiniteRejection(response)) {
        archiveOrKeep(pendingKey, entry, "rejected", response.error);
      } else {
        store.set(pendingKey, { ...entry, status: "uncertain" });
      }
    }
  }

  function close() {
    handlers.clear();
    if (socket) socket.close();
    socket = null;
    state.connected = false;
    state.ready = false;
  }

  return {
    connect,
    join,
    command,
    resync,
    resumeAndSync,
    on,
    close,
    clearPending: () => store.clear?.(),
    getPending: () => (typeof store.entries === "function" ? Object.fromEntries(store.entries()) : {}),
    getUnresolved: () => ({
      expired: [...unresolved.expired],
      rejected: [...unresolved.rejected],
      quarantined: [...unresolved.quarantined],
      archived: typeof store.listArchive === "function" ? store.listArchive().length : 0,
      archiveFull: store.archiveFull === true,
    }),
    getState: () => ({ ...state, unresolved: { ...state.unresolved } }),
  };
}
