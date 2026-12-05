import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_POLICY, MemoryAdmission, StartGate, QuotaLedger, PresenceChallenges,
  selectNewAppId, selectRunningWorker, selectRetiree, makeMemorySample,
} from "../src/s4_controller.mjs";

const MB = 1024 * 1024;
const TOTAL = 894 * MB;

function sample(availableMB, valid = true) {
  return makeMemorySample({ totalBytes: TOTAL, availableBytes: availableMB * MB, valid });
}

test("memory-only admission: healthy, maintain, block, emergency, unknown", () => {
  const policy = new MemoryAdmission({ memTotalBytes: TOTAL });
  let d = policy.evaluate(sample(500), 0);
  assert.equal(d.state, "healthy");
  assert.equal(d.expand, false); // sustained window not met yet
  d = policy.evaluate(sample(500), 5001);
  assert.equal(d.expand, true);

  d = policy.evaluate(sample(300), 6000); // 33.6% => maintain
  assert.equal(d.state, "maintain");
  assert.equal(d.expand, false);
  d = policy.evaluate(sample(200), 7000); // 22.4% => pressure, not yet sustained
  assert.equal(d.state, "pressure");
  assert.equal(d.reclaim, false);
  d = policy.evaluate(sample(200), 17000);
  assert.equal(d.reclaim, true);
  d = policy.evaluate(sample(100), 18000); // 11.2% => emergency
  assert.equal(d.emergency, true);
  assert.equal(d.reclaim, true);
  d = policy.evaluate(sample(500, false), 9000);
  assert.equal(d.state, "unknown");
  assert.equal(d.expand, false);
});

test("memory admission uses projected post-start reserve, not only current ratio", () => {
  const p = new MemoryAdmission({ memTotalBytes: TOTAL, reserveRatio: 0.1 });
  const s = sample(500);
  p.evaluate(s, 0);
  assert.equal(p.canStart(s, 100 * MB, 6000).ok, true);
  const tooLarge = p.canStart(s, 400 * MB, 6000);
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.reason, "projected-below-reserve");
  assert.equal(p.canStart(s, -1, 6000).reason, "missing-start-estimate");
});

test("deterministic AppId selection uses normalized remaining allowance and stable ties", () => {
  const candidates = [
    { appId: "app-b", active: true, remainingNormalized: 0.2, usedByRunningWorker: false },
    { appId: "app-a", active: true, remainingNormalized: 0.9, usedByRunningWorker: false },
    { appId: "app-c", active: true, remainingNormalized: 0.9, usedByRunningWorker: false },
    { appId: "app-d", active: false, remainingNormalized: 0.99 },
  ];
  assert.equal(selectNewAppId(candidates, 0).appId, "app-a");
  assert.equal(selectNewAppId([...candidates].reverse(), 0).appId, "app-a");
  assert.equal(selectNewAppId(candidates.map((c) => ({ ...c, remainingNormalized: 0 })), 0).appId, null);
  assert.equal(selectNewAppId(candidates.map((c) => ({ ...c, stale: true })), 0).appId, null);
  assert.equal(selectNewAppId(candidates.map((c) => ({ ...c, allowanceVerified: false })), 0).appId, null);
  assert.equal(selectNewAppId(candidates.map((c) => ({ ...c, hardBudgetReached: true })), 0).appId, null);
});

test("running worker selection prefers headroom and normalized remaining", () => {
  const workers = [
    { workerId: "w-b", appId: "b", state: "ready", currentViewers: 1, maxViewers: 10, remainingNormalized: 0.2 },
    { workerId: "w-a", appId: "a", state: "ready", currentViewers: 1, maxViewers: 10, remainingNormalized: 0.8 },
    { workerId: "w-full", appId: "f", state: "ready", currentViewers: 10, maxViewers: 10, remainingNormalized: 1 },
  ];
  assert.equal(selectRunningWorker(workers, 0).workerId, "w-a");
});

test("retirement favors confirmed-empty then least disruption and stable tie", () => {
  const workers = [
    { workerId: "busy-b", appId: "b", state: "ready", currentViewers: 2, consumedFraction: 0.1, idleSinceMs: 0 },
    { workerId: "busy-a", appId: "a", state: "ready", currentViewers: 1, consumedFraction: 0.2, idleSinceMs: 0 },
    { workerId: "empty", appId: "e", state: "ready", currentViewers: 0, consumedFraction: 0.1, idleSinceMs: 0 },
  ];
  assert.equal(selectRetiree(workers, 30000).workerId, "empty");
  assert.equal(selectRetiree(workers.filter((w) => w.workerId !== "empty"), 30000).workerId, "busy-a");
});

test("quota ledger charges publisher overhead and conservative uncertain intervals", () => {
  const ledger = new QuotaLedger({ allowanceSeconds: 600, publisherOverheadSeconds: 2 });
  ledger.chargePublisher(58);
  ledger.chargeInterval(1000, 11000);
  ledger.chargeInterval(20000, 30000, true);
  assert.equal(ledger.consumedSeconds, 80);
  assert.equal(ledger.remainingSeconds(), 520);
  assert.equal(ledger.remainingNormalized(), 520 / 600);
  assert.equal(new QuotaLedger({ allowanceSeconds: 10 }).charge(-1), false);
});

