// Lightweight S.4 offline control primitives.
// Memory is the only runtime resource-pressure signal. CPU/network/queue
// observations are evidence, not admission inputs. No general scheduler.

export const DEFAULT_POLICY = Object.freeze({
  memTotalBytes: 0,
  startRatio: 0.35,
  blockRatio: 0.25,
  emergencyRatio: 0.15,
  absoluteFloorBytes: 200 * 1024 * 1024,
  reserveRatio: 0.10,
  sampleMs: 1000,
  healthyMs: 5000,
  postReadyMs: 5000,
  recoveryMs: 30000,
  idleMs: 30000,
  pressureReclaimMs: 10000,
  challengeMs: 10000,
});

function ratio(availableBytes, totalBytes) {
  if (!Number.isFinite(availableBytes) || !Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  return availableBytes / totalBytes;
}

export class MemoryAdmission {
  constructor(policy = {}) {
    this.policy = { ...DEFAULT_POLICY, ...policy };
    this.lastValidAt = null;
    this.pressureSince = null;
    this.healthySince = null;
    this.lastState = "unknown";
  }

  reserveBytes(totalBytes = this.policy.memTotalBytes) {
    const proportional = Math.ceil(totalBytes * this.policy.reserveRatio);
    return Math.max(this.policy.absoluteFloorBytes, proportional);
  }

  evaluate(sample, nowMs) {
    if (!sample || !sample.valid || !Number.isFinite(sample.availableBytes) ||
        !Number.isFinite(sample.totalBytes) || sample.totalBytes <= 0 ||
        sample.availableBytes < 0 || sample.availableBytes > sample.totalBytes) {
      this.lastState = "unknown";
      this.healthySince = null;
      return { expand: false, reclaim: false, emergency: false, state: "unknown", reason: "invalid-or-missing-telemetry" };
    }
    const availableRatio = ratio(sample.availableBytes, sample.totalBytes);
    const atFloor = sample.availableBytes < this.policy.absoluteFloorBytes;
    let state;
    let expand = false;
    let reclaim = false;
    let emergency = false;
    if (atFloor || availableRatio < this.policy.emergencyRatio) {
      state = "emergency"; emergency = true; reclaim = true;
      this.healthySince = null;
    } else if (availableRatio < this.policy.blockRatio) {
      state = "pressure"; this.healthySince = null;
    } else if (availableRatio <= this.policy.startRatio) {
      state = "maintain"; this.healthySince = null;
    } else {
      state = "healthy";
      if (this.healthySince === null) this.healthySince = nowMs;
      // Sustained healthy window is required; a single spike is not expansion approval.
      expand = nowMs - this.healthySince >= this.policy.healthyMs;
    }
    if (state === "pressure" || state === "emergency") {
      if (this.pressureSince === null) this.pressureSince = nowMs;
    } else {
      this.pressureSince = null;
    }
    if (state === "pressure" && this.pressureSince !== null &&
        nowMs - this.pressureSince >= this.policy.pressureReclaimMs) {
      reclaim = true;
    }
    this.lastState = state;
    return { expand, reclaim, emergency, state, availableRatio, atFloor, reason: state };
  }

  // A new worker is only admissible if its projected post-start memory remains
  // above the active reserve and the projected ratio is still above the block
  // threshold. Unknown estimates fail closed.
  canStart(sample, estimateBytes, nowMs) {
    if (!Number.isFinite(estimateBytes) || estimateBytes <= 0) {
      return { ok: false, reason: "missing-start-estimate" };
    }
    const state = this.evaluate(sample, nowMs);
    if (!state.expand) return { ok: false, reason: state.reason };
    const projected = sample.availableBytes - estimateBytes;
    if (projected < this.reserveBytes(sample.totalBytes)) return { ok: false, reason: "projected-below-reserve" };
    const projectedRatio = ratio(projected, sample.totalBytes);
    if (projectedRatio === null || projectedRatio < this.policy.blockRatio) {
      return { ok: false, reason: "projected-below-block" };
    }
    return { ok: true, projectedBytes: projected };
  }

  canRestart(nowMs) {
    if (this.pressureSince === null) return true;
    return nowMs - this.pressureSince >= this.policy.recoveryMs;
  }
}

// Deterministic AppId choice. No randomness; ties use the stable app id.
export function selectNewAppId(candidates, nowMs) {
  const eligible = candidates
    .filter((c) => c && c.active && c.usedByRunningWorker !== true)
    .filter((c) => !c.hardBudgetReached)
    .filter((c) => c.stale !== true && c.allowanceVerified !== false)
    .filter((c) => Number.isFinite(c.remainingNormalized) && c.remainingNormalized > 0)
    .sort((a, b) => {
      if (b.remainingNormalized !== a.remainingNormalized) return b.remainingNormalized - a.remainingNormalized;
      return a.appId.localeCompare(b.appId);
    });
  return eligible.length ? { appId: eligible[0].appId, reason: "largest-normalized-remaining" } : { appId: null, reason: "no-eligible-app" };
}

export function selectRunningWorker(workers, nowMs) {
  const eligible = workers
    .filter((w) => w && w.state === "ready" && w.acceptsViewers !== false)
    .filter((w) => w.currentViewers < w.maxViewers)
    .filter((w) => w.stale !== true && w.allowanceVerified !== false && w.hardBudgetReached !== true)
    .filter((w) => Number.isFinite(w.remainingNormalized) && w.remainingNormalized > 0)
    .sort((a, b) => {
      if (b.remainingNormalized !== a.remainingNormalized) return b.remainingNormalized - a.remainingNormalized;
      return a.workerId.localeCompare(b.workerId);
    });
  return eligible.length ? { workerId: eligible[0].workerId, appId: eligible[0].appId } : null;
}

// Retirement priority: confirmed-empty, then fewest affected viewers, then the
// higher consumed fraction / smaller usable budget, then stable worker id.
export function selectRetiree(workers, nowMs, idleMs = DEFAULT_POLICY.idleMs) {
  const candidates = workers.filter((w) => w && (w.state === "ready" || w.state === "draining"));
  const empty = candidates
    .filter((w) => w.currentViewers === 0 && w.state === "ready" && Number.isFinite(w.idleSinceMs) && nowMs - w.idleSinceMs >= idleMs)
    .sort((a, b) => a.workerId.localeCompare(b.workerId));
  if (empty.length) return { workerId: empty[0].workerId, reason: "confirmed-empty-idle" };
  const occupied = candidates
    .filter((w) => w.currentViewers > 0)
    .sort((a, b) => {
      if (a.currentViewers !== b.currentViewers) return a.currentViewers - b.currentViewers;
      if (a.consumedFraction !== b.consumedFraction) return b.consumedFraction - a.consumedFraction;
      return a.workerId.localeCompare(b.workerId);
    });
  return occupied.length ? { workerId: occupied[0].workerId, reason: "least-disruptive" } : null;
}

// One pending start at a time. A failed post-start memory check rolls back that
// uncommitted worker; no second start is admitted until the observation window
// and recovery gate pass.
export class StartGate {
  constructor(policy = {}, admission = null) {
    this.policy = { ...DEFAULT_POLICY, ...policy };
    this.admission = admission;
    this.pending = null;
    this.readyAtMs = null;
    this.rollbacks = 0;
  }

  begin(nowMs) {
    if (this.pending) return { ok: false, reason: "start-already-pending" };
    if (this.readyAtMs !== null) {
      if (!this.canStartNext(nowMs)) return { ok: false, reason: "start-already-pending-or-ready" };
      this.readyAtMs = null;
    }
    this.pending = { startedAtMs: nowMs };
    return { ok: true };
  }

  confirmReady(nowMs, sample, estimateBytes) {
    if (!this.pending) return { ok: false, reason: "no-pending-start" };
    const admission = this.admission || new MemoryAdmission({ ...this.policy, memTotalBytes: sample?.totalBytes ?? 0 });
    const check = admission.canStart(sample, estimateBytes, nowMs);
    if (!check.ok) {
      this.pending = null;
      this.rollbacks += 1;
      return { ok: false, reason: `rollback:${check.reason}` };
    }
    this.pending = null;
    this.readyAtMs = nowMs;
    return { ok: true, projectedBytes: check.projectedBytes };
  }

  rollback() {
    if (!this.pending) return false;
    this.pending = null;
    this.rollbacks += 1;
    return true;
  }

  canStartNext(nowMs) {
    return this.readyAtMs !== null && nowMs - this.readyAtMs >= this.policy.postReadyMs;
  }
}

export class QuotaLedger {
  constructor({ allowanceSeconds, publisherOverheadSeconds = 0 } = {}) {
    this.allowanceSeconds = Number.isFinite(allowanceSeconds) ? allowanceSeconds : 0;
    this.publisherOverheadSeconds = publisherOverheadSeconds;
    this.consumedSeconds = 0;
    this.uncertainSeconds = 0;
    this.remoteVerified = false;
  }

  charge(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return false;
    this.consumedSeconds += seconds;
    return true;
  }

  chargeInterval(startMs, endMs, uncertain = false) {
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return false;
    const seconds = (endMs - startMs) / 1000;
    if (uncertain) {
      // Conservative accounting: uncertain disconnect interval is charged.
      this.uncertainSeconds += seconds;
      this.consumedSeconds += seconds;
    } else {
      this.consumedSeconds += seconds;
    }
    return true;
  }

  chargePublisher(seconds) {
    this.consumedSeconds += seconds + this.publisherOverheadSeconds;
  }

  remainingSeconds() {
    return Math.max(0, this.allowanceSeconds - this.consumedSeconds);
  }

  remainingNormalized() {
    if (this.allowanceSeconds <= 0) return 0;
    return this.remainingSeconds() / this.allowanceSeconds;
  }

  hardBudgetReached() {
    return this.consumedSeconds >= this.allowanceSeconds;
  }
}

const CHALLENGE_DEFAULT = "pending";
export class PresenceChallenges {
  constructor({ challengeMs = DEFAULT_POLICY.challengeMs } = {}) {
    this.challengeMs = challengeMs;
    this.challenges = new Map();
    this.outstandingByViewer = new Map();
  }

  issue({ challengeId, classroomId, workerId, viewerId, generation, nowMs, delivered = true }) {
    if (!challengeId || !viewerId || this.challenges.has(challengeId)) return { ok: false, reason: "duplicate-challenge" };
    if (this.outstandingByViewer.has(viewerId)) return { ok: false, reason: "viewer-already-challenged" };
    const challenge = {
      challengeId, classroomId, workerId, viewerId, generation,
      issuedAtMs: nowMs,
      deadlineMs: nowMs + this.challengeMs,
      delivered,
      response: CHALLENGE_DEFAULT,
      late: false,
    };
    this.challenges.set(challengeId, challenge);
    this.outstandingByViewer.set(viewerId, challengeId);
    return { ok: true, challengeId, deadlineMs: challenge.deadlineMs };
  }

  respond(challengeId, response, nowMs, currentGeneration = null) {
    const challenge = this.challenges.get(challengeId);
    if (!challenge) return { ok: false, reason: "unknown-challenge" };
    if (currentGeneration !== null && currentGeneration !== challenge.generation) {
      return { ok: false, reason: "stale-generation" };
    }
    if (challenge.response !== CHALLENGE_DEFAULT) {
      // Idempotent replay: return the first terminal response, never flip it.
      const late = challenge.late || (challenge.response === "timeout" && nowMs > challenge.deadlineMs);
      return { ok: true, challengeId, response: challenge.response, replayed: true, late };
    }
    if (!challenge.delivered) return { ok: false, reason: "undelivered" };
    if (nowMs > challenge.deadlineMs) {
      challenge.response = "timeout";
      challenge.late = true;
      this.outstandingByViewer.delete(challenge.viewerId);
      return { ok: true, challengeId, response: "timeout", late: true };
    }
    const normalized = response === "yes" ? "yes" : response === "no" ? "no" : null;
    if (!normalized) return { ok: false, reason: "invalid-response" };
    challenge.response = normalized;
    this.outstandingByViewer.delete(challenge.viewerId);
    return { ok: true, challengeId, response: normalized, replayed: false };
  }

  tick(nowMs) {
    const expired = [];
    for (const challenge of this.challenges.values()) {
      // An undelivered prompt is unknown, not a timeout/no. Leave it unknown.
      if (challenge.delivered && challenge.response === "pending" && nowMs > challenge.deadlineMs) {
        challenge.response = "timeout";
        challenge.late = false;
        this.outstandingByViewer.delete(challenge.viewerId);
        expired.push(challenge.challengeId);
      }
    }
    return expired;
  }

  resolveWorker(workerId) {
    const relevant = [...this.challenges.values()].filter((c) => c.workerId === workerId);
    return {
      yes: relevant.filter((c) => c.response === "yes").map((c) => c.viewerId),
      no: relevant.filter((c) => c.response === "no").map((c) => c.viewerId),
      timeout: relevant.filter((c) => c.response === "timeout").map((c) => c.viewerId),
      undelivered: relevant.filter((c) => !c.delivered).map((c) => c.viewerId),
      pending: relevant.filter((c) => c.response === "pending").map((c) => c.viewerId),
    };
  }
}

export function makeMemorySample({ totalBytes = 894 * 1024 * 1024, availableBytes, valid = true } = {}) {
  return { totalBytes, availableBytes, valid };
}
