// Lightweight two-destination fanout core for offline validation.
// One immutable access-unit source; bounded per-destination queues; per-worker
// failure isolation. No RTC SDK, no network, no general scheduling framework.

export class Destination {
  constructor({ workerId, sink, maxQueueFrames = 45 }) {
    if (!workerId || typeof sink !== "function") throw new TypeError("workerId and sink required");
    this.workerId = workerId;
    this.sink = sink;
    this.maxQueueFrames = maxQueueFrames;
    this.queue = [];
    this.state = "ready"; // ready | stopped | crashed | draining
    this.received = 0;
    this.dropped = 0;
    this.lastSequence = null;
    this.lastHash = null;
    this.error = null;
    this.chain = Promise.resolve();
  }

  stop(reason = "manual") {
    if (this.state !== "stopped" && this.state !== "crashed") this.state = "stopped";
    this.error = reason;
  }

  crash(reason = "worker-exit") {
    this.state = "crashed";
    this.error = reason;
  }

  enqueue(item) {
    if (this.state !== "ready") return false;
    if (this.queue.length >= this.maxQueueFrames) {
      this.dropped += 1;
      return false;
    }
    this.queue.push(item);
    return true;
  }

  async drain() {
    if (this.state !== "ready") return;
    this.chain = this.chain.then(async () => {
      while (this.queue.length && this.state === "ready") {
        const item = this.queue.shift();
        try {
          await this.sink(item);
          this.received += 1;
          this.lastSequence = item.sequence;
          this.lastHash = item.hash;
        } catch (err) {
          this.state = "crashed";
          this.error = err.message;
          break;
        }
      }
    });
    return this.chain;
  }
}

export class Fanout {
  constructor({ maxQueueFrames = 45 } = {}) {
    this.maxQueueFrames = maxQueueFrames;
    this.destinations = new Map();
    this.sourceSequence = 0;
  }

  addDestination(workerId, sink, options = {}) {
    if (this.destinations.has(workerId)) throw new Error("duplicate worker");
    const destination = new Destination({
      workerId, sink, maxQueueFrames: options.maxQueueFrames ?? this.maxQueueFrames,
    });
    this.destinations.set(workerId, destination);
    return destination;
  }

  async publish(frame) {
    if (!frame || !Number.isFinite(frame.sequence) || !frame.hash || !frame.bytes) {
      throw new TypeError("immutable frame requires sequence, hash and bytes");
    }
    this.sourceSequence = frame.sequence;
    const snapshot = {
      sequence: frame.sequence,
      timestampUs: frame.timestampUs,
      hash: frame.hash,
      bytes: Buffer.from(frame.bytes),
      idr: Boolean(frame.idr),
    };
    const results = [];
    for (const destination of this.destinations.values()) {
      results.push({ workerId: destination.workerId, accepted: destination.enqueue(snapshot) });
      // Delivery is per-destination; a slow/crashed sink must not block the
      // source or another healthy destination.
      destination.drain().catch(() => {});
    }
    return results;
  }

  async settle() {
    await Promise.all([...this.destinations.values()].map((d) => d.chain.catch(() => {})));
  }

  status() {
    return [...this.destinations.values()].map((d) => ({
      workerId: d.workerId,
      state: d.state,
      received: d.received,
      dropped: d.dropped,
      queued: d.queue.length,
      lastSequence: d.lastSequence,
      lastHash: d.lastHash,
      error: d.error,
    }));
  }

  async close() {
    await this.settle();
    for (const destination of this.destinations.values()) destination.stop("closed");
  }
}
