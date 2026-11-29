// Student-process transport proxy. It exposes the same classroom IPC surface
// the local A renderer already uses, but every classroom operation is sent to
// the teacher-owned authority over the C.1 transport. There is no local
// Classroom, roster or persistence in this process.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClassroomTransportClient } from "../modules/classroom-transport/src/transport.mjs";

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function writeJson(file, value) {
  const temporary = file + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value));
  fs.renameSync(temporary, file);
}

export class FileCredentialStore {
  constructor(file) {
    this.file = file;
    const data = readJson(file, {});
    this.resumeCredential =
      typeof data.resumeCredential === "string" ? data.resumeCredential : "";
    this.admissionId = typeof data.admissionId === "string" ? data.admissionId : "";
    this.suppressResume = false;
  }
  persist() {
    writeJson(this.file, {
      resumeCredential: this.resumeCredential,
      admissionId: this.admissionId,
    });
  }
  getResumeCredential() {
    return this.suppressResume ? "" : this.resumeCredential;
  }
  setResumeCredential(value) {
    this.resumeCredential = typeof value === "string" ? value : "";
    this.persist();
  }
  getAdmissionId() {
    return this.admissionId;
  }
  setAdmissionId(value) {
    this.admissionId = typeof value === "string" ? value : "";
    this.persist();
  }
  clear() {
    this.resumeCredential = "";
    this.persist();
  }
}

export class FilePendingStore {
  constructor(file, max = 64) {
    this.file = file;
    this.max = max;
    const stored = readJson(file, []);
    this.entriesMap = new Map(Array.isArray(stored) ? stored : []);
  }
  persist() {
    writeJson(this.file, [...this.entriesMap.entries()].slice(-this.max));
  }
  get size() {
    return this.entriesMap.size;
  }
  get(key) {
    return this.entriesMap.get(key);
  }
  set(key, value) {
    this.entriesMap.set(key, value);
    if (this.entriesMap.size > this.max) {
      const oldest = this.entriesMap.keys().next().value;
      this.entriesMap.delete(oldest);
    }
    this.persist();
    return this;
  }
  delete(key) {
    const deleted = this.entriesMap.delete(key);
    if (deleted) this.persist();
    return deleted;
  }
  entries() {
    return this.entriesMap.entries();
  }
  clear() {
    this.entriesMap.clear();
    this.persist();
  }
}

const REVOKED_NOTICE =
  "会话已释放或课堂已结束；原有记录仍保留，请重新加入。";

