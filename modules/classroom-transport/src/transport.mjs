// UUUCLASS classroom-local transport foundation (C.1).
//
// Socket.IO provides ordered, retried delivery and connection recovery, but it
// is NOT a durable application commit. This module keeps that boundary explicit:
// the injected authority owns admission, session validation and durable
// mutation/commit; the transport only moves versioned envelopes and returns the
// authority's authoritative outcome.

import { Server as SocketIOServer } from "socket.io";
import { io as socketIOClient } from "socket.io-client";
import { createHash } from "node:crypto";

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
  ACK_TIMEOUT: "ACK_TIMEOUT",
  AUTHORITY_ERROR: "AUTHORITY_ERROR",
});

export const defaultLimits = Object.freeze({
  maxJoinBytes: 8 * 1024,
  maxCommandBytes: 256 * 1024,
  maxAckBytes: 256 * 1024,
  handshakeTimeoutMs: 10_000,
  ackTimeoutMs: 10_000,
  maxPendingCommands: 64,
  commandWindowMs: 1_000,
  maxCommandsPerWindow: 200,
  maxCommittedReceipts: 10_000,
  maxHttpBufferSize: 1 * 1024 * 1024,
});

function hashPayload(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function errorEnvelope(requestId, code, message, revision) {
  const envelope = {
    version: TRANSPORT_PROTOCOL_VERSION,
    requestId,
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

class CommittedReceipts {
  constructor(max) {
    this.max = max;
    this.entries = new Map();
  }
  get(operationId) {
    const entry = this.entries.get(operationId);
    if (!entry) return null;
    // Reinsert for a bounded, approximate LRU.
    this.entries.delete(operationId);
    this.entries.set(operationId, entry);
    return entry;
  }
  set(operationId, entry) {
    if (this.entries.size >= this.max && !this.entries.has(operationId)) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
    this.entries.set(operationId, entry);
  }
}

function validateEnvelopeFields(payload) {
  if (!payload || typeof payload !== "object") return false;
  if (payload.version !== TRANSPORT_PROTOCOL_VERSION) return false;
  if (typeof payload.requestId !== "string" || payload.requestId.length === 0) return false;
  if (typeof payload.operationId !== "string" || payload.operationId.length === 0) return false;
  return true;
}

export function createClassroomTransportServer({ server, authority, limits = {} }) {
  if (!server) throw new TypeError("server is required (an http.Server or https.Server)");
  if (!authority || typeof authority.admitJoin !== "function" || typeof authority.command !== "function") {
    throw new TypeError("authority must implement admitJoin() and command()");
  }
  const options = { ...defaultLimits, ...limits };
  const io = new SocketIOServer(server, {
    maxHttpBufferSize: options.maxHttpBufferSize,
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: false,
    },
  });

  const receipts = new CommittedReceipts(options.maxCommittedReceipts);
  const rateWindows = new Map();
  const changeSubscriptions = new Set();
  const removalSubscriptions = new Set();

  io.use((socket, next) => {
    try {
      const auth = socket.handshake.auth || {};
      if (auth.version !== TRANSPORT_PROTOCOL_VERSION) {
        return next(new Error(ErrorCode.INVALID_VERSION));
      }
      socket.data.version = auth.version;
      socket.data.resumeCredential = typeof auth.reconnectCredential === "string" ? auth.reconnectCredential : "";
      socket.data.admitted = false;
      next();
    } catch (error) {
      next(error);
    }
  });

  io.on("connection", (socket) => {
  socket.on("classroom:join", (payload, callback) => {
    reply(socket, payload, options.maxJoinBytes, callback, async (requestId, operationId, data) => {
      const classroomId = data.classroomId;
      const resumeCredential = typeof data.resumeCredential === "string" ? data.resumeCredential : "";
      if (!classroomId || typeof classroomId !== "string") {
        return { error: [ErrorCode.MALFORMED_REQUEST, "classroomId is required"] };
      }
      const result = await authority.admitJoin({
        classroomId,
        resumeCredential,
        socketId: socket.id,
        transportMeta: socket.handshake,
      });
      if (!result || result.ok !== true) {
        const error = result?.error || { code: ErrorCode.ADMISSION_FAILED, message: "admission failed" };
        return { error: [error.code, error.message] };
      }
      // One live socket per authoritative session: a rejoin or duplicate token
      // replaces the previous socket rather than silently doubling authority.
      for (const existing of io.sockets.sockets.values()) {
        if (existing.id !== socket.id && existing.data.session?.sessionId === result.sessionId) {
          existing.data.session = null;
          existing.disconnect(true);
        }
      }
      socket.data.admitted = true;
      socket.data.session = {
        classroomId,
        sessionId: result.sessionId,
        participantId: result.participantId,
        revision: result.revision,
      };
      const response = {
        sessionId: result.sessionId,
        participantId: result.participantId,
        revision: result.revision,
      };
      if (result.resumeCredential) response.resumeCredential = result.resumeCredential;
      if (result.snapshot) response.snapshot = result.snapshot;
      return { result: response, revision: result.revision };
    });
  });

  socket.on("classroom:command", (payload, callback) => {
    reply(socket, payload, options.maxCommandBytes, callback, async (requestId, operationId, data) => {
      const session = socket.data.session;
      if (!socket.data.admitted || !session) {
        return { error: [ErrorCode.UNAUTHORIZED, "join or resume before command"] };
      }
      const now = Date.now();
      const window = rateWindows.get(session.sessionId) || new RateWindow(options.commandWindowMs, options.maxCommandsPerWindow);
      rateWindows.set(session.sessionId, window);
      if (!window.allow(now)) {
        return { error: [ErrorCode.RATE_LIMITED, "command rate exceeded"] };
      }
      const prior = receipts.get(operationId);
      const payloadHash = hashPayload(data);
      if (prior) {
        if (prior.payloadHash !== payloadHash) {
          return { error: [ErrorCode.OPERATION_CONFLICT, "operationId reused with different payload"], revision: prior.revision };
        }
        return { result: prior.result, revision: prior.revision, duplicate: true };
      }
      const committed = await authority.command({
        session,
        operationId,
        operation: data.operation,
        args: data.args,
        expectedRevision: data.expectedRevision,
      });
      if (!committed || committed.ok !== true) {
        const error = committed?.error || { code: ErrorCode.AUTHORITY_ERROR, message: "command rejected" };
        return { error: [error.code, error.message], revision: committed?.revision };
      }
      if (committed.durableCommit) {
        receipts.set(operationId, {
          payloadHash,
          result: committed.result,
          revision: committed.revision,
        });
      }
      return { result: committed.result, revision: committed.revision };
    });
  });

  socket.on("classroom:sync-request", (payload, callback) => {
    if (typeof callback !== "function") return;
    const session = socket.data.session;
    if (!socket.data.admitted || !session) {
      return callback(errorEnvelope("", ErrorCode.UNAUTHORIZED, "join or resume before sync"));
    }
    if (typeof authority.syncSession !== "function") {
      return callback(successEnvelope("", { revision: session.revision }, session.revision));
    }
    Promise.resolve()
      .then(() => authority.syncSession({ session }))
      .then((sync) => {
        if (!sync || sync.ok !== true) {
          callback(errorEnvelope("", sync?.error?.code || ErrorCode.SESSION_EXPIRED, sync?.error?.message || "session expired", sync?.revision));
        } else {
          socket.data.session.revision = sync.revision;
          callback(successEnvelope("", { revision: sync.revision, snapshot: sync.snapshot }, sync.revision));
        }
      })
      .catch((error) => callback(errorEnvelope("", ErrorCode.AUTHORITY_ERROR, error.message)));
  });

  socket.on("disconnect", () => {
    // Transport disconnect is not authority eviction. The authority decides
    // session lifecycle; the transport only drops the live socket binding.
    if (socket.data.session) {
      socket.data.session = null;
    }
  });
  });

  function reply(socket, payload, maxBytes, callback, handler) {
    if (typeof callback !== "function") return;
    let parsed = payload;
    let bytes = 0;
    try {
      const serialized = JSON.stringify(parsed ?? null);
      bytes = Buffer.byteLength(serialized, "utf8");
    } catch {
      return callback(errorEnvelope("", ErrorCode.MALFORMED_REQUEST, "invalid payload"));
    }
    if (bytes > maxBytes) {
      return callback(errorEnvelope(parsed?.requestId || "", ErrorCode.PAYLOAD_TOO_LARGE, "payload exceeds limit"));
    }
    if (!validateEnvelopeFields(parsed)) {
      return callback(errorEnvelope(parsed?.requestId || "", ErrorCode.MALFORMED_REQUEST, "invalid envelope"));
    }
    const requestId = parsed.requestId;
    const operationId = parsed.operationId;
    Promise.resolve()
      .then(() => handler(requestId, operationId, parsed))
      .then((outcome) => {
        if (outcome.error) {
          const [code, message] = outcome.error;
          callback(errorEnvelope(requestId, code, message, outcome.revision));
        } else {
          callback(successEnvelope(requestId, outcome.result, outcome.revision));
        }
      })
      .catch((error) => {
        callback(errorEnvelope(requestId, ErrorCode.AUTHORITY_ERROR, error.message));
      });
  }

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

  return {
    io,
    revokeSession,
    notifyChange,
    close,
  };
}

export function createClassroomTransportClient({ endpoint, credentialStore, limits = {}, socketOptions = {} }) {
  if (!endpoint) throw new TypeError("endpoint is required");
  const options = { ...defaultLimits, ...limits };
  const pending = new Map();
  const handlers = new Set();
  let socket = null;
  let state = { connected: false, session: null, snapshot: null, revision: null };

  function on(name, handler) {
    handlers.add({ name, handler });
    return () => {
      for (const entry of handlers) {
        if (entry.handler === handler) handlers.delete(entry);
      }
    };
  }

  function emitLocal(name, data) {
    for (const entry of handlers) {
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
    const resumeCredential = credentialStore?.getResumeCredential ? credentialStore.getResumeCredential() : "";
    socket = socketIOClient(endpoint, {
      ...socketOptions,
      auth: { version: TRANSPORT_PROTOCOL_VERSION, reconnectCredential: resumeCredential },
      transports: ["websocket"],
      reconnection: true,
      reconnectionDelayMax: 5_000,
    });
    socket.on("connect", () => {
      state.connected = true;
      emitLocal("connect", {});
    });
    socket.on("disconnect", (reason) => {
      state.connected = false;
      emitLocal("disconnect", { reason });
    });
    socket.on("connect_error", (error) => {
      state.connected = false;
      emitLocal("connect_error", { error });
    });
    socket.on("classroom:sync", (sync) => {
      if (sync?.state === "revoked" || sync?.state === "expired") {
        state.session = null;
        state.revision = sync.revision;
        emitLocal("sync", sync);
      } else if (sync?.state === "current") {
        state.snapshot = sync.snapshot;
        state.revision = sync.revision;
        emitLocal("sync", sync);
      }
    });
    socket.on("classroom:changed", (changed) => {
      if (typeof changed?.revision === "number") state.revision = changed.revision;
      emitLocal("changed", changed);
    });
    return this;
  }

  function withAck(event, payload, timeoutMs = options.ackTimeoutMs) {
    if (!socket || !state.connected) {
      return Promise.resolve({ ok: false, error: { code: ErrorCode.NOT_CONNECTED, message: "not connected" } });
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve({ ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: "ack timed out" } });
      }, timeoutMs);
      socket.timeout(timeoutMs).emit(event, payload, (error, response) => {
        clearTimeout(timer);
        if (error) {
          resolve({ ok: false, error: { code: ErrorCode.ACK_TIMEOUT, message: String(error) } });
          return;
        }
        resolve(response || { ok: false, error: { code: ErrorCode.AUTHORITY_ERROR, message: "empty ack" } });
      });
    });
  }

  async function join({ classroomId, operationId, resumeCredential, requestId }) {
    const envelope = {
      version: TRANSPORT_PROTOCOL_VERSION,
      requestId: requestId || operationId,
      operationId,
      classroomId,
    };
    if (resumeCredential) envelope.resumeCredential = resumeCredential;
    const response = await withAck("classroom:join", envelope);
    if (response.ok) {
      state.session = {
        sessionId: response.result.sessionId,
        participantId: response.result.participantId,
      };
      state.revision = response.revision;
      if (response.result.resumeCredential && credentialStore?.setResumeCredential) {
        credentialStore.setResumeCredential(response.result.resumeCredential);
      }
    }
    return response;
  }

  async function command({ operation, args, operationId, expectedRevision, requestId }) {
    if (!state.session) {
      return { ok: false, error: { code: ErrorCode.UNAUTHORIZED, message: "join before command" } };
    }
    const envelope = {
      version: TRANSPORT_PROTOCOL_VERSION,
      requestId: requestId || operationId,
      operationId,
      operation,
      args,
    };
    if (expectedRevision !== undefined) envelope.expectedRevision = expectedRevision;
    if (pending.size >= options.maxPendingCommands) {
      return { ok: false, error: { code: ErrorCode.RATE_LIMITED, message: "pending queue full" } };
    }
    pending.set(operationId, envelope);
    try {
      const response = await withAck("classroom:command", envelope);
      if (response.ok) state.revision = response.revision;
      return response;
    } finally {
      pending.delete(operationId);
    }
  }

  function resync() {
    if (!socket || !state.session) return Promise.resolve(null);
    return new Promise((resolve) => {
      socket.timeout(options.ackTimeoutMs).emit("classroom:sync-request", {
        version: TRANSPORT_PROTOCOL_VERSION,
        sessionId: state.session.sessionId,
      }, (error, sync) => {
        if (!error && sync) {
          state.snapshot = sync.snapshot;
          state.revision = sync.revision;
        }
        resolve(sync || null);
      });
    });
  }

  function close() {
    pending.clear();
    handlers.clear();
    if (socket) socket.close();
    socket = null;
    state.connected = false;
  }

  return { connect, join, command, resync, on, close, getState: () => ({ ...state }) };
}
