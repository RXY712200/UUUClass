"use strict";
import test from "node:test";
import {EventEmitter} from "node:events";
import assert from "node:assert/strict";
import { FormalPoolRuntime } from "../formal-runtime.mjs";
import { FormalMediaAgent } from "../formal-contract.mjs";

function pool() {
  const apps = Array.from({ length: 15 }, (_, i) => {
    const slot = String(i + 1).padStart(2, "0");
    return {
      slot,
      appId: "app-" + slot,
      room: "room-" + slot,
      publisherUserRef: "pub-" + slot,
      subscriberUserRef: "",
      tokenIssuerRef: "secret://issuer/" + slot,
      publisherCredentialRef: "secret://publisher/" + slot,
      status: "provisioned",
      capacity: 8,
      budgetMinutes: 120,
    };
  });
  return {
    schema: "uuuclass.operator-provisioning/1",
    apps,
    allowance: { approvedAppIds: apps.map((a) => a.appId), mediaUnitConversion: "audio=1", expiryPolicy: "renew", overagePolicy: "prohibited" },
    server: { endpoint: "https://relay.invalid", port: 443, route: "r", trustReference: "t", tokenIssuerEndpoint: "i" },
  };
}
const approvals = {
  ownerApproved: true,
  providerContractApproved: true,
  accountPolicyApproved: true,
  assetRightsApproved: true,
  approvalId: "synthetic-test",
};
const binding = {
  classroomId: "class",
  sessionId: "session",
  participantId: "participant",
  broadcastId: "broadcast",
  broadcastGeneration: 1,
  subscriptionGeneration: 1,
  workerGeneration: 1,
};

function fixture() {
  let time = 100000;
  const issued = [];
  const settled = [];
  const banned = new Set();
  const forwarded = [];
  const provider = {
    kind: "verified-volcengine-server",
    async issue(request) {
      if (banned.has(request.userId)) throw new Error("banned UID reissued");
      issued.push(request);
      return {
        appId: request.appId,
        roomId: request.roomId,
        userId: request.userId,
        streamId: "stream-" + request.userId,
        token: "synthetic-token",
        expiresAtMs: request.expiresAtMs,
        privileges: request.role === "viewer" ? ["subscribe"] : ["publish"],
      };
    },
    async retire(request) {
      if (request.providerIdentity?.userId) banned.add(request.providerIdentity.userId);
      return { operationId: request.operationId, confirmed: true, reentryBlockedUntilMs: request.banUntilMs };
    },
    async usage() {
      return { Audio: 1 };
    },
  };
  const allowance = {
    async reserve(request) {
      return {
        id: "res",
        operationId: request.operationId,
        appId: "app-01",
        role: request.role,
        workerId: request.workerId,
        binding: request.binding,
        approved: true,
        uncertain: false,
        fromMs: request.fromMs,
        coverageUntilMs: request.coverageUntilMs,
        participantSeconds: request.participantSeconds,
      };
    },
    async uncertain() {},
    async settle(id) {
      settled.push(id);
    },
  };
  const agent = new EventEmitter();
  agent.handle = async (frame) => {
    forwarded.push(frame);
    if (frame.op === "start") return { ok: true, ingress: { port: 1 }, noRoom: false };
    if (frame.op === "command") return { ok: true, result: { ok: true } };
    return { ok: true };
  };
  const runtime = new FormalPoolRuntime({ pool: pool(), provider, allowance, agent, approvals, now: () => time, capMs: 3600000 });
  return { runtime, issued, settled, forwarded, setTime: (v) => (time = v) };
}

async function started(t) {
  const f = fixture();
  await f.runtime.handle({
    request: "start-1",
    op: "start",
    body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1, leaseMs: 100000 },
  });
  f.runtime.agent.emit("event", { event: "workerReady", worker: "worker-1" });
  f.runtime.publisherStreams.set("app-01", "publisher-stream");
  f.runtime.publisherUsers.set("app-01", "publisher-user");
  for (const participant of ["participant", "participant-b"]) {
    f.runtime.agent.emit("event", { event: "mediaAssignment", viewer: participant, appId: "app-01", worker: "worker-1", workerGeneration: 1, generation: 1, leaseEndsAt: 200000 });
  }
  return f;
}

