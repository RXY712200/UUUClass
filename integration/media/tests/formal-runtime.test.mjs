"use strict";
import test from "node:test";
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
      subscriberUserRef: "sub-" + slot,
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

function binding(session) {
  return {
    classroomId: "class",
    sessionId: session,
    participantId: "participant-" + session,
    broadcastId: "broadcast",
    broadcastGeneration: 1,
    subscriptionGeneration: 1,
    workerGeneration: 1,
  };
}

function fixture(t) {
  let time = 100000;
  const issued = [];
  const settled = [];
  const forwarded = [];
  const provider = {
    kind: "verified-volcengine-server",
    async issue(request) {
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
        fromMs: time,
        coverageUntilMs: request.coverageUntilMs,
        participantSeconds: request.participantSeconds,
      };
    },
    async uncertain() {},
    async settle(id) {
      settled.push(id);
    },
  };
  const agent = {
    async handle(frame) {
      forwarded.push(frame);
      return frame.op === "start" ? { ok: true, ingress: { port: 1 } } : { ok: true };
    },
  };
  const runtime = new FormalPoolRuntime({ pool: pool(), provider, allowance, agent, now: () => time });
  t.after(() => {});
  return { runtime, issued, settled, forwarded, setTime: (v) => (time = v) };
}

test("the runtime requires all 15 slots and the verified provider", () => {
  const broken = pool();
  broken.apps[5].appId = "";
  assert.throws(() => new FormalPoolRuntime({ pool: broken, provider: {}, allowance: {}, agent: { handle() {} } }));
});

test("receiver grants use unique per-session user ids and retire with confirmation", async (t) => {
  const f = fixture(t);
  const context = (session) => ({
    scope: { classroom: "class", broadcast: "broadcast", generation: 1 },
    binding: binding(session),
    workerId: "worker-1",
    appId: "app-01",
    role: "viewer",
    authorityUntilMs: 160000,
    classroomActive: true,
    broadcastActive: true,
    teacherApproved: true,
    isCurrent: () => true,
  });
  const first = await f.runtime.issueGrant(context("session-a"));
  const second = await f.runtime.issueGrant(context("session-b"));
  assert.equal(first.rtc.userId.includes("session-a"), true);
  assert.equal(second.rtc.userId.includes("session-b"), true);
  assert.notEqual(first.rtc.userId, second.rtc.userId);
  assert.equal(first.rtc.roomId, "room-01");
  assert.equal(first.rtc.privileges, undefined);
  const claimed = f.runtime.claim(first, binding("session-a"), "viewer");
  assert.equal(claimed.rtc.token, "synthetic-token");
  const receipt = await f.runtime.retireGrant(claimed.id, binding("session-a"), { localStopped: true });
  assert.equal(receipt.confirmed, true);
  assert.ok(f.settled.length >= 1);
});

test("the versioned host contract forwards formal lifecycle and refuses bad frames", async (t) => {
  const f = fixture(t);
  const agent = new FormalMediaAgent({ runtime: f.runtime, agent: f.runtime.agent });
  const good = await agent.handle({
    v: "uuuclass.media-host/2",
    request: "r1",
    op: "start",
    body: { classroom: "class", broadcast: "broadcast", broadcastGeneration: 1, leaseMs: 5000 },
  });
  assert.equal(good.ok, true);
  assert.equal(f.forwarded[0].body.mode, "formal");
  const bad = await agent.handle({ v: "wrong", request: "r2", op: "start", body: {} });
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /version/);
});
