import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {LinuxMediaAgent} from '../linux-agent.mjs';
import {LiveGrantAuthority} from '../live-grants.mjs';
import {schedulerAllowance} from '../s5-allowance.mjs';

test('real JS grant -> agent private command -> Python dispatch/scheduler/SQLite; no second charge or refund',{timeout:10000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'uuu-s5-ledger-'));
  const child=spawn(process.env.UUU_TEST_PYTHON||'python',['-u',fileURLToPath(new URL('../../../modules/server-media/tests/s5_grant_fixture.py',import.meta.url)),join(dir,'ledger')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const exited=once(child,'close');let errors='';child.stderr.on('data',b=>{errors+=b.toString();});
  t.after(async()=>{child.stdin.end();const deadline=setTimeout(()=>child.kill(),3000);try{await exited;}finally{clearTimeout(deadline);rmSync(dir,{recursive:true,force:true});}});
  const agent=new LinuxMediaAgent({mode:'no-room'});agent.process=child;agent.pending=new Map();
  let readyResolve;const ready=new Promise(resolve=>{readyResolve=resolve;});let buffer='';
  child.stdout.on('data',b=>{buffer+=b;let index;while((index=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,index);buffer=buffer.slice(index+1);const e=JSON.parse(line);if(e.event==='fixtureReady')readyResolve(e);else agent.event(e);}});
  const context=await Promise.race([ready,exited.then(()=>{throw Error('Fixture failed: '+errors);})]);assert.equal(context.fixtureOnly,true);
  const before=(await agent.command({op:'inspect'})).result;
  const authority=new LiveGrantAuthority({now:()=>context.now,profile:{mode:'synthetic-fixture',ownerApproved:true,providerContractApproved:true,accountPolicyApproved:true,assetRightsApproved:true,approvalId:'OFFLINE'},allowance:agent.allowance(),provider:{kind:'synthetic-fixture',async issue(r){return {appId:r.appId,roomId:'synthetic',userId:'synthetic',streamId:'synthetic',publisherUserId:'publisher-user',token:'NOT-A-VALID-RTC-TOKEN',expiresAtMs:r.expiresAtMs,privileges:['subscribe']};},async retire(r){return {operationId:r.operationId,confirmed:true,reentryBlockedUntilMs:r.banUntilMs};}}});
  const grant=await authority.issue({binding:context.binding,role:'viewer',workerId:context.worker,classroomActive:true,broadcastActive:true,teacherApproved:true,authorityUntilMs:context.now+60000,isCurrent:()=>true});
  const during=(await agent.command({op:'inspect'})).result;assert.equal(during.charges,before.charges);assert.equal(during.remaining,before.remaining);
  assert.deepEqual(await authority.retire(grant.id,context.binding,{localStopped:true}),{confirmed:true,accessRevoked:true});
  const after=(await agent.command({op:'inspect'})).result;assert.equal(after.remaining,before.remaining);assert.deepEqual(after.grants,[[grant.id,'retired']]);
  console.log('S5_DURABLE_SEAM '+JSON.stringify({fixtureOnly:true,actualPythonSQLite:true,actualAgentPrivateCommand:true,nativeControl:'synthetic',before,during,after,rtcJoined:false}));
});
test('allowance ACK uncertainty and missing retirement proof fail closed',async()=>{
  const refused=schedulerAllowance(async()=>({ok:false}));await assert.rejects(refused.reserve({}));await assert.rejects(refused.uncertain('x'));
  assert.throws(()=>refused.settle('x',{operationId:'other',confirmedRetirement:true}));
});
test('agent startup failure clears leases/pending work and cannot renew dead controller',async()=>{
  let process;
  const agent=new LinuxMediaAgent({mode:'no-room',controllerConfig:'synthetic'},{spawnProcess:()=>{
    process=new EventEmitter();process.stdin=new PassThrough();process.stdout=new PassThrough();process.stderr=new PassThrough();process.kill=()=>{};
    queueMicrotask(()=>process.emit('close',7));return process;
  }});
  const body={classroom:'c',broadcast:'b',broadcastGeneration:1,mode:'no-room',leaseMs:6000};
  await assert.rejects(agent.handle({request:'start',op:'start',body}),/ended/);assert.equal(agent.process,null);assert.equal(agent.stopped,true);assert.equal(agent.pending.size,0);
  await assert.rejects(agent.handle({request:'renew',op:'renew',body}),/Retired/);
  await assert.rejects(agent.handle({request:'invalid',op:'start',body:{...body,broadcast:'new',leaseMs:NaN}}));
});