test("formal runtime requires all 15 slots plus explicit approvals", () => {
  const broken = pool();
  broken.apps[5].appId = "";
  assert.throws(() => new FormalPoolRuntime({ pool: broken, provider: {}, allowance: {}, agent: { handle() {} }, approvals }));
  assert.throws(
    () => new FormalPoolRuntime({ pool: pool(), provider: { kind: "verified-volcengine-server" }, allowance: { reserve() {}, uncertain() {}, settle() {} }, agent: { handle() {} } }),
  );
});

test("grants derive scope/worker from the server; clients cannot pass booleans or functions", async (t) => {
  const f = await started(t);
  f.runtime.publisherStreams.set("app-01", "publisher-stream-1");
  f.runtime.publisherUsers.set("app-01", "publisher-user-1");
  const granted = await f.runtime.handle({
    request: "g1",
    op: "grantIssue",
    body: { binding, workerId: "worker-1", appId: "app-01", role: "viewer", authorityUntilMs: 160000, classroomActive: false, teacherApproved: false },
  });
  assert.equal(granted.rtc.appId, "app-01");
  assert.equal(granted.rtc.roomId, "room-01");
  assert.equal(granted.rtc.streamId, "publisher-stream-1");
  assert.equal(f.runtime.readiness().ready, true);
  assert.equal(f.runtime.readiness().provisioned, 15);
  assert.equal(granted.rtc.userId.startsWith("u"), true);
  assert.notEqual(granted.rtc.userId, "participant.session");
  assert.equal(f.issued[0].issuerRef, "secret://issuer/01");
  await assert.rejects(
    f.runtime.handle({ request: "g2", op: "grantIssue", body: { ...granted, binding: { ...binding, sessionId: "other" }, workerId: "worker-1", appId: "app-01", role: "viewer", authorityUntilMs: 160000 } }),
  );
});

test("unique identities, claim, renewal and confirmed retirement", async (t) => {
  const f = await started(t);
  const base = { request: "g", op: "grantIssue", body: { binding, workerId: "worker-1", appId: "app-01", role: "viewer", authorityUntilMs: 160000 } };
  const first = await f.runtime.handle({ ...base, request: "g-a", body: { ...base.body, binding: { ...binding, sessionId: "a" } } });
  const second = await f.runtime.handle({ ...base, request: "g-b", body: { ...base.body, binding: { ...binding, sessionId: "b", participantId: "participant-b" } } });
  assert.notEqual(first.rtc.userId, second.rtc.userId);
  assert.equal(f.runtime.claim(first, { ...binding, sessionId: "a" }, "viewer").rtc.token, "synthetic-token");
  assert.equal(f.runtime.claim(second, { ...binding, sessionId: "b", participantId: "participant-b" }, "viewer").rtc.token, "synthetic-token");
  const renewed = await f.runtime.handle({
    request: "g-r",
    op: "grantRenew",
    body: { id: second.id, binding: { ...binding, sessionId: "b", participantId: "participant-b" }, workerId: "worker-1", appId: "app-01", role: "viewer", authorityUntilMs: 160000, localStopped: true },
  });
  assert.notEqual(renewed.rtc.userId, second.rtc.userId, "break-before-make uses a fresh receiver identity");
  const retired = await f.runtime.handle({
    request: "g-x",
    op: "grantRetire",
    body: { id: renewed.id, binding: { ...binding, sessionId: "b", participantId: "participant-b" }, proof: { localStopped: true } },
  });
  assert.equal(retired.confirmed, true);
  assert.ok(f.settled.length >= 1);
  assert.equal(f.runtime.grantInfo(first.id).state, "claimed");
});

