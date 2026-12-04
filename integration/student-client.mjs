// Student-process transport proxy. The renderer keeps the same classroom IPC
// surface, but every classroom operation goes to the teacher-owned authority
// through the C.1 transport, which may be reached through a relay. There is no
// local Classroom, roster or persistence in this process.
//
// Join information is an out-of-band teacher certificate bundle: the declared
// SHA-256 fingerprint is validated at import and the certificate is pinned as
// the only trusted CA for the connection. No trust-on-first-use.
import fs from "node:fs";
import path from "node:path";
import {
  createHash,
  randomBytes,
  randomUUID,
  X509Certificate,
} from "node:crypto";
import { createClassroomTransportClient } from "../modules/classroom-transport/src/transport.mjs";
import { parseJoinBundle } from "./join-bundle.mjs";

const REVOKED_NOTICE =
  "会话已释放或课堂已结束；原有记录仍保留，请重新加入。";
const DISCONNECTED_NOTICE = "与教师端的连接已断开，正在重连…";
const UNCONFIGURED_NOTICE = "请先导入教师提供的课堂加入信息";

function readJson(file) {
  if (!fs.existsSync(file)) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch {
    const preserved = `${file}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(file, preserved);
    } catch {}
    return { ok: false, preserved };
  }
}
function writeJson(file, value) {
  const temporary = file + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value));
  fs.renameSync(temporary, file);
}
function scopeFor(bundle) {
  // Scoped by teacher identity + classroom, not by the route endpoint: a
  // teacher-initiated route refresh (new relay port) must preserve the
  // student's credential and unconfirmed work.
  return createHash("sha256")
    .update(
      JSON.stringify({
        fingerprint: bundle.fingerprintSha256,
        classroom: bundle.classroomId,
      }),
    )
    .digest("hex")
    .slice(0, 20);
}
export function pendingScopeKey(bundle) {
  return scopeFor(parseJoinBundle(bundle));
}
export function filterOwnedArchive(items, { classroomId, identityRef } = {}) {
  // Ordinary student UI may only see and dismiss work belonging to the current
  // authenticated identity in the current classroom. Unbound or other-identity
  // entries stay on disk untouched and are never exposed here.
  if (!Array.isArray(items) || !identityRef) return [];
  return items.filter(
    (item) =>
      item?.entry?.identityRef === identityRef &&
      item?.entry?.classroomId === classroomId,
  );
}

export class ScopedCredentialStore {
  constructor(file) {
    this.file = file;
    this.corruptFile = "";
    const loaded = readJson(file);
    if (!loaded.ok) this.corruptFile = loaded.preserved;
    const value = loaded.value || {};
    this.resumeCredential =
      typeof value.resumeCredential === "string" ? value.resumeCredential : "";
    this.admissionId =
      typeof value.admissionId === "string" ? value.admissionId : "";
    this.claimDigest =
      typeof value.claimDigest === "string" ? value.claimDigest : "";
    this.suppressResume = false;
  }
  persist() {
    writeJson(this.file, {
      resumeCredential: this.resumeCredential,
      admissionId: this.admissionId,
      claimDigest: this.claimDigest,
    });
  }
  ensureAdmissionId(claimDigest = "") {
    if (
      !/^[A-Za-z0-9_-]{32,128}$/.test(this.admissionId) ||
      (claimDigest && this.claimDigest !== claimDigest)
    ) {
      this.admissionId = randomBytes(32).toString("base64url");
      this.claimDigest = claimDigest;
      this.persist();
    }
    return this.admissionId;
  }
  rotateAdmissionId() {
    this.admissionId = randomBytes(32).toString("base64url");
    this.claimDigest = "";
    this.persist();
    return this.admissionId;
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

export class ScopedPendingStore {
  constructor(file, max = 16, maxArchive = 50) {
    this.file = file;
    this.max = max;
    this.maxArchive = maxArchive;
    this.corruptFile = "";
    this.archiveCorruptFile = "";
    this.archiveFull = false;
    const loaded = readJson(file);
    if (!loaded.ok) this.corruptFile = loaded.preserved;
    const stored = Array.isArray(loaded.value) ? loaded.value : [];
    this.entriesMap = new Map(stored.slice(-this.max));
    if (stored.length > this.max)
      // Never drop unresolved work silently: keep the surplus in a side file.
      try {
        writeJson(`${file}.overflow-${Date.now()}`, stored);
      } catch {}
    this.archiveFile = `${file}.archive.json`;
    const archived = readJson(this.archiveFile);
    if (!archived.ok) this.archiveCorruptFile = archived.preserved;
    this.archiveEntries = Array.isArray(archived.value)
      ? archived.value.slice(-this.maxArchive)
      : [];
  }
  persist() {
    writeJson(this.file, [...this.entriesMap.entries()]);
  }
  persistArchive() {
    writeJson(this.archiveFile, this.archiveEntries);
  }
  get size() {
    return this.entriesMap.size;
  }
  get(key) {
    return this.entriesMap.get(key);
  }
  set(key, value) {
    if (!this.entriesMap.has(key) && this.entriesMap.size >= this.max)
      throw Error("待确认操作已满，请恢复网络后再试，未确认内容不会被丢弃");
    this.entriesMap.set(key, value);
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
  // Durable archive of unconfirmed/expired/rejected/quarantined work. It keeps
  // the full immutable envelope; when full, the transport keeps the entry
  // pending and stops accepting new pending work instead of deleting history.
  archive(entry, reason, error) {
    if (this.archiveEntries.length >= this.maxArchive) return false;
    this.archiveEntries.push({
      id: randomUUID(),
      reason: typeof reason === "string" ? reason : "unconfirmed",
      at: Date.now(),
      error: error?.message || "",
      entry: entry && typeof entry === "object" ? entry : null,
    });
    this.persistArchive();
    return true;
  }
  listArchive() {
    return this.archiveEntries.map((item) => ({ ...item }));
  }
  dismiss(id) {
    const before = this.archiveEntries.length;
    this.archiveEntries = this.archiveEntries.filter((item) => item.id !== id);
    if (this.archiveEntries.length === before) return false;
    this.persistArchive();
    if (this.archiveEntries.length < this.maxArchive) this.archiveFull = false;
    return true;
  }
}

export function createStudentTransportProxy({
  dataDir,
  appVersion = "",
  limits = {},
  connectTimeoutMs = 8000,
}) {
  fs.mkdirSync(dataDir, { recursive: true });
  let bundle = null;
  let client = null;
  let credentials = null;
  let pending = null;
  let lastView = null;
  let retiredClasses = [];
  let authorityEpoch = 0;
  let lastAuthorityContact = 0;
  let notice = "";
  let recovery = null;
  let revoked = false;
  let closed = false;
  let lastError = "";
  let activityHint = { pendingSave: false, submitting: false };
  let corruptFiles = [];
  let lastClaims = { id: "", name: "" };

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function waitConnected() {
    const deadline = Date.now() + connectTimeoutMs;
    while (Date.now() < deadline) {
      if (client?.getState().connected) return true;
      await sleep(50);
    }
    return false;
  }
  function retireView(message=REVOKED_NOTICE){
    if(lastView?.classes)retiredClasses=structuredClone(lastView.classes).map(c=>({...c,ended:true}));
    authorityEpoch++;revoked=true;lastView=null;notice=message;
  }
  function revokedView(message = notice || REVOKED_NOTICE) {
    return {
      notice: message,
      challenge: null,
      identity: null,
      classes: retiredClasses.length ? retiredClasses : lastView?.classes || [],
      authorityRevoked:true,
      windowPolicy:{active:false,onTop:false,mode:"follow"},
      media:{state:"stopped",mustStop:true,assignment:null,reason:"teacher-authority-expired"},
      library: [],
    };
  }
  function configure(value) {
    const parsed = parseJoinBundle(value);
    if (client) client.close();
    const scope = scopeFor(parsed);
    credentials = new ScopedCredentialStore(
      path.join(dataDir, `transport-credentials-${scope}.json`),
    );
    pending = new ScopedPendingStore(
      path.join(dataDir, `transport-pending-${scope}.json`),
      Math.min(limits.maxPendingCommands ?? 16, 16),
    );
    corruptFiles = [
      credentials.corruptFile,
      pending.corruptFile,
      pending.archiveCorruptFile,
    ].filter(Boolean);
    credentials.ensureAdmissionId();
    bundle = parsed;
    authorityEpoch++;retiredClasses=[];
    lastView = null;
    notice = "";
    revoked = false;
    lastError = "";
    activityHint = { pendingSave: false, submitting: false };
    client = createClassroomTransportClient({
      endpoint: parsed.endpoint,
      credentialStore: credentials,
      pendingStore: pending,
      limits,
      allowLoopbackHttp: false,
      socketOptions: { ca: [parsed.certificatePem] },
    });
    client.on("disconnect", () => {
      // A revoked session is often disconnected by the authority immediately
      // after its sync event. Preserve the authoritative revoked notice instead
      // of presenting it as a transient network reconnect.
      notice = revoked ? REVOKED_NOTICE : DISCONNECTED_NOTICE;
    });
    client.on("connect_error", (event) => {
      lastError = String(event?.error?.message || event?.error || "连接失败");
    });
    client.on("sync", (event) => {
      if (event?.state === "revoked" || event?.state === "expired") {
        retireView();
      }
    });
    client.connect();
    return status();
  }
  async function recover() {
    if (recovery || !client || revoked) return recovery || false;
    // Capture the exact proxy scope: a re-configure while recovery is in flight
    // must never let the old recovery overwrite the new scope's view.
    const scopeClient = client,
      scopeBundle = bundle,scopeEpoch=authorityEpoch;
    const inScope = () => client === scopeClient && bundle === scopeBundle && authorityEpoch===scopeEpoch && !revoked;
    recovery = (async () => {
      if (!(await waitConnected())) return false;
      if (!inScope() || !lastView) return false;
      try {
        if (credentials.getResumeCredential()) {
          // A resume establishes a new logical admission for the same unknown
          // identity; the credential, not the admission retry secret, proves it.
          credentials.rotateAdmissionId();
          const resumed = await scopeClient.resumeAndSync({
            classroomId: scopeBundle.classroomId,
          });
          if (!inScope()) return false;
          if (resumed.ok && resumed.result?.snapshot) {
            lastView = resumed.result.snapshot; lastAuthorityContact=performance.now();
            notice = "";
            return true;
          }
        }
        const rejoined = await scopeClient.join({
          classroomId: scopeBundle.classroomId,
          operationId: randomUUID(),
          admissionId: credentials.getAdmissionId(),
          studentId: lastClaims.id,
          name: lastClaims.name,
          joinCapability: scopeBundle.joinCapability || "",
          route: scopeBundle.route || "",
          allowSessionChange: true,
        });
        if (!inScope()) return false;
        if (rejoined.ok) {
          lastView = rejoined.result.snapshot || lastView; lastAuthorityContact=performance.now();
          await scopeClient.resync();
          if (!inScope()) return false;
          notice = "";
          return true;
        }
      } catch {}
      return false;
    })().finally(() => {
      recovery = null;
    });
    return recovery;
  }
  async function ensureReady() {
    if (revoked) return false;
    if (client?.getState().ready) return true;
    return recover();
  }
  function requireConfigured() {
    if (!bundle || !client) throw Error(UNCONFIGURED_NOTICE);
  }
  async function admittedJoin({ id, name, resume, credential }) {
    requireConfigured();
    if (!(await waitConnected()))
      throw Error(
        lastError
          ? "无法连接教师端：" + lastError
          : "无法连接教师端，请检查课堂加入信息与网络",
      );
    revoked = false;
    if (resume) {
      if (typeof credential !== "string" || !/^[a-f0-9]{64}$/.test(credential))
        throw Error("Invalid resume credential");
      credentials.setResumeCredential(credential);
      credentials.rotateAdmissionId();
      // The authenticated resume path reconciles durable pending operations
      // before reporting a usable session.
      const resumed = await client.resumeAndSync({
        classroomId: bundle.classroomId,
      });
      if (!resumed.ok) throw Error(resumed.error?.message || "恢复失败");
      lastView = resumed.result?.snapshot || lastView; lastAuthorityContact=performance.now();
      lastClaims = {
        id: typeof id === "string" ? id : "",
        name: typeof name === "string" ? name : "",
      };
      notice = "";
      return { ...(lastView || {}), resumeCredential: credential };
    }
    credentials.suppressResume = true;
    // A fresh join is a new logical admission; never reuse a stale retry
    // secret from a different identity.
    credentials.ensureAdmissionId(
      createHash("sha256")
        .update(
          JSON.stringify({
            classroom: bundle.classroomId,
            id: typeof id === "string" ? id : "",
            name: typeof name === "string" ? name.trim() : "",
          }),
        )
        .digest("hex"),
    );
    try {
      const scopeBundle = bundle;
      const response = await client.join({
        classroomId: scopeBundle.classroomId,
        operationId: randomUUID(),
        admissionId: credentials.getAdmissionId(),
        studentId: typeof id === "string" ? id : "",
        name: typeof name === "string" ? name : "",
        joinCapability: scopeBundle.joinCapability || "",
        route: scopeBundle.route || "",
      });
      if (bundle !== scopeBundle)
        throw Error("课堂加入信息已切换，本次加入结果已忽略");
      if (!response.ok) throw Error(response.error?.message || "加入课堂失败");
      if (response.result.resumeCredential)
        credentials.setResumeCredential(response.result.resumeCredential);
      lastView = response.result.snapshot || lastView; lastAuthorityContact=performance.now();
      lastClaims = {
        id: typeof id === "string" ? id : "",
        name: typeof name === "string" ? name : "",
      };
      notice = "";
      return {
        ...(lastView || {}),
        resumeCredential: response.result.resumeCredential,
      };
    } finally {
      credentials.suppressResume = false;
    }
  }
  async function send(operation, args) {
    requireConfigured();
    if (!lastView) throw Error("Invalid session");
    // Capture the proxy scope before any await; a re-configure must not let an
    // old command result land in the new scope's view.
    const scopeClient = client,
      scopeBundle = bundle,scopeEpoch=authorityEpoch;
    const inScope = () => client === scopeClient && bundle === scopeBundle && authorityEpoch===scopeEpoch && !revoked;
    if (!(await ensureReady()))
      throw Error(lastError ? "连接中断：" + lastError : DISCONNECTED_NOTICE);
    if (!inScope()) throw Error("课堂加入信息已切换，本次操作已取消");
    // One operation id per logical user intent. A retry of the same intent
    // reuses the envelope persisted in the pending store; a distinct intent
    // always gets a distinct id, even with identical payload.
    const logical = structuredClone(args && typeof args === "object" ? args : {});
    const response = await scopeClient.command({
      operation,
      args: logical,
      operationId: randomUUID(),
    });
    if (!inScope()) throw Error("课堂加入信息已切换，本次操作结果不确定");
    if (!response.ok) {
      const message = response.error?.message || "操作失败";
      if (/^Invalid session|^Session mismatch|another connection/.test(message)) {
        retireView();
      }
      throw Error(message);
    }
    // Material bytes are a scoped retrieval result, not a replacement for the
    // classroom view. Return the full response so the caller can persist bytes.
    if (["getMaterial","resourceMissing","resourcePut","resourceGet"].includes(operation)) return response;
    if(response.ok)lastAuthorityContact=performance.now();
    if (response.result) lastView = response.result;
    return lastView;
  }
  const grantOperations=new Map(),administratorOperations=new Map();
  async function grantCommand(operation, args) {
    requireConfigured();
    if (!(await ensureReady())) throw Error(lastError ? "连接中断：" + lastError : DISCONNECTED_NOTICE);
    const scopeClient = client, scopeBundle = bundle, scopeEpoch = authorityEpoch;
    const inScope = () => client === scopeClient && bundle === scopeBundle && authorityEpoch === scopeEpoch && !revoked;
    if (!inScope()) throw Error("课堂加入信息已切换，本次媒体操作已取消");
    const key=JSON.stringify([scopeEpoch,scopeClient.getState()?.session?.sessionId,operation,args]);
    const operations=operation.startsWith('administrator')?administratorOperations:grantOperations;
    if(operations.size>=128&&!operations.has(key))operations.delete(operations.keys().next().value);
    const operationId=operations.get(key)||randomUUID();operations.set(key,operationId);
    const response = await scopeClient.command({
      operation,
      args: args && typeof args === "object" ? structuredClone(args) : {},
      operationId,
    });
    if (!inScope()) throw Error("课堂加入信息已切换，本次媒体操作结果不确定");
    if(operation.startsWith('administrator') && (response.ok || !['ACK_TIMEOUT','COMMIT_UNCONFIRMED','NOT_CONNECTED','NOT_READY'].includes(response.error?.code)))operations.delete(key);
    if (!response.ok) throw Error(response.error?.message || "媒体凭据操作失败");
    lastAuthorityContact = performance.now();
    return response.result || {};
  }
  function status() {
    const state = client?.getState();
    let phase = "unconfigured",
      message = UNCONFIGURED_NOTICE;
    if (bundle) {
      if (state?.ready) {
        phase = "ready";
        message = "已连接教师端（加入信息须来自教师本人可信渠道）";
      } else if (state?.connected) {
        phase = "connecting";
        message = "已连接，正在同步课堂状态";
      } else if (revoked) {
        phase = "revoked";
        message = REVOKED_NOTICE;
      } else if (lastError) {
        phase = /certificate|CERT|self-signed|altnames/i.test(lastError)
          ? "identity-mismatch"
          : "error";
        message =
          phase === "identity-mismatch"
            ? "教师证书校验失败，已拒绝连接"
            : "连接失败：" + lastError;
      } else {
        phase = "disconnected";
        message = DISCONNECTED_NOTICE;
      }
      if (corruptFiles.length)
        message += "（上一窗口未确认记录已保存为 " + corruptFiles.join("、") + "）";
      const expired = state?.unresolved?.expired || 0,
        rejected = state?.unresolved?.rejected || 0,
        quarantined = state?.unresolved?.quarantined || 0,
        archived = filterOwnedArchive(pending?.listArchive?.() || [], { classroomId: bundle?.classroomId || "", identityRef: state?.identityRef || "" }).length,
        archiveFull = client?.getUnresolved?.().archiveFull === true;
      if (expired || rejected || quarantined)
        message += `（${expired} 条未确认操作已超过重试时限，${rejected} 条被判定为过期或冲突，${quarantined} 条属于其他身份已隔离，请核对并重新保存）`;
      if (archived)
        message += `（${archived} 条未确认内容已归档，可在“未确认内容”中查看、复制或删除）`;
      if (archiveFull)
        message += "（未确认内容归档已满，新的待确认操作已暂停，请先删除归档内容）";
    }
    return {
      enabled: !!bundle,
      phase,
      message,
      endpoint: bundle?.endpoint || "",
      classroomId: bundle?.classroomId || "",
      fingerprintSha256: bundle?.fingerprintSha256 || "",
      hasJoinCapability: !!bundle?.joinCapability,
      unresolved: client?.getState()?.unresolved || { expired: 0, rejected: 0, quarantined: 0 },
      archived: filterOwnedArchive(pending?.listArchive?.() || [], { classroomId: bundle?.classroomId || "", identityRef: state?.identityRef || "" }).length,
      archiveFull: client?.getUnresolved?.().archiveFull === true,
    };
  }

  return {
    configure,
    status,
    async command(role, clientKey, op, args = {}) {
      if (role !== "student") throw Error("Teacher only");
      if (closed) throw Error("传输已关闭");
      if (op === "join")
        return admittedJoin({ id: args.id, name: args.name, resume: false });
      if (op === "resume")
        return admittedJoin({
          id: args.id,
          name: args.name,
          resume: true,
          credential: args.credential,
        });
      if (op === "state") {
        if (!client || !lastView)
          return revoked
            ? revokedView()
            : { notice: "", challenge: null, identity: null, classes: [], library: [] };
        if (!(await ensureReady())) {
          return { ...(lastView || revokedView()), notice, mediaAuthenticated: false };
        }
        try {
          return await send("state", { activity: activityHint, appVersion });
        } catch (error) {
          return { ...(lastView || revokedView()), notice: error.message, mediaAuthenticated: false };
        }
      }
      // Ephemeral save hints are forwarded through the bounded read-only state
      // channel; they never block or delay a save.
      if (op === "activity") {
        activityHint = {
          windowPresent: typeof args.windowPresent === "boolean" ? args.windowPresent : activityHint.windowPresent,
          pendingSave: args.pendingSave === true,
          submitting: args.submitting === true,
        };
        return { ok: true };
      }
      if (op === "heartbeat") return { ok: true };
      return send(op, args);
    },
    async claimMediaGrant(binding){return (await grantCommand("mediaGrantClaim", {binding})).grant;},
    administrator:(operation,args)=>grantCommand(operation,args),
    async renewMediaGrant(id, binding, proof){return (await grantCommand("mediaGrantRenew", {id, binding, localStopped:proof?.localStopped===true})).grant;},
    async retireMediaGrant(id, binding, proof){return await grantCommand("mediaGrantRetire", {id, binding, proof:{localStopped:proof?.localStopped===true}});},
    authorityAge(){return lastAuthorityContact ? performance.now()-lastAuthorityContact : 0;},
    expireTeacherAuthority(){retireView("课堂已结束：教师连接超时，未发送内容仍在本机");client?.close();lastError=notice;return revokedView();},
    info() {
      return status();
    },
    listPendingArchive() {
      if (!pending) return [];
      const state = client?.getState();
      return filterOwnedArchive(pending.listArchive(), {
        classroomId: bundle?.classroomId || "",
        identityRef: state?.identityRef || "",
      });
    },
    dismissPending(id) {
      const owned = this.listPendingArchive();
      const target = owned.find((item) => item.id === String(id || ""));
      return target && pending ? pending.dismiss(target.id) : false;
    },
    getView() {
      return lastView;
    },
    close() {
      closed = true;
      client?.close();
    },
  };
}
