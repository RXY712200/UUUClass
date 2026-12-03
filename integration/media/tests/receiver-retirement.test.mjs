import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {GrantedReceiver} from '../live-receiver.mjs';
test('a failed helper with actual confirmed local exit can retire and restart; unknown exit remains fenced',async()=>{
 const binding={classroomId:'c',sessionId:'s',participantId:'p',broadcastId:'b',broadcastGeneration:1,subscriptionGeneration:1,workerGeneration:1};
 let next=0,bridge,proofs=[];
 const port={ready:()=>true,acquire:async()=>({id:'g'+(++next),role:'viewer',fixture:true,binding,expiresAtMs:32000,stopAtMs:30000,rtc:{appId:'a',roomId:'r',userId:'u',publisherUserId:'t',streamId:'stream',token:'synthetic-only',maxSeconds:30}}),retire:async(id,b,proof)=>{proofs.push(proof.localStopped);return {confirmed:proof.localStopped};}};
 const factory=()=>{bridge=new EventEmitter();bridge.start=async()=>{};bridge.stop=async()=>{bridge.localStopConfirmed=true;throw Error('Original decoder error after actual process exit');};return bridge;};factory.syntheticOnly=true;
 const r=new GrantedReceiver({port,bridgeFactory:factory,sdkDirectory:'synthetic',approved:true,fixture:true,now:()=>1000});
 await r.start(binding);bridge.emit('fault',Error('Original decoder error'));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(r.grant,null);assert.equal(r.lastFailure,'Original decoder error');assert.deepEqual(proofs,[true]);
 await r.start(binding);assert.equal(next,2);bridge.stop=async()=>{bridge.localStopConfirmed=false;throw Error('Owned process did not exit');};
 await assert.rejects(r.stop(),/unconfirmed/);assert.equal(r.grant.id,'g2');assert.equal(r.localStopConfirmed,false);
 bridge.stop=async()=>{bridge.localStopConfirmed=true;};await r.stop();assert.equal(r.grant,null);
});

test('ordinary broadcast stop retains an unconfirmed grant for reconciliation before restart',async()=>{
 const {StudentMedia}=await import('../windows-host.mjs');let count=0,confirm=false;
 const binding={classroomId:'c',sessionId:'s',participantId:'p',broadcastId:'a',broadcastGeneration:1,subscriptionGeneration:1,workerGeneration:1};
 const factory=()=>{const b=new EventEmitter();b.start=async()=>{};b.stop=async()=>{};return b;};factory.syntheticOnly=true;
 const port={ready:()=>true,acquire:async b=>({id:'g'+(++count),role:'viewer',fixture:true,binding:b,expiresAtMs:32000,stopAtMs:30000,rtc:{appId:'a',roomId:'r',userId:'u',publisherUserId:'t',streamId:'stream',token:'synthetic-only',maxSeconds:30}}),retire:async()=>({confirmed:confirm})};
 const s=new StudentMedia({privateLive:{port,bridgeFactory:factory,sdkDirectory:'synthetic',approved:true,fixture:true,now:()=>1000}});
 await s.update({authenticated:true,assignment:{},mode:'formal',state:'ingress-ready',privateBinding:binding});
 await assert.rejects(s.update({authenticated:true,state:'stopped',mustStop:true}),/unconfirmed/);
 assert.equal(s.live.grant.id,'g1');assert.equal(s.live.localStopConfirmed,true);
 confirm=true;await s.update({authenticated:true,state:'stopped',mustStop:true});assert.equal(s.live.grant,null);
 await s.update({authenticated:true,assignment:{},mode:'formal',state:'ingress-ready',privateBinding:{...binding,broadcastId:'b',broadcastGeneration:2}});assert.equal(count,2);await s.stop();
});
