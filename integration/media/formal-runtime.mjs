"use strict";
// Formal 15-slot runtime adapter. The existing S5 scheduler/agent remains the
// only worker owner; this module validates the pool, selects the signed provider
// adapter, issues per-session receiver grants through LiveGrantAuthority and
// forwards lifecycle operations over the existing host command path.
import {LiveGrantAuthority} from "./live-grants.mjs";
import {loadProtected, missingFields, normalize} from "./formal-config.mjs";
import {createVolcengineProvider} from "./provider-volcengine.mjs";
import {schedulerAllowance} from "./s5-allowance.mjs";

const OPS = new Set(["start", "demand", "renew", "retire", "status", "grantIssue", "grantClaim", "grantRetire", "usage"]);

function assertScope(scope) {
  if (!scope || typeof scope.classroom !== "string" || !scope.classroom || scope.classroom.length > 128)
    throw new Error("classroom scope required");
  if (typeof scope.broadcast !== "string" || !scope.broadcast || scope.broadcast.length > 128)
    throw new Error("broadcast scope required");
  if (!Number.isSafeInteger(scope.generation) || scope.generation < 1)
    throw new Error("broadcast generation required");
  return scope;
}

class FormalPoolRuntime {
  constructor({ pool, provider, allowance, agent, now = Date.now, leaseMs = 120000 } = {}) {
    if (!agent || typeof agent.handle !== "function") throw new Error("existing media agent required");
    if (!provider || provider.kind !== "verified-volcengine-server") throw new Error("verified provider adapter required");
    if (!allowance || ["reserve", "uncertain", "settle"].some((key) => typeof allowance[key] !== "function"))
      throw new Error("S5 allowance adapter required");
    this.pool = normalize(pool);
    this.provider = provider;
    this.allowance = allowance;
    this.agent = agent;
    this.now = now;
    this.leaseMs = leaseMs;
    this.byApp = new Map(this.pool.apps.map((app) => [app.appId, app]));
    this.runtimeVersion = "uuuclass.media-host/2";
    const self = this;
    this.grants = new LiveGrantAuthority({
      profile: {
        mode: "approved-live",
        ownerApproved: true,
        providerContractApproved: true,
        accountPolicyApproved: true,
        assetRightsApproved: true,
        approvalId: "formal-pool",
      },
      allowance,
      now,
      provider: Object.freeze({
        kind: provider.kind,
        issue: (request) => self.issueProviderToken(request),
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
  #uniqueUser(binding, role) {
    const suffix = [binding.participantId, binding.sessionId, binding.broadcastGeneration, role]
      .map((part) => String(part).replace(/[^A-Za-z0-9_.-]/g, ""))
      .join(".");
    if (suffix.length > 120) throw new Error("ephemeral identity boundary");
    return suffix;
  }
  async issueProviderToken(request) {
    const slot = this.#slot(request.appId);
    if (request.binding.broadcastGeneration !== undefined && request.binding.broadcastGeneration < 1)
      throw new Error("binding generation required");
    return this.provider.issue({
      appId: slot.appId,
      roomId: slot.room,
      userId: this.#uniqueUser(request.binding, request.role),
      role: request.role,
      expiresAtMs: request.expiresAtMs,
    });
  }
  async issueGrant({ scope, binding, workerId, appId, role, authorityUntilMs, classroomActive, broadcastActive, teacherApproved, isCurrent }) {
    assertScope(scope);
    if (!["viewer", "publisher"].includes(role)) throw new Error("grant role required");
    this.#slot(appId);
    if (this.grants.readiness().ready !== true) throw new Error("formal pool/provider not ready");
    return this.grants.issue({
      binding,
      role,
      workerId,
      classroomActive,
      broadcastActive,
      teacherApproved,
      authorityUntilMs,
      isCurrent,
    });
  }
  claim(delivery, binding, role) {
    return this.grants.claim(delivery, binding, role);
  }
  retireGrant(id, binding, proof) {
    return this.grants.retire(id, binding, proof);
  }
  grantInfo(id) {
    return this.grants.info(id);
  }
  async handle({ request, op, body } = {}) {
    if (typeof request !== "string" || !request || request.length > 128) throw new Error("request id required");
    if (!OPS.has(op)) throw new Error("unsupported media host operation");
    if (op === "grantIssue") return this.issueGrant(body);
    if (op === "grantClaim") return this.claim(body.delivery, body.binding, body.role);
    if (op === "grantRetire") return this.retireGrant(body.id, body.binding, body.proof);
    if (op === "usage") {
      const slot = this.#slot(body.appId);
      return this.provider.usage({ appId: slot.appId, startTime: body.startTime, endTime: body.endTime });
    }
    if (["start", "demand", "renew", "retire", "status"].includes(op)) {
      return this.agent.handle({
        request,
        op,
        body: { ...body, mode: body?.mode || "formal", leaseMs: body?.leaseMs || this.leaseMs },
      });
    }
    throw new Error("unsupported media host operation");
  }
}

function createFormalRuntime({ operatorFile, providerConfig, references = {}, agent, now = Date.now, leaseMs } = {}) {
  if (!agent || typeof agent.command !== "function") throw new Error("existing media agent required");
  const pool = loadProtected(operatorFile);
  const provider = createVolcengineProvider({ config: providerConfig, references, now });
  const allowance = schedulerAllowance((q) => agent.command(q));
  return new FormalPoolRuntime({ pool, provider, allowance, agent, now, leaseMs });
}

export { OPS, assertScope, FormalPoolRuntime, createFormalRuntime };
