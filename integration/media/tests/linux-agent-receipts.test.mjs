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

test("expired completed frames are pruned while critical stop keeps reserved capacity",async()=>{
 const agent=new LinuxMediaAgent({});agent.execute=async()=>({ok:true});
 const now=Date.now();for(let i=0;i<3968;i++)await agent.handle({request:String(i),op:'command',body:{op:'demand'},expiresAt:now+1000});
 await assert.rejects(agent.handle({request:'overflow',op:'command',body:{op:'demand'},expiresAt:now+1000}),/bound/);
 assert.equal((await agent.handle({request:'stop',op:'stop',body:{},expiresAt:now+1000})).ok,true);
 for(const entry of agent.receipts.values())entry.expiresAt=now-1;
 await agent.handle({request:'new',op:'command',body:{},expiresAt:Date.now()+1000});assert.equal(agent.receipts.size,1);
 await assert.rejects(agent.handle({request:'0',op:'command',body:{},expiresAt:now-1}),/expired/);
});
test("cleanup ACK does not discard pending app proof; later positive reuse does",async()=>{
 const agent=new LinuxMediaAgent({});agent.process={};agent.workers=new Set();agent.previousCleanup={scope:{broadcast:'old'},apps:['a']};
 agent.command=async()=>({ok:true,result:{reusable:false}});await agent.reclaimResources();assert.deepEqual(agent.previousCleanup.apps,['a']);
 agent.command=async()=>({ok:true,result:{reusable:true}});await agent.reclaimResources();assert.equal(agent.previousCleanup,null);
});

test("full receipt table cannot prevent exact-scope safety cleanup",async()=>{
 const agent=new LinuxMediaAgent({});agent.execute=async q=>({ok:q.op==='stop'});
 for(let i=0;i<4096;i++)agent.receipts.set(String(i),{canonical:'existing',done:false,task:Promise.resolve({ok:true})});
 assert.equal((await agent.handle({request:'terminal-stop',op:'stop',body:{}})).ok,true);
 assert.equal(agent.receipts.size,4096);
 await assert.rejects(agent.handle({request:'0',op:'stop',body:{}}),/conflict/);
});
