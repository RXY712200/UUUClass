import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ProcessFanout } from "../src/s4_supervisor.mjs";

const hash = (n) => createHash("sha256").update(Buffer.from([n])).digest("hex");
const frame = (n) => ({ sequence: n, timestampUs: n * 100000, hash: hash(n), bytes: Buffer.from([n]), idr: n === 0 });

test("process workers isolate slow and crashed peers while hashes/order stay exact", async () => {
  const fanout = new ProcessFanout({ maxQueue: 10 });
  const healthy = fanout.add("healthy", "normal");
  const slow = fanout.add("slow", "slow");
  const crash = fanout.add("crash", "crash");
  try {
    await Promise.all([healthy.ready, slow.ready, crash.ready]);
    for (let i = 0; i < 5; i += 1) fanout.publish(frame(i));
    await fanout.settle();
    const status = fanout.status();
    const healthyStatus = status.find((s) => s.workerId === "healthy");
    assert.equal(healthyStatus.received, 5);
    assert.deepEqual(healthyStatus.hashes, [0, 1, 2, 3, 4].map((i) => ({ sequence: i, hash: hash(i) })));
    assert.equal(status.find((s) => s.workerId === "crash").state, "crashed");
    assert.equal(status.find((s) => s.workerId === "healthy").state, "ready");
  } finally {
    await fanout.close();
  }
});

test("manual stop is isolated from healthy worker", async () => {
  const fanout = new ProcessFanout({ maxQueue: 4 });
  const healthy = fanout.add("healthy", "normal");
  const stopped = fanout.add("stopped", "normal");
  try {
    await Promise.all([healthy.ready, stopped.ready]);
    stopped.child.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 100));
    const result = fanout.publish(frame(9));
    assert.equal(result.find((r) => r.workerId === "healthy").accepted, true);
    assert.equal(result.find((r) => r.workerId === "stopped").accepted, false);
    await fanout.settle();
  } finally {
    await fanout.close();
  }
});
