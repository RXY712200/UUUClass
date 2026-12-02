import assert from "node:assert/strict";
import { test } from "node:test";
import { LinuxMediaAgent } from "../linux-agent.mjs";

test("authenticated renewals retain one receipt and reject stale requests", async () => {
  const scope = { classroom: "test-class", broadcast: "test-broadcast", broadcastGeneration: 1 };
  const agent = new LinuxMediaAgent({}, { now: () => 100 });
  agent.scope = scope;
  for (let renewSequence = 1; renewSequence <= 5000; renewSequence++) {
    const request = { request: String(renewSequence), op: "renew", body: { ...scope, renewSequence } };
    const receipt = await agent.handle(request);
    assert.equal(receipt.ok, true);
    assert.equal(await agent.handle(request), receipt);
  }
  assert.equal(agent.receipts.size, 0);
  assert.equal(agent.renewReceipt.sequence, 5000);
  await assert.rejects(agent.handle({ request: "2", op: "renew", body: { ...scope, renewSequence: 2 } }), /Stale/);
  await assert.rejects(agent.handle({ request: "5001", op: "renew", body: { ...scope, broadcastGeneration: 2, renewSequence: 5001 } }), /Retired/);
});
