import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Fanout } from "../src/s4_fanout.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (n) => createHash("sha256").update(Buffer.from([n])).digest("hex");
const frame = (n) => ({ sequence: n, timestampUs: n * 100000, hash: hash(n), bytes: Buffer.from([n]), idr: n === 0 });

test("two destinations receive identical immutable payloads in order", async () => {
  const fanout = new Fanout({ maxQueueFrames: 10 });
  const a = [];
  const b = [];
  fanout.addDestination("worker-a", async (f) => a.push({ seq: f.sequence, hash: f.hash, byte: f.bytes[0] }));
  fanout.addDestination("worker-b", async (f) => b.push({ seq: f.sequence, hash: f.hash, byte: f.bytes[0] }));
  for (let i = 0; i < 8; i += 1) await fanout.publish(frame(i));
  await fanout.settle();
  assert.deepEqual(a.map((x) => x.seq), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(b.map((x) => x.seq), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(a, b);
  assert.equal(a[5].hash, hash(5));
  await fanout.close();
});

test("slow destination does not block healthy destination or source", async () => {
  const fanout = new Fanout({ maxQueueFrames: 20 });
  const healthy = [];
  let slowStarted = false;
  fanout.addDestination("healthy", async (f) => healthy.push(f.sequence));
  fanout.addDestination("slow", async (f) => {
    slowStarted = true;
    await sleep(20);
  });
  const start = Date.now();
  for (let i = 0; i < 5; i += 1) await fanout.publish(frame(i));
  const publishElapsed = Date.now() - start;
  assert.ok(publishElapsed < 15, `publish blocked for ${publishElapsed}ms`);
  await fanout.settle();
  assert.equal(healthy.length, 5);
  assert.equal(slowStarted, true);
});

test("crashed destination is isolated and remains failed", async () => {
  const fanout = new Fanout({ maxQueueFrames: 10 });
  const healthy = [];
  const crashed = [];
  fanout.addDestination("healthy", async (f) => healthy.push(f.sequence));
  fanout.addDestination("crashed", async (f) => {
    crashed.push(f.sequence);
    if (f.sequence === 2) throw new Error("worker crash");
  });
  for (let i = 0; i < 5; i += 1) await fanout.publish(frame(i));
  await fanout.settle();
  assert.deepEqual(healthy, [0, 1, 2, 3, 4]);
  assert.deepEqual(crashed, [0, 1, 2]);
  const status = fanout.status();
  assert.equal(status.find((s) => s.workerId === "crashed").state, "crashed");
  assert.equal(status.find((s) => s.workerId === "healthy").received, 5);
});

test("stopped destination accepts no new frames while healthy continues", async () => {
  const fanout = new Fanout({ maxQueueFrames: 10 });
  const healthy = [];
  fanout.addDestination("healthy", async (f) => healthy.push(f.sequence));
  const stopped = fanout.addDestination("stopped", async () => {});
  stopped.stop("manual");
  const result = await fanout.publish(frame(1));
  assert.equal(result.find((r) => r.workerId === "stopped").accepted, false);
  await fanout.settle();
  assert.deepEqual(healthy, [1]);
});

test("bounded queue drops without corrupting healthy destination hashes", async () => {
  const fanout = new Fanout({ maxQueueFrames: 2 });
  const healthy = [];
  fanout.addDestination("healthy", async (f) => healthy.push({ seq: f.sequence, hash: f.hash }));
  fanout.addDestination("slow", async () => sleep(200), { maxQueueFrames: 2 });
  for (let i = 0; i < 5; i += 1) await fanout.publish(frame(i));
  await fanout.settle();
  assert.equal(healthy.length, 5);
  assert.deepEqual(healthy.map((x) => x.hash), [0, 1, 2, 3, 4].map(hash));
  const slow = fanout.status().find((s) => s.workerId === "slow");
  assert.ok(slow.dropped > 0);
  assert.ok(slow.queued <= 2);
});

test("close drains and stops all destinations", async () => {
  const fanout = new Fanout({ maxQueueFrames: 10 });
  const values = [];
  fanout.addDestination("a", async (f) => values.push(f.sequence));
  fanout.addDestination("b", async (f) => values.push(f.sequence));
  await fanout.publish(frame(0));
  await fanout.close();
  assert.equal(values.length, 2);
  assert.ok(fanout.status().every((s) => s.state === "stopped"));
});