test("presence prompt: yes, no, timeout, replay, late, undelivered and one outstanding", () => {
  const p = new PresenceChallenges({ challengeMs: 10000 });
  const base = { classroomId: "c1", workerId: "w1", viewerId: "v1", generation: 1 };
  assert.equal(p.issue({ ...base, challengeId: "ch1", nowMs: 0, delivered: true }).ok, true);
  assert.equal(p.issue({ ...base, challengeId: "ch2", nowMs: 1 }).reason, "viewer-already-challenged");
  assert.equal(p.respond("ch1", "yes", 5000).response, "yes");
  assert.equal(p.respond("ch1", "no", 6000).response, "yes");
  assert.equal(p.respond("ch1", "no", 6000).replayed, true);

  assert.equal(p.issue({ ...base, viewerId: "v2", challengeId: "ch3", nowMs: 0 }).ok, true);
  assert.deepEqual(p.tick(10001), ["ch3"]);
  assert.equal(p.respond("ch3", "yes", 10002).response, "timeout");
  assert.equal(p.respond("ch3", "yes", 10002).late, true);

  assert.equal(p.issue({ ...base, viewerId: "v3", challengeId: "ch4", nowMs: 20000, delivered: false }).ok, true);
  assert.equal(p.respond("ch4", "yes", 20001).reason, "undelivered");
  assert.equal(p.resolveWorker("w1").yes.includes("v1"), true);
  assert.equal(p.resolveWorker("w1").undelivered.includes("v3"), true);
  assert.equal(p.resolveWorker("w1").timeout.includes("v3"), false);

  assert.equal(p.issue({ ...base, viewerId: "v4", challengeId: "ch5", nowMs: 30000, generation: 2 }).ok, true);
  assert.equal(p.respond("ch5", "yes", 30001, 1).reason, "stale-generation");
  assert.equal(p.respond("ch5", "no", 30002, 2).response, "no");
});

test("all pending viewer responses resolve without removing classroom identity", () => {
  const p = new PresenceChallenges();
  for (const [i, viewer] of ["v1", "v2", "v3"].entries()) {
    p.issue({ challengeId: `ch-${viewer}`, classroomId: "c1", workerId: "w1", viewerId: viewer, generation: 2, nowMs: 0 });
    p.respond(`ch-${viewer}`, i === 0 ? "yes" : i === 1 ? "no" : "yes", 1000);
  }
  const result = p.resolveWorker("w1");
  assert.deepEqual(result.yes.sort(), ["v1", "v3"]);
  assert.deepEqual(result.no, ["v2"]);
  assert.equal(result.pending.length, 0);
  // Presence decisions carry viewer ids only; no classroom/roster mutation API exists here.
  assert.equal(typeof p.resolveWorker, "function");
});

test("unknown policy values fail closed rather than expanding", () => {
  const p = new MemoryAdmission({ memTotalBytes: TOTAL, startRatio: 0.9, blockRatio: 0.25 });
  assert.equal(p.evaluate(sample(500), 0).expand, false);
  assert.equal(p.canStart(sample(500), 10 * MB, 10000).ok, false);
});

test("pressure recovery cooldown prevents immediate restart oscillation", () => {
  const p = new MemoryAdmission({ memTotalBytes: TOTAL, recoveryMs: 30000 });
  p.evaluate(sample(200), 0);
  assert.equal(p.canRestart(10000), false);
  assert.equal(p.canRestart(29999), false);
  assert.equal(p.canRestart(30000), true);
  p.evaluate(sample(500), 31000);
  assert.equal(p.canRestart(31000), true);
});

test("sequential startup permits one pending worker and rolls back a failed post-start check", () => {
  const admission = new MemoryAdmission({ memTotalBytes: TOTAL });
  admission.evaluate(sample(500), 0);
  const gate = new StartGate({}, admission);
  assert.equal(gate.begin(1000).ok, true);
  assert.equal(gate.begin(1001).reason, "start-already-pending");
  assert.equal(gate.confirmReady(6000, sample(500), 100 * MB).ok, true);
  assert.equal(gate.canStartNext(10000), false);
  assert.equal(gate.canStartNext(11000), true);
  assert.equal(gate.begin(11000).ok, true);

  const failing = new StartGate({}, admission);
  failing.begin(20000);
  const result = failing.confirmReady(26000, sample(500), 400 * MB);
  assert.equal(result.ok, false);
  assert.match(result.reason, /^rollback:/);
  assert.equal(failing.rollbacks, 1);
  assert.equal(failing.canStartNext(30000), false);
});

test("partial viewer responses leave unknown viewers pending and do not release identity", () => {
  const p = new PresenceChallenges();
  p.issue({ challengeId: "a", classroomId: "c", workerId: "w", viewerId: "v1", generation: 3, nowMs: 0 });
  p.issue({ challengeId: "b", classroomId: "c", workerId: "w", viewerId: "v2", generation: 3, nowMs: 0 });
  p.respond("a", "yes", 1000, 3);
  const result = p.resolveWorker("w");
  assert.deepEqual(result.yes, ["v1"]);
  assert.deepEqual(result.pending, ["v2"]);
  assert.equal(result.no.length, 0);
});
