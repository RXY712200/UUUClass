"use strict";
// Formal provider-pool runtime adapter. The authenticated host owns scope and lease;
// clients never send approval booleans or functions. The existing S5 scheduler
// remains the only worker owner; this module issues receiver grants through
// LiveGrantAuthority and forwards lifecycle commands over the existing path.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { LiveGrantAuthority } from "./live-grants.mjs";
import { loadProtected, materializeControllerConfig, missingFields, normalize, toS5Config } from "./formal-config.mjs";
import { createVolcengineProvider } from "./provider-volcengine.mjs";
import { schedulerAllowance } from "./s5-allowance.mjs";

const OPS = new Set([
  "start",
  "demand",
  "renew",
  "retire",
  "stop",
  "finishStop",
  "command",
  "status",
  "grantIssue",
  "grantClaim",
  "grantRenew",
  "grantRetire",
  "usage",
]);
const SCOPED = new Set(["start", "demand", "renew", "retire", "stop", "finishStop", "command", "status"]);

function ephemeralUser(binding, role, issuance = 0) {
  const digest = crypto
    .createHash("sha256")
    .update([binding.participantId, binding.sessionId, binding.broadcastGeneration, binding.subscriptionGeneration, binding.workerGeneration, role, String(issuance)].join("\u0000"))
    .digest("base64url")
    .slice(0, 40);
  return "u" + digest;
}

