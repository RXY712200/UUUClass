// Tiny process-isolated fanout supervisor for offline validation.
// One immutable frame source; each worker receives a copy over stdin and ACKs
// with the exact sequence/hash. Slow/crashed workers are isolated from healthy
// workers. No RTC SDK, network or general scheduler.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const FAKE_WORKER = fileURLToPath(new URL("../tests/fake-s4-worker.mjs", import.meta.url));

class Worker {
  constructor({ workerId, mode = "normal", maxQueue = 8 }) {
    this.workerId = workerId;
    this.mode = mode;
    this.maxQueue = maxQueue;
    this.queue = [];
    this.state = "starting";
    this.error = null;
    this.received = 0;
    this.hashes = [];
    this.dropped = 0;
    this.pendingAck = new Map();
    this.child = spawn(process.execPath, [FAKE_WORKER, mode], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child.stdout.setEncoding("utf8");
    this.child.stderr.setEncoding("utf8");
    this.lines = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    this.lines.on("line", (line) => {
      const msg = JSON.parse(line);
      if (msg.type === "ack") {
        const resolve = this.pendingAck.get(msg.sequence);
        if (resolve) {
          this.pendingAck.delete(msg.sequence);
          this.received += 1;
          this.hashes.push({ sequence: msg.sequence, hash: msg.hash });
          resolve(msg);
        }
      }
    });
    this.child.on("exit", (code, signal) => {
      this.state = code === 0 ? "stopped" : "crashed";
      this.error = signal || `exit-${code}`;
      for (const resolve of this.pendingAck.values()) resolve(null);
      this.pendingAck.clear();
    });
    this.child.on("error", (err) => {
      this.state = "crashed";
      this.error = err.message;
    });
    this.ready = new Promise((resolve) => {
      const began = Date.now();
      const timer = setInterval(() => {
        if (this.state === "starting") this.state = "ready";
        if (this.state === "ready" || this.state === "crashed") {
          clearInterval(timer);
          resolve(this.state === "ready");
        } else if (Date.now() - began > 3000) {
          clearInterval(timer);
          this.state = "crashed";
          this.error = "worker-ready-timeout";
          resolve(false);
        }
      }, 10);
    });
  }

  send(frame) {
    if (this.state !== "ready") return { workerId: this.workerId, accepted: false, state: this.state };
    if (this.queue.length >= this.maxQueue) {
      this.dropped += 1;
      return { workerId: this.workerId, accepted: false, state: "queue-full" };
    }
    const copy = {
      sequence: frame.sequence,
      timestampUs: frame.timestampUs,
      hash: frame.hash,
      bytes: Buffer.from(frame.bytes).toString("base64"),
      idr: Boolean(frame.idr),
    };
    const ack = new Promise((resolve) => this.pendingAck.set(frame.sequence, resolve));
    this.child.stdin.write(JSON.stringify(copy) + "\n");
    this.queue.push({ sequence: frame.sequence, ack });
    this._drain();
    return { workerId: this.workerId, accepted: true, state: "queued" };
  }

  _drain() {
    while (this.queue.length) {
      const entry = this.queue[0];
      if (!this.pendingAck.has(entry.sequence)) {
        this.queue.shift();
        continue;
      }
      // ACK resolution is asynchronous; release the queue slot when resolved.
      entry.ack.then(() => {
        if (this.queue[0] === entry) this.queue.shift();
      });
      break;
    }
  }

  async settle() {
    while (this.queue.length) {
      await this.queue[0].ack;
      if (this.queue[0]) this.queue.shift();
    }
  }

  stop() {
    if (this.child.exitCode === null) this.child.kill("SIGTERM");
  }
}

export class ProcessFanout {
  constructor({ maxQueue = 8 } = {}) {
    this.workers = new Map();
    this.maxQueue = maxQueue;
  }

  add(workerId, mode = "normal") {
    const worker = new Worker({ workerId, mode, maxQueue: this.maxQueue });
    this.workers.set(workerId, worker);
    return worker;
  }

  publish(frame) {
    return [...this.workers.values()].map((worker) => worker.send(frame));
  }

  async settle() {
    await Promise.all([...this.workers.values()].map((w) => w.settle()));
  }

  async close() {
    await this.settle();
    for (const worker of this.workers.values()) worker.stop();
  }

  status() {
    return [...this.workers.values()].map((w) => ({
      workerId: w.workerId, state: w.state, received: w.received, hashes: w.hashes, dropped: w.dropped, error: w.error,
    }));
  }
}