export function createStudentTransportProxy({
  endpoint,
  classroomId,
  dataDir,
  limits = {},
  connectTimeoutMs = 8000,
}) {
  if (!endpoint) throw new TypeError("endpoint is required");
  if (!classroomId) throw new TypeError("classroomId is required");
  fs.mkdirSync(dataDir, { recursive: true });
  const credentials = new FileCredentialStore(
    path.join(dataDir, "transport-credentials.json"),
  );
  const pending = new FilePendingStore(
    path.join(dataDir, "transport-pending.json"),
    limits.maxPendingCommands ?? 64,
  );
  const client = createClassroomTransportClient({
    endpoint,
    credentialStore: credentials,
    pendingStore: pending,
    limits,
    allowLoopbackHttp: true,
  });
  let admissionId = randomUUID();
  let lastView = null;
  let notice = "";
  let recovery = null;
  let revoked = false;
  let closed = false;

  client.connect();
  client.on("disconnect", () => {
    notice = "与教师端的连接已断开，正在重连…";
  });
  client.on("sync", (event) => {
    // A revocation is terminal for this session: never silently re-admit it.
    if (event?.state === "revoked" || event?.state === "expired") {
      revoked = true;
      lastView = null;
      notice = REVOKED_NOTICE;
    }
  });

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function waitConnected() {
    const deadline = Date.now() + connectTimeoutMs;
    while (Date.now() < deadline) {
      if (client.getState().connected) return true;
      await sleep(50);
    }
    return false;
  }
  function revokedView(message = REVOKED_NOTICE) {
    return {
      notice: message,
      challenge: null,
      identity: null,
      classes: lastView?.classes || [],
      library: [],
    };
  }
  async function recover() {
    if (recovery) return recovery;
    recovery = (async () => {
      if (!(await waitConnected())) return false;
      if (!lastView) return false;
      try {
        if (credentials.getResumeCredential()) {
          const resumed = await client.resumeAndSync({ classroomId });
          if (resumed.ok && resumed.result?.snapshot) {
            lastView = resumed.result.snapshot;
            notice = "";
            return true;
          }
        }
        const rejoined = await client.join({
          classroomId,
          operationId: randomUUID(),
          admissionId,
        });
        if (rejoined.ok) {
          lastView = rejoined.result.snapshot || lastView;
          await client.resync();
          notice = "";
          return true;
        }
      } catch {
        // Keep the existing view; the next poll retries recovery.
      }
      return false;
    })().finally(() => {
      recovery = null;
    });
    return recovery;
  }
  async function ensureReady() {
    if (revoked) return false;
    if (client.getState().ready) return true;
    return recover();
  }
  async function admittedJoin({ id, name, resume, credential, token }) {
    if (!(await waitConnected()))
      throw Error("无法连接教师端，请检查课堂地址与网络");
    revoked = false;
    if (resume) {
      if (typeof credential !== "string" || !/^[a-f0-9]{64}$/.test(credential))
        throw Error("Invalid resume credential");
      credentials.setResumeCredential(credential);
    } else {
      credentials.suppressResume = true;
    }
    try {
      const response = await client.join({
        classroomId,
        operationId: randomUUID(),
        admissionId,
        studentId: typeof id === "string" ? id : "",
        name: typeof name === "string" ? name : "",
      });
      if (!response.ok) throw Error(response.error?.message || "加入课堂失败");
      if (response.result.resumeCredential)
        credentials.setResumeCredential(response.result.resumeCredential);
      lastView = response.result.snapshot || lastView;
      notice = "";
      return { ...(lastView || {}), resumeCredential: response.result.resumeCredential };
    } finally {
      credentials.suppressResume = false;
    }
  }
  async function send(operation, args) {
    if (!lastView) throw Error("Invalid session");
    if (!(await ensureReady())) throw Error("与教师端的连接已断开，正在重连…");
    const response = await client.command({
      operation,
      args: args && typeof args === "object" ? args : {},
      operationId: randomUUID(),
    });
    if (!response.ok) {
      const message = response.error?.message || "操作失败";
      if (/^Invalid session|^Session mismatch/.test(message)) {
        lastView = null;
        notice = REVOKED_NOTICE;
      }
      throw Error(message);
    }
    if (response.result) lastView = response.result;
    return lastView;
  }

  return {
    get admissionId() {
      return admissionId;
    },
    async command(role, clientKey, op, args = {}) {
      if (role !== "student") throw Error("Teacher only");
      if (closed) throw Error("传输已关闭");
      if (op === "join")
        return admittedJoin({
          id: args.id,
          name: args.name,
          resume: false,
          token: args.token,
        });
      if (op === "resume")
        return admittedJoin({
          id: args.id,
          name: args.name,
          resume: true,
          credential: args.credential,
          token: args.token,
        });
      if (op === "state") {
        if (!lastView)
          return revoked
            ? revokedView()
            : { notice: "", challenge: null, identity: null, classes: [], library: [] };
        if (!(await ensureReady())) {
          return { ...(lastView || revokedView()), notice };
        }
        try {
          return await send("state", {});
        } catch (error) {
          return { ...(lastView || revokedView()), notice: error.message };
        }
      }
      // Ephemeral activity hints stay local: they are not durable teaching
      // state and must never block or delay a save.
      if (op === "activity" || op === "heartbeat") return { ok: true };
      return send(op, args);
    },
    info() {
      return { enabled: true, endpoint, classroomId };
    },
    getView() {
      return lastView;
    },
    close() {
      closed = true;
      client.close();
    },
  };
}