test("serialized host frames expose stop/command and preserve the existing agent envelope", async (t) => {
  const f = fixture(t);
  const agent = new FormalMediaAgent({ runtime: f.runtime, agent: f.runtime.agent });
  const start = await agent.handle({ request: "s2", op: "start", body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1 } });
  assert.equal(start.ok, true);
  assert.equal(start.ingress.port, 1);
  const command = await agent.handle({ request: "c2", op: "command", body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1, op: "demand" } });
  assert.equal(command.ok, true);
  const stop = await agent.handle({ request: "x2", op: "stop", body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1 } });
  assert.equal(stop.ok, true);
  const badVersion = await agent.handle({ v: "wrong", request: "b2", op: "start", body: {} });
  assert.equal(badVersion.ok, false);
  assert.match(badVersion.reason, /version/);
});


test("wire-serialized frames preserve scope and contain no client functions", async (t) => {
  const f = await started(t);
  const wire = JSON.parse(
    JSON.stringify({
      v: "uuuclass.media-host/2",
      request: "wire-grant",
      op: "grantIssue",
      body: { binding, workerId: "worker-1", appId: "app-01", role: "viewer", authorityUntilMs: 160000 },
    }),
  );
  const agent = new FormalMediaAgent({ runtime: f.runtime, agent: f.runtime.agent });
  const granted = await agent.handle(wire);
  assert.equal(granted.ok, true);
  assert.equal(typeof granted.result.rtc.token, "string");
  assert.equal(typeof wire.body.isCurrent, "undefined");
  const stop = await agent.handle(JSON.parse(JSON.stringify({ request: "wire-stop", op: "stop", body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1 } })));
  assert.equal(stop.ok, true);
});


test("wire status returns the real readiness object and a failed start can be retried", async (t) => {
  const f = fixture(t);
  let fail = true;
  const native = f.runtime.agent.handle.bind(f.runtime.agent);
  f.runtime.agent.handle = async (frame) => {
    if (frame.op === "start" && fail) {
      fail = false;
      throw new Error("synthetic native start failure");
    }
    return native(frame);
  };
  await assert.rejects(
    f.runtime.handle({ request: "s1", op: "start", body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1, leaseMs: 100000 } }),
    /synthetic native/,
  );
  assert.equal(f.runtime.scopeState, "idle");
  assert.equal(f.runtime.pendingStart, null);
  const retry = await f.runtime.handle({ request: "s2", op: "start", body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1, leaseMs: 100000 } });
  assert.equal(retry.ok, true);
  const wire = new FormalMediaAgent({ runtime: f.runtime, agent: f.runtime.agent });
  const status = await wire.handle({ request: "st", op: "status", body: {} });
  assert.equal(status.ok, true);
  const payload = status.result;
  assert.equal(payload.readiness.ready, true);
  assert.equal(payload.readiness.approved, 15);
  assert.equal(payload.readiness.provisioned, 15);
  assert.equal(payload.readiness.grantCapMs, 3600000);
  assert.equal(payload.scopeState, "active");
  assert.equal(Object.prototype.hasOwnProperty.call(payload.readiness, "missing"), true);
});

test("explicit disabled runtime gate blocks start before issuing publisher credentials",async()=>{
 const f=fixture();f.runtime.liveEnabled=false;
 assert.equal(f.runtime.readiness().ready,false);
 await assert.rejects(f.runtime.start({request:'disabled-start',body:{classroom:'class',broadcast:'broadcast',broadcastGeneration:1}}),/disabled/);
 assert.equal(f.issued.length,0);
});

test('the same grant RPC recovers issued and claimed results but never a retired token',async t=>{
 const f=await started(t);const q={request:'recover-issue',op:'grantIssue',body:{binding,workerId:'worker-1',appId:'app-01',role:'viewer',authorityUntilMs:160000}};
 const [a,b]=await Promise.all([f.runtime.handle(q),f.runtime.handle(q)]);assert.equal(a.id,b.id);assert.equal(f.issued.length,1);
 const claim={request:'recover-claim',op:'grantClaim',body:{delivery:a,binding,role:'viewer'}};
 assert.equal((await f.runtime.handle(claim)).id,a.id);assert.equal((await f.runtime.handle(claim)).id,a.id);
 await f.runtime.retireGrant(a.id,binding,{localStopped:true});await assert.rejects(f.runtime.handle(q),/retired/);
});