test('actual JS grant -> Python scheduler/SQLite claimed renewal allocates a new charge',{timeout:15000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'uuu-s5-renew-'));
  const child=spawn(process.env.UUU_TEST_PYTHON||'python',['-u',fileURLToPath(new URL('../../../modules/server-media/tests/s5_grant_fixture.py',import.meta.url)),join(dir,'ledger')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const exited=once(child,'close');let errors='';child.stderr.on('data',b=>{errors+=b.toString();});
  t.after(async()=>{child.stdin.end();const deadline=setTimeout(()=>child.kill(),3000);try{await exited;}finally{clearTimeout(deadline);rmSync(dir,{recursive:true,force:true});}});
  const agent=new LinuxMediaAgent({mode:'no-room'});agent.process=child;agent.pending=new Map();
  let readyResolve;const ready=new Promise(resolve=>{readyResolve=resolve;});let buffer='';
  child.stdout.on('data',b=>{buffer+=b;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);const e=JSON.parse(line);if(e.event==='fixtureReady')readyResolve(e);else agent.event(e);}});
  const context=await Promise.race([ready,exited.then(()=>{throw Error('Fixture failed: '+errors);})]);
  const issued=[];
  const provider={kind:'synthetic-fixture',async issue(request){const userId='u'+issued.length;issued.push(userId);return {appId:request.appId,roomId:'synthetic',userId,streamId:'publisher-stream',publisherUserId:'publisher-user',token:'NOT-A-VALID-RTC-TOKEN',expiresAtMs:request.expiresAtMs,privileges:request.role==='viewer'?['subscribe']:['publish']};},async retire(request){return {operationId:request.operationId,confirmed:true,reentryBlockedUntilMs:request.banUntilMs};}};
  const authority=new LiveGrantAuthority({now:()=>context.now,profile:{mode:'synthetic-fixture',ownerApproved:true,providerContractApproved:true,accountPolicyApproved:true,assetRightsApproved:true,approvalId:'OFFLINE'},allowance:agent.allowance(),provider});
  const ctx={binding:context.binding,role:'viewer',workerId:context.worker,classroomActive:true,broadcastActive:true,teacherApproved:true,authorityUntilMs:context.now+60000,isCurrent:()=>true};
  const first=await authority.issue(ctx);
  authority.claim(first,context.binding,'viewer');
  assert.deepEqual(await authority.retire(first.id,context.binding,{localStopped:true}),{confirmed:true,accessRevoked:true});
  const second=await authority.issue({...ctx,renewal:true});
  assert.notEqual(second.id,first.id);
  assert.notEqual(second.rtc.userId,first.rtc.userId);
  const state=(await agent.command({op:'inspect'})).result;
  assert.equal(state.grants.filter(g=>g[1]==='retired').length>=1,true);
  assert.equal(state.grants.filter(g=>g[1]==='reserved').length>=1,true);
  assert.ok(state.charges>=2);
  console.log('S5_RENEWAL '+JSON.stringify({fixtureOnly:true,actualPythonScheduler:true,actualSQLite:true,first:first.id,second:second.id,charges:state.charges,rtcJoined:false}));
});



test('formal 15-slot real Scheduler/SQLite actual demand->ready->assignment->grant->renew->stop',{timeout:15000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'uuu-s5-formal-'));
  const child=spawn(process.env.UUU_TEST_PYTHON||'python',['-u',fileURLToPath(new URL('../../../modules/server-media/tests/s5_formal_fixture.py',import.meta.url)),join(dir,'ledger')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const exited=once(child,'close');let errors='';child.stderr.on('data',b=>{errors+=b.toString();});
  t.after(async()=>{child.stdin.end();const d=setTimeout(()=>child.kill(),3000);try{await exited;}finally{clearTimeout(d);rmSync(dir,{recursive:true,force:true});}});
  const agent=new LinuxMediaAgent({mode:'no-room'});agent.process=child;agent.pending=new Map();
  let readyResolve;const ready=new Promise(r=>{readyResolve=r;});let buffer='';
  child.stdout.on('data',b=>{buffer+=b;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);const e=JSON.parse(line);if(e.event==='fixtureReady')readyResolve(e);else agent.event(e);}});
  const context=await Promise.race([ready,exited.then(()=>{throw Error('Formal fixture failed: '+errors);})]);
  assert.equal(context.workers,1);
  assert.equal(context.appId,"app-01");
  assert.ok(context.reservation);
  let now=context.now;const issued=[];
  const provider={kind:'synthetic-fixture',async issue(r){const u='formal-u'+issued.length;issued.push(u);return {appId:r.appId,roomId:'synthetic',userId:u,streamId:'publisher-stream',publisherUserId:'publisher-user',token:'NOT-A-VALID-RTC-TOKEN',expiresAtMs:r.expiresAtMs,privileges:r.role==='viewer'?['subscribe']:['publish']};},async retire(r){return {operationId:r.operationId,confirmed:true,reentryBlockedUntilMs:r.banUntilMs};}};
  const authority=new LiveGrantAuthority({now:()=>now,profile:{mode:'synthetic-fixture',ownerApproved:true,providerContractApproved:true,accountPolicyApproved:true,assetRightsApproved:true,approvalId:'OFFLINE'},allowance:agent.allowance(),provider,capMs:300000});
  const ctx=()=>({binding:{...context.binding},role:'viewer',workerId:context.worker,classroomActive:true,broadcastActive:true,teacherApproved:true,authorityUntilMs:now+240000,isCurrent:()=>true});
  const first=await authority.issue(ctx());
  assert.ok(first.expiresAtMs-now>120000,'normal-duration grant exceeds the 6s heartbeat');
  authority.claim(first,context.binding,'viewer');assert.deepEqual(await authority.retire(first.id,context.binding,{localStopped:true}),{confirmed:true,accessRevoked:true});
  now=(await agent.command({op:'advance',ms:1000})).result.now;
  const second=await authority.issue({...ctx(),renewal:true});
  assert.notEqual(second.id,first.id);assert.notEqual(second.rtc.userId,first.rtc.userId);
  const state=(await agent.command({op:'inspect'})).result;
  assert.equal(state.charges>=2,true);assert.equal(state.grants.filter(g=>g[1]==='retired').length>=1,true);assert.equal(state.grants.filter(g=>g[1]==='reserved').length>=1,true);
  const stopped=(await agent.command({op:'stop'})).result;assert.equal(stopped.workers,0);
  console.log('S5_FORMAL15 '+JSON.stringify({fixtureOnly:true,actualSchedulerDemand:true,actualWorkerReady:true,actualAssignment:true,actualReservation:true,actualSQLite:true,advancingClock:true,grantMs:first.expiresAtMs-now,charges:state.charges,rtcJoined:false}));
});