class FormalPoolRuntime {
  constructor({
    pool,
    provider,
    allowance,
    agent,
    approvals,
    now = Date.now,
    capMs = 3600000,
    leaseMs = 120000,
  } = {}) {
    if (!agent || typeof agent.handle !== "function") throw new Error("existing media agent required");
    if (!provider || provider.kind !== "verified-volcengine-server") throw new Error("verified provider adapter required");
    if (!allowance || ["reserve", "uncertain", "settle"].some((key) => typeof allowance[key] !== "function"))
      throw new Error("S5 allowance adapter required");
    if (!approvals || ["ownerApproved", "providerContractApproved", "accountPolicyApproved", "assetRightsApproved", "approvalId"].some((key) => !approvals[key]))
      throw new Error("explicit owner/provider/account/rights approvals required");
    this.pool = normalize(pool);
    this.provider = provider;
    this.allowance = allowance;
    this.agent = agent;
    this.now = now;
    this.capMs = capMs;
    this.leaseMs = leaseMs;
    this.approvals = Object.freeze({ ...approvals });
    this.byApp = new Map(this.pool.apps.map((app) => [app.appId, app]));
    this.active = null;
    this.scopeState = "idle";
    this.issuance = 0;
    this.publisherStreams = new Map();
    this.publisherUsers = new Map();
    this.workers = new Set();
    this.assignments = new Map();
    this.pendingStart = null;
    this.broadcastDeadlineMs = null;
    this.credentialDir = null;
    this.materialized = null;
    this.runtimeVersion = "uuuclass.media-host/2";
    if (typeof agent.on === "function") {
      agent.on("event", (event) => {
        const data = event?.data || event;
        if (data?.event === "workerReady" && typeof data.worker === "string") this.workers.add(data.worker);
        if (data?.event === "mediaAssignment" && typeof data.viewer === "string") {
          this.assignments.set(data.viewer, {
            appId: data.appId,
            workerId: data.worker,
            workerGeneration: data.workerGeneration,
            generation: data.generation,
            leaseEndsAt: data.leaseEndsAt,
            deadlineEpochMs: data.deadlineEpochMs,
          });
        }
        if (data?.event === "mediaReleased" && typeof data.viewer === "string") this.assignments.delete(data.viewer);
        if (data?.event === "mediaStopRequired" && typeof data.viewer === "string") this.assignments.delete(data.viewer);
        if (data?.event === "workerStartFailed" && typeof data.worker === "string") this.workers.delete(data.worker);
        if (data?.event === "workerRetired" && typeof data.worker === "string") this.workers.delete(data.worker);
        if (["serverEnded", "teacherLeaseExpired", "teacherLost", "mediaHostFailed", "formalHostLost"].includes(data?.event)) {
          if (this.scopeState === "preparing" || this.scopeState === "active") this.scopeState = "lost";
          if (this.scopeState !== "stopping") {
            this.active = null;
            this.workers.clear();
            this.assignments.clear();
          }
          this.pendingStart = null;
        }
      });
    }
    const self = this;
    this.grants = new LiveGrantAuthority({
      profile: {
        mode: "approved-live",
        ownerApproved: approvals.ownerApproved === true,
        providerContractApproved: approvals.providerContractApproved === true,
        accountPolicyApproved: approvals.accountPolicyApproved === true,
        assetRightsApproved: approvals.assetRightsApproved === true,
        approvalId: approvals.approvalId,
      },
      allowance,
      now,
      capMs,
      provider: Object.freeze({
        kind: provider.kind,
        issue: (request) => self.#issueProviderToken(request),
        retire: (request) => provider.retire(request),
      }),
    });
  }
  static ok(pool) {
    const missing = missingFields(pool);
    return { ready: missing.length === 0, missing };
  }
  #slot(appId) {
    const slot = this.byApp.get(appId);
    if (!slot || slot.status !== "provisioned") throw new Error("eligible provisioned slot required");
    return slot;
  }
  #assertScope(scope) {
    if (!scope || typeof scope.classroom !== "string" || !scope.classroom || scope.classroom.length > 128)
      throw new Error("classroom scope required");
    if (typeof scope.broadcast !== "string" || !scope.broadcast || scope.broadcast.length > 128)
      throw new Error("broadcast scope required");
    const generation = scope.generation ?? scope.broadcastGeneration;
    if (!Number.isSafeInteger(generation) || generation < 1)
      throw new Error("broadcast generation required");
    scope.generation = generation;
    return scope;
  }
  #assertCurrent(binding) {
    const active = this.active;
    if (!active) throw new Error("No active authenticated broadcast");
    if (this.scopeState !== "active") throw new Error("Broadcast is stopping/lost/finalized");
    if (this.now() >= active.expiresAtMs) throw new Error("Broadcast lease expired");
    if (
      binding.classroomId !== active.classroom ||
      binding.broadcastId !== active.broadcast ||
      binding.broadcastGeneration !== active.generation
    )
      throw new Error("Grant binding does not match the current broadcast scope");
    return active;
  }
  #assertWorker(workerId, allowUnobserved = false) {
    if (typeof workerId !== "string" || !workerId) throw new Error("Active worker required");
    if (!this.workers.has(workerId) && !allowUnobserved)
      throw new Error("Worker is not current for this broadcast");
  }
  async #issueProviderToken(request) {
    const slot = this.#slot(request.appId);
    const grant = await this.provider.issue({
      appId: slot.appId,
      roomId: slot.room,
      userId: ephemeralUser(request.binding, request.role, this.issuance++),
      role: request.role,
      expiresAtMs: request.expiresAtMs,
      issuerRef: slot.tokenIssuerRef,
    });
    if (request.role === "viewer") {
      const publisherStream = this.publisherStreams.get(slot.appId);
      const publisherUserId = this.publisherUsers.get(slot.appId);
      if (!publisherStream || !publisherUserId) throw new Error("Publisher stream identity unavailable");
      // The receiver may only adopt this exact publisher user identity.
      return Object.freeze({ ...grant, streamId: publisherStream, publisherUserId });
    }
    return grant;
  }
  async refreshPublisherCredentials(pending = null) {
    if (!this.credentialDir) return false;
    fs.mkdirSync(this.credentialDir, { recursive: true, mode: 0o700 });
    const references = {};
    const slots = this.pool.apps.filter((app) => app.status === "provisioned");
    if (!slots.length) throw new Error("No provisioned media AppId");
    const grants = await Promise.allSettled(
      slots.map((slot) =>
        this.provider.issue({
          appId: slot.appId,
          roomId: slot.room,
          userId: slot.publisherUserRef,
          role: "publisher",
          expiresAtMs: this.now() + this.capMs,
          issuerRef: slot.tokenIssuerRef,
        }),
      ),
    );
    if (pending && this.pendingStart !== pending) throw new Error("Start was cancelled before credential write");
    const usable = new Set();
    for (let index = 0; index < slots.length; index += 1) {
      const slot = slots[index];
      const grant = grants[index].status === "fulfilled" ? grants[index].value : null;
      if (!grant || grant.appId !== slot.appId || grant.roomId !== slot.room || !grant.token)
        continue;
      usable.add(slot.appId);
      if (grant.streamId) this.publisherStreams.set(slot.appId, grant.streamId);
      if (grant.userId) this.publisherUsers.set(slot.appId, grant.userId);
      const file = path.join(this.credentialDir, "publisher-" + slot.slot + ".env");
      fs.writeFileSync(
        file,
        [
          "APP_ID=" + slot.appId,
          "ROOM_ID=" + slot.room,
          "PUBLISHER_USER_ID=" + slot.publisherUserRef,
          "PUBLISHER_TOKEN=" + grant.token,
          "PUBLISHER_STREAM_ID=" + (grant.streamId || ""),
          "MAX_SECONDS=" + Math.max(10, Math.min(3600, Math.floor(this.capMs / 1000))),
          "BUDGET_PARTICIPANT_MINUTES=" + slot.budgetMinutes,
        ].join("\n") + "\n",
        { mode: 0o600 },
      );
      references[slot.publisherCredentialRef] = file;
    }
    if (!usable.size) throw new Error("所有媒体 AppId 均未能取得发布授权，请检查服务商配置后重试");
    this.publisherReferences = references;
    if (this.materialized) {
      fs.writeFileSync(this.materialized.credentialMap, JSON.stringify(references), { mode: 0o600 });
      const config = toS5Config(this.pool);
      config.apps = config.apps.filter(app => usable.has(app.app_id));
      fs.writeFileSync(this.materialized.s5Config, JSON.stringify(config), { mode: 0o600 });
    }
    return true;
  }
  async start({ request, body, expiresAt }) {
    if (this.liveEnabled === false) throw new Error("Explicit runtime live enable is disabled");
    const scope = this.#assertScope(body);
    if (this.pendingStart || this.scopeState === "preparing" || this.scopeState === "active")
      throw new Error("Start already pending or active");
    const pending = (this.pendingStart = { request, scope, cancelled: false });
    this.scopeState = "preparing";
    const samePending = () => this.pendingStart === pending && !pending.cancelled;
    const timer = setTimeout(() => {
      pending.cancelled = true;
      if (this.pendingStart === pending) {
        this.pendingStart = null;
        this.scopeState = "idle";
      }
    }, 7000);
    if (timer.unref) timer.unref();
    // Credentials are generated before the native controller starts, so the
    // controller's credential map is loaded with the fresh per-broadcast tokens
    // and the 6 s readiness lease is never consumed by 15 sequential issuances.
    let result;
    try {
      await this.refreshPublisherCredentials(pending);
      if (!samePending()) throw new Error("Start was cancelled/lost during preparation");
      result = await this.agent.handle({
      request, expiresAt,
      op: "start",
        body: { ...body, mode: "formal", leaseMs: body.leaseMs || this.leaseMs },
      });
      if (!samePending()) {
        try {
          await this.agent.handle({ request: request + "-late-stop", op: "stop", body: { ...body } });
        } catch {}
        throw new Error("Start was cancelled/lost during native ACK");
      }
      if (!result || result.ok !== true) throw new Error(result?.reason || "formal start refused");
      this.active = {
        classroom: scope.classroom,
        broadcast: scope.broadcast,
        generation: scope.generation,
        expiresAtMs: Number.isSafeInteger(result.leaseExpiresAt)
          ? result.leaseExpiresAt
          : this.now() + 6000,
      };
      this.broadcastDeadlineMs = Number.isSafeInteger(result.broadcastDeadlineMs)
        ? result.broadcastDeadlineMs
        : this.now() + Math.min(body.broadcastDurationMs || body.leaseMs || this.leaseMs, 3600000);
      this.scopeState = "active";
    } catch (error) {
      if (this.pendingStart === pending) {
        this.pendingStart = null;
        this.scopeState = "idle";
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
    this.pendingStart = null;
    this.workers.clear();
    this.assignments.clear();
    return result;
  }
  async forward({ request, op, body, expiresAt }) {
    if (SCOPED.has(op)) {
      if (op !== "start") {
        const scopeCheck = {
          classroomId: body?.classroom,
          broadcastId: body?.broadcast,
          broadcastGeneration: body?.broadcastGeneration,
        };
        if (op === "stop" && this.scopeState === "preparing" && this.pendingStart) {
          if (
            body?.classroom !== this.pendingStart.scope.classroom ||
            body?.broadcast !== this.pendingStart.scope.broadcast ||
            (body?.broadcastGeneration ?? body?.generation) !== this.pendingStart.scope.generation
          )
            throw new Error("Stop does not match the pending start scope");
          this.pendingStart.cancelled = true;
          this.pendingStart = null;
          this.scopeState = "idle";
          return { ok: true, cancelled: true };
        }
        if (op === "stop" || op === "finishStop") {
          if (!this.active) throw new Error("No active authenticated broadcast");
          if (
            scopeCheck.classroomId !== this.active.classroom ||
            scopeCheck.broadcastId !== this.active.broadcast ||
            scopeCheck.broadcastGeneration !== this.active.generation
          )
            throw new Error("Scope does not match the current broadcast");
        } else {
          this.#assertCurrent(scopeCheck);
        }
        if (!["stop", "finishStop"].includes(op) && this.now() >= this.active.expiresAtMs) throw new Error("Broadcast lease expired");
      }
    }
    if (op === "retire") return this.agent.handle({ request, expiresAt, op: "command", body: { ...body, op: "release" } });
    if (op === "stop") this.scopeState = "stopping";
    const result = await this.agent.handle({ request, op, body, expiresAt });
    if (op === "renew" && result?.ok === true && this.active)
      this.active.expiresAtMs = Number.isSafeInteger(result.leaseExpiresAt)
        ? result.leaseExpiresAt
        : this.now() + 6000;
    if (op === "finishStop" && result?.ok === true) {
      this.active = null;
      this.scopeState = "finalized";
      this.workers.clear();
      this.assignments.clear();
    }
    return result;
  }
  readiness() {
    const provisioned = this.pool.apps.filter((app) => app.status === "provisioned");
    const approved = this.pool.allowance.approvedAppIds || [];
    const missing = [];
    if (this.liveEnabled === false) missing.push("explicit runtime live enable");
    if (provisioned.length < 1) missing.push("provisioned AppId");

    for (const key of ["ownerApproved", "providerContractApproved", "accountPolicyApproved", "assetRightsApproved"])
      if (this.approvals[key] !== true) missing.push(key);
    if (this.provider.kind !== "verified-volcengine-server") missing.push("verified provider");
    return {
      ready: missing.length === 0,
      configured: this.pool.apps.length,
      provisioned: provisioned.length,
      approved: approved.length,
      grantCapMs: this.capMs,
      scopeState: this.scopeState,
      missing,
    };
  }
  async issueGrant(body) {
    const binding = body.binding;
    if (!binding || typeof binding !== "object") throw new Error("Grant binding required");
    const active = this.#assertCurrent(binding);
    if (!["viewer", "publisher"].includes(body.role)) throw new Error("Grant role required");
    const assignmentForDeadline = this.assignments.get(binding.participantId);
    const deadlines = [assignmentForDeadline?.deadlineEpochMs, this.broadcastDeadlineMs, this.now() + this.capMs].filter((value) => Number.isSafeInteger(value) && value > 0);
    const broadcastDeadlineMs = deadlines.length ? Math.min(...deadlines) : null;
    if (!Number.isSafeInteger(broadcastDeadlineMs) || broadcastDeadlineMs <= this.now() + 3000)
      throw new Error("Approved broadcast deadline unavailable/expired");
    let appId = body.appId;
    let workerId = body.workerId;
    if (body.role === "viewer") {
      const assignment = this.assignments.get(binding.participantId);
      if (!assignment) throw new Error("No current scheduler assignment for viewer");
      if (assignment.generation !== binding.subscriptionGeneration) throw new Error("Stale assignment generation");
      if (appId && appId !== assignment.appId) throw new Error("AppId does not match scheduler assignment");
      if (workerId && workerId !== assignment.workerId) throw new Error("Worker does not match scheduler assignment");
      appId = assignment.appId;
      workerId = assignment.workerId;
    }
    this.#assertWorker(workerId, body.allowUnobservedWorker === true);
    if (body.role === "viewer") {
      const assignment = this.assignments.get(binding.participantId);
      if (!assignment || assignment.workerGeneration !== binding.workerGeneration)
        throw new Error("Assignment is stale or released");
    }
    this.#slot(appId);
    if (!Number.isSafeInteger(body.authorityUntilMs) || body.authorityUntilMs <= this.now() + 3000)
      throw new Error("Authority lease required");
    const isCurrent = () =>
      this.scopeState === "active" &&
      this.active === active &&
      this.now() < active.expiresAtMs &&
      binding.classroomId === active.classroom &&
      binding.broadcastId === active.broadcast &&
      binding.broadcastGeneration === active.generation &&
      this.workers.has(workerId) &&
      this.assignments.get(binding.participantId)?.workerGeneration === binding.workerGeneration &&
      this.assignments.get(binding.participantId)?.generation === binding.subscriptionGeneration &&
      this.assignments.get(binding.participantId)?.workerId === workerId;
    if (!isCurrent()) throw new Error("Grant scope is no longer current");
    return this.grants.issue({
      binding,
      role: body.role,
      workerId,
      classroomActive: true,
      broadcastActive: true,
      teacherApproved: true,
      authorityUntilMs: Math.min(body.authorityUntilMs, broadcastDeadlineMs),
      renewal: body.renewal === true,
      isCurrent,
    });
  }
  claim(delivery, binding, role) {
    this.#assertCurrent(binding);
    if (role === "viewer") {
      const assignment = this.assignments.get(binding.participantId);
      if (
        !assignment ||
        assignment.workerGeneration !== binding.workerGeneration ||
        assignment.generation !== binding.subscriptionGeneration ||
        assignment.workerId !== delivery.workerId ||
        !this.workers.has(delivery.workerId)
      )
        throw new Error("Assignment or worker is stale or released");
    }
    return this.grants.claim(delivery, binding, role);
  }
  async renewGrant(body) {
    const binding = body.binding;
    this.#assertCurrent(binding);
    this.#assertWorker(body.workerId, body.allowUnobservedWorker === true);
    const old = this.grants.info(body.id);
    if (!old || !["issued", "claimed"].includes(old.state)) throw new Error("Only an issued/claimed grant can be renewed");
    const retired = await this.grants.retire(body.id, binding, { localStopped: body.localStopped === true });
    if (retired?.confirmed !== true && !(body.localStopped === true && retired?.accessRevoked === true)) throw new Error("Grant renewal retirement unconfirmed");
    return this.issueGrant({ ...body, role: body.role || old.role, id: undefined, renewal: true });
  }
  grantInfo(id) {
    return this.grants.info(id);
  }
  retireGrant(id, binding, proof) {
    return this.grants.retire(id, binding, proof || { localStopped: false });
  }
  async usage(body) {
    const slot = this.#slot(body.appId);
    const result = await this.provider.usage({ appId: slot.appId, startTime: body.startTime, endTime: body.endTime });
    return { ...result, delayed: true, reconciled: false };
  }
  async handle({ request, op, body, expiresAt } = {}, recoveryCall=false) {
    if(expiresAt!==undefined&&(!Number.isSafeInteger(expiresAt)||expiresAt<=this.now()||expiresAt>this.now()+60000))throw Error('Host request expired');
    if (typeof request !== "string" || !request || request.length > 128) throw new Error("request id required");
    if (!OPS.has(op)) throw new Error("unsupported media host operation");
    if(op.startsWith('grant')&&!recoveryCall){
      this.grantReceipts??=new Map();
      const canonical=JSON.stringify({op,body}),old=this.grantReceipts.get(request);
      if(old){if(old.canonical!==canonical)throw Error('Grant operation conflict');
        if(old.id){const info=this.grants.info(old.id);if(!info||!['issued','claimed'].includes(info.state)||info.expiresAtMs<=this.now())throw Error('Grant operation retired');}
        return old.task;
      }
      for(const [id,r] of this.grantReceipts)if(r.until<this.now())this.grantReceipts.delete(id);
      if(this.grantReceipts.size>=1024)throw Error('Grant receipt bound');
      const receipt={canonical,until:this.now()+this.capMs+40000};
      const task=this.handle({request,op,body,expiresAt},true).then(result=>{if(op!=='grantRetire')receipt.id=result?.id;else if(!result?.confirmed)this.grantReceipts.delete(request);return result;}).catch(error=>{this.grantReceipts.delete(request);throw error;});
      receipt.task=task;this.grantReceipts.set(request,receipt);return task;
    }
    if (op === "grantIssue") return this.issueGrant(body || {});
    if (op === "grantClaim") return this.claim(body.delivery, body.binding, body.role);
    if (op === "grantRenew") return this.renewGrant(body || {});
    if (op === "grantRetire") return this.retireGrant(body.id, body.binding, body.proof);
    if (op === "usage") return this.usage(body || {});
    if (op === "status")
      return {
        active: this.active ? { ...this.active } : null,
        scopeState: this.scopeState,
        readiness: this.readiness(),
        workers: [...this.workers],
        assignments: [...this.assignments.entries()].map(([viewer, assignment]) => ({ viewer, ...assignment })),
      };
    if (op === "demand") {
      this.#assertCurrent({ classroomId: body.classroom, broadcastId: body.broadcast, broadcastGeneration: body.broadcastGeneration });
      return this.agent.handle({ request, expiresAt, op: "command", body: { ...body, op: "demand" } });
    }
    if (op === "start") return this.start({ request, body, expiresAt });
    return this.forward({ request, op, body, expiresAt });
  }
}

async function createFormalRuntime({
  operatorFile,
  providerConfig,
  references = {},
  agent,
  approvals,
  now = Date.now,
  leaseMs,
  capMs,
  runtimeDir,
} = {}) {
  if (!agent || typeof agent.command !== "function") throw new Error("existing media agent required");
  const pool = loadProtected(operatorFile);
  const provider = createVolcengineProvider({ config: providerConfig, references, now });
  const allowance = schedulerAllowance((q) => agent.command(q));
  const materialized = runtimeDir
    ? materializeControllerConfig(pool, { dir: runtimeDir, references })
    : null;
  if (materialized && agent.config) {
    agent.config.config = materialized.s5Config;
    agent.config.credentialMap = materialized.credentialMap;
    agent.config.mode = "formal";
    agent.config.allowLive = agent.config.allowLive === true && ["ownerApproved","providerContractApproved","accountPolicyApproved","assetRightsApproved"].every(key => approvals?.[key] === true);
    agent.config.seconds = Math.max(10, Math.min(3600, Math.floor((capMs || 3600000) / 1000)));
    const hostConfig = path.join(runtimeDir, "formal-host.json");
    const hostDocument = { ...agent.config, mode: "formal", config: materialized.s5Config, credentialMap: materialized.credentialMap, allowLive: agent.config.allowLive };
    // server_agent.py consumes native controller keys in kebab-case.
    hostDocument["worker-binary"] = hostDocument["worker-binary"] || hostDocument.workerBinary || "";
    fs.writeFileSync(hostConfig, JSON.stringify(hostDocument), { mode: 0o600 });
    agent.config.controllerConfig = hostConfig;
  }
  const runtime = new FormalPoolRuntime({ pool, provider, allowance, agent, approvals, now, leaseMs, capMs });
  runtime.liveEnabled = agent.config?.allowLive === true;
  runtime.materialized = materialized;
  if (runtimeDir) runtime.credentialDir = path.join(runtimeDir, "credentials");
  return runtime;
}

export {
  OPS,
  SCOPED,
  ephemeralUser,
  FormalPoolRuntime,
  createFormalRuntime,
  materializeControllerConfig,
};
