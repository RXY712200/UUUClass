import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {LiveGrantAuthority,receiverGrant} from '../live-grants.mjs';
import {GrantedReceiver,privateGrantPort} from '../live-receiver.mjs';
import {StudentMedia} from '../windows-host.mjs';

const binding={classroomId:'class',sessionId:'session',participantId:'opaque-uuid',broadcastId:'broadcast',broadcastGeneration:1,subscriptionGeneration:2,workerGeneration:3};
function fixture(overrides={}){
  let time=100000,current=true;const calls=[];
  const profile={mode:'synthetic-fixture',ownerApproved:true,providerContractApproved:true,accountPolicyApproved:true,assetRightsApproved:true,approvalId:'OFFLINE-ONLY'};
  const allowance={async reserve(r){calls.push(['reserve',r]);return {...r,id:'reservation',appId:'synthetic-app',approved:true,uncertain:false};},async uncertain(id){calls.push(['uncertain',id]);},async settle(id){calls.push(['settle',id]);}};
  const provider={kind:'synthetic-fixture',async issue(r){calls.push(['issue',r]);return {appId:r.appId,roomId:'synthetic-room',userId:'synthetic-user',streamId:'synthetic-stream',publisherUserId:'synthetic-publisher',token:'NOT-A-VALID-RTC-TOKEN',expiresAtMs:r.expiresAtMs,privileges:r.role==='viewer'?['subscribe']:['publish']};},async retire(r){calls.push(['retire',r]);return {operationId:r.operationId,confirmed:true,reentryBlockedUntilMs:r.banUntilMs};}};
  Object.assign(provider,overrides.provider);Object.assign(allowance,overrides.allowance);Object.assign(profile,overrides.profile);
  const authority=new LiveGrantAuthority({profile,provider,allowance,now:()=>time});
  const context=()=>({binding:{...binding},role:'viewer',workerId:'worker',classroomActive:true,broadcastActive:true,teacherApproved:true,authorityUntilMs:time+60000,isCurrent:()=>current});
  const port=privateGrantPort(authority,context);
  const bridges=[];
  const bridgeFactory=()=>{const bridge=new EventEmitter();bridge.start=async options=>{bridge.options=options;calls.push(['start']);bridge.emit('nativeState',{code:1});};bridge.stop=async()=>{calls.push(['stop']);};bridges.push(bridge);return bridge;};
  bridgeFactory.syntheticOnly=true;
  const receiver=new GrantedReceiver({port,bridgeFactory,sdkDirectory:'NONEXISTENT-SYNTHETIC-SDK',approved:true,fixture:true,now:()=>time});
  return {authority,context,port,calls,bridges,receiver,bridgeFactory,setTime:v=>{time=v;},setCurrent:v=>{current=v;}};
}

test('default and incomplete account/provider configuration remain disabled',async()=>{
  assert.equal(new LiveGrantAuthority().readiness().ready,false);
  for(const flag of ['ownerApproved','providerContractApproved','accountPolicyApproved','assetRightsApproved']){
    const f=fixture({profile:{[flag]:false}});assert.equal(f.authority.readiness().ready,false);await assert.rejects(f.port.acquire(binding));assert.equal(f.calls.length,0);
  }
  const r=new GrantedReceiver();await assert.rejects(r.start(binding),/unavailable/);
});
test('private authenticated grant drives actual B start options; readiness is not playback',async()=>{
  const f=fixture();await f.receiver.start(binding);
  assert.equal(f.receiver.status,'helper-ready');
  assert.deepEqual(f.bridges[0].options,{mode:'sdk',allowRoomJoin:true,sdkDirectory:'NONEXISTENT-SYNTHETIC-SDK',sessionConfig:{appId:'synthetic-app',roomId:'synthetic-room',userId:'synthetic-user',streamId:'synthetic-stream',publisherUserId:'synthetic-publisher',token:'NOT-A-VALID-RTC-TOKEN',maxSeconds:55}});
  f.bridges[0].emit('nativeState',{code:101});assert.equal(f.receiver.status,'room-joined');
  f.bridges[0].emit('nativeStream',{active:true});assert.equal(f.receiver.status,'stream-bound');
  f.bridges[0].emit('presented');assert.equal(f.receiver.status,'playing-synthetic');
  await f.receiver.stop();assert.equal(f.receiver.status,'stopped');
  assert.deepEqual(f.calls.map(c=>c[0]),['reserve','issue','start','stop','retire','settle']);
  const reservation=f.calls[0][1];
  assert.equal(reservation.fromMs,99000);
  assert.equal(reservation.coverageUntilMs,200000);
  assert.equal(reservation.participantSeconds,101);
  const issued=f.calls.find(c=>c[0]==='issue')[1];
  assert.equal(issued.expiresAtMs,160000);
  const retirement=f.calls.find(c=>c[0]==='retire')[1];assert.equal(retirement.providerIdentity.userId,'synthetic-user');assert.equal(JSON.stringify(retirement).includes('NOT-A-VALID'),false);
});
test('claimed grant uses stored metadata, rejects replay, wrong scope and expired grant',async()=>{
  const f=fixture(),g=await f.authority.issue(f.context());
  assert.throws(()=>f.authority.claim(g,{...binding,sessionId:'other'},'viewer'));
  assert.throws(()=>f.authority.claim(g,binding,'publisher'));
  const claimed=f.authority.claim({...g,fixture:false,rtc:{}},binding,'viewer');assert.equal(claimed.fixture,true);assert.equal(claimed.rtc.token,'NOT-A-VALID-RTC-TOKEN');
  assert.throws(()=>f.authority.claim(g,binding,'viewer'));assert.throws(()=>receiverGrant(g,{...binding,subscriptionGeneration:4},100000));
  f.setTime(g.stopAtMs);assert.throws(()=>receiverGrant(g,binding,g.stopAtMs));
  await f.authority.retire(g.id,binding,{localStopped:true});assert.throws(()=>f.authority.claim(g,binding,'viewer'));
});
test('uncertain allowance blocks issuance before token creation',async()=>{
  const f=fixture({allowance:{async reserve(){return {id:'unknown',uncertain:true};}}});
  await assert.rejects(f.port.acquire(binding));assert.equal(f.calls.some(c=>c[0]==='issue'),false);await assert.rejects(f.port.acquire(binding),/unconfirmed/);
});
test('unconfirmed retirement retains charge, disables replacement and ignores late playback',async()=>{
  const f=fixture({provider:{async retire(){return {confirmed:false};}}});await f.receiver.start(binding);const old=f.bridges[0];
  await assert.rejects(f.receiver.stop(),/unconfirmed/);old.emit('presented');assert.equal(f.receiver.status,'retirement-uncertain');
  assert.equal(f.calls.some(c=>c[0]==='settle'),false);assert.equal(f.calls.some(c=>c[0]==='uncertain'),true);await assert.rejects(f.receiver.start({...binding,subscriptionGeneration:3}));assert.equal(f.bridges.length,1);
});
test('generation replacement is break-before-make, duplicate retirement settles once',async()=>{
  const f=fixture();await f.receiver.start(binding);await f.receiver.start(binding);
  const events=f.calls.map(c=>c[0]);assert.equal(events.indexOf('stop')<events.lastIndexOf('start'),true);
  const grant=f.receiver.grant;await Promise.all([f.authority.retire(grant.id,binding,{localStopped:true}),f.authority.retire(grant.id,binding,{localStopped:true})]);
  assert.equal(f.calls.filter(c=>c[0]==='settle').length,2);await f.receiver.stop();
});
test('stop during private delivery prevents late helper launch',async()=>{
  const f=fixture();const acquire=f.port.acquire;let release;f.port.acquire=async b=>{const g=await acquire(b);await new Promise(r=>{release=r;});return g;};
  const start=f.receiver.start(binding);while(!release)await new Promise(r=>setImmediate(r));await f.receiver.stop();release();await assert.rejects(start);assert.equal(f.bridges.length,0);
});
test('authority lost during issuance refuses delivery and leaves reservation charged',async()=>{
  const f=fixture();const issue=f.authority.provider.issue;f.authority.provider.issue=async r=>{const g=await issue(r);f.setCurrent(false);return g;};
  await assert.rejects(f.port.acquire(binding));assert.equal(f.calls.some(c=>c[0]==='uncertain'),true);assert.equal(f.calls.some(c=>c[0]==='settle'),false);
});
test('receiver deadline stops helper independently of further classroom updates',async()=>{
  const f=fixture();const acquire=f.port.acquire;f.port.acquire=async b=>({...await acquire(b),stopAtMs:100020});
  await f.receiver.start(binding);await new Promise(r=>setTimeout(r,60));
  assert.equal(f.receiver.bridge,null);assert.equal(f.receiver.status,'stopped');assert.equal(f.calls.some(c=>c[0]==='retire'),true);
});
test('invalid provider scope/role and expired receiver input never launch helper',async()=>{
  const f=fixture({provider:{async issue(r){return {appId:r.appId,roomId:'*',userId:'u',streamId:'s',token:'SYNTHETIC',expiresAtMs:r.expiresAtMs,privileges:['publish']};}}});
  await assert.rejects(f.receiver.start(binding));assert.equal(f.bridges.length,0);
  const x=fixture(),g=await x.port.acquire(binding);x.port.acquire=async()=>({...g,stopAtMs:99999});await assert.rejects(x.receiver.start(binding));assert.equal(x.bridges.length,0);
});
test('publisher contract stays distinct from student subscription',async()=>{
  const f=fixture(),context={...f.context(),role:'publisher'};const grant=await f.authority.issue(context);
  assert.equal(f.authority.claim(grant,binding,'publisher').role,'publisher');assert.throws(()=>receiverGrant(grant,binding,100000));
  await f.authority.retire(grant.id,binding,{localStopped:true});
});
test('retirement during issuance cannot resurrect a grant',async()=>{
  const f=fixture();let release,id;const issue=f.authority.provider.issue;
  f.authority.provider.issue=async r=>{id=r.operationId;const result=await issue(r);await new Promise(resolve=>{release=resolve;});return result;};
  const pending=f.authority.issue(f.context());while(!release)await new Promise(r=>setImmediate(r));
  await f.authority.retire(id,binding,{localStopped:false});release();await assert.rejects(pending);assert.throws(()=>f.authority.delivery(id));assert.notEqual(f.authority.info(id).state,'issued');
});
test('queued obsolete view cannot launch after synchronous mustStop',async()=>{
  const f=fixture(),media=new StudentMedia({privateLive:{port:f.port,bridgeFactory:f.bridgeFactory,sdkDirectory:'SYNTHETIC',approved:true,fixture:true,now:()=>100000}});
  const old=media.apply({mode:'live',assignment:{},privateBinding:binding});const stopped=media.apply({mustStop:true});await Promise.all([old,stopped]);assert.equal(f.bridges.length,0);
});
test('synthetic credentials cannot invoke the real native bridge',async()=>{
  const f=fixture();f.bridgeFactory.syntheticOnly=false;await assert.rejects(f.receiver.start(binding),/synthetic bridge/);assert.equal(f.calls.length,0);
});
test('StudentMedia optional private path preserves heartbeat, fences stop; default refuses live',async()=>{
  const f=fixture(),media=new StudentMedia({privateLive:{port:f.port,bridgeFactory:f.bridgeFactory,sdkDirectory:'SYNTHETIC',approved:true,fixture:true,now:()=>100000}});
  const view={mode:'live',assignment:{worker:'worker'},privateBinding:binding};await media.apply(view);await media.apply(view);assert.equal(f.bridges.length,1);
  await media.apply({mustStop:true});assert.equal(f.calls.some(c=>c[0]==='stop'),true);
  await assert.rejects(new StudentMedia().apply(view),/not established/);
});
test('production main gate and staged import closure remain explicit; no preload grant API',()=>{
  const main=readFileSync(new URL('../app-main.mjs',import.meta.url),'utf8');assert.match(main,/config.mode!=='no-room'/);
  const build=readFileSync(new URL('../../../build-demo.cjs',import.meta.url),'utf8');for(const f of ['live-receiver.mjs','live-grants.mjs'])assert.ok(build.includes(f));
  const preload=readFileSync(new URL('../../../preload.cjs',import.meta.url),'utf8');assert.doesNotMatch(preload,/privateLive|privateGrantPort|receiverGrant|LiveGrantAuthority/);
});

// Section 128.1: controlled promises expose the exact asynchronous boundaries.
function deferred(){let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};}
test('128.1 rejects missing/non-integer coverage and mismatched reservation metadata before issue',async()=>{
  const invalid=[undefined,NaN,Infinity,-Infinity,null,'200000',{},[],true,199999.5,Number.MAX_SAFE_INTEGER+1,199999];
  const mutations=invalid.map(value=>r=>({...r,coverageUntilMs:value}));
  mutations.push(r=>{delete r.coverageUntilMs;return r;});
  for(const [key,value] of [['approved',1],['uncertain',undefined],['operationId','other'],['role','publisher'],['workerId','other'],['binding',{...binding,workerGeneration:4}],['id',''],['appId',''],['fromMs',NaN],['fromMs',100001],['participantSeconds','100'],['participantSeconds',100]])mutations.push(r=>({...r,[key]:value}));
  for(const mutate of mutations){
    const f=fixture();const reserve=f.authority.allowance.reserve;f.authority.allowance.reserve=async r=>mutate(await reserve(r));
    await assert.rejects(f.port.acquire(binding));assert.equal(f.calls.some(c=>c[0]==='issue'),false);assert.equal(f.calls.some(c=>c[0]==='settle'),false);
  }
});
test('128.1 deferred reservation rechecks authority, active flags, binding and deadline before issue',async()=>{
  for(const change of [f=>f.setCurrent(false),(_f,c)=>{c.classroomActive=false;},(_f,c)=>{c.broadcastActive=false;},(_f,c)=>{c.teacherApproved=false;},(_f,c)=>{c.binding.subscriptionGeneration++;},(_f,c)=>{c.authorityUntilMs--;},f=>f.setTime(158000)]){
    const f=fixture(),gate=deferred(),entered=deferred(),context=f.context();const reserve=f.authority.allowance.reserve;
    f.authority.allowance.reserve=async r=>{const receipt=await reserve(r);entered.resolve();await gate.promise;return receipt;};
    const issue=f.authority.issue(context);await entered.promise;change(f,context);gate.resolve();
    await assert.rejects(issue);assert.equal(f.calls.some(c=>c[0]==='issue'),false);assert.equal(f.calls.some(c=>c[0]==='uncertain'),true);
  }
});
test('128.1 retirement during reserve returns unconfirmed and prevents issuer invocation',async()=>{
  const f=fixture(),gate=deferred(),entered=deferred();let id;const reserve=f.authority.allowance.reserve;
  f.authority.allowance.reserve=async r=>{id=r.operationId;const receipt=await reserve(r);entered.resolve();await gate.promise;return receipt;};
  const issue=f.authority.issue(f.context());await entered.promise;
  assert.deepEqual(await f.authority.retire(id,binding,{localStopped:true}),{confirmed:false});
  assert.equal(f.calls.some(c=>c[0]==='retire'||c[0]==='settle'),false);
  gate.resolve();await assert.rejects(issue);assert.equal(f.calls.some(c=>c[0]==='issue'),false);assert.throws(()=>f.authority.delivery(id));
  assert.equal(f.calls.some(c=>c[0]==='uncertain'),true);
});
test('128.1 affirmative retirement cannot settle ahead of an outstanding issuer response',async()=>{
  const f=fixture(),gate=deferred(),entered=deferred();let id;const issueAdapter=f.authority.provider.issue;
  f.authority.provider.issue=async r=>{id=r.operationId;const result=await issueAdapter(r);entered.resolve();await gate.promise;return {...result,privileges:['publish']};};
  const issue=f.authority.issue(f.context());await entered.promise;
  for(let n=0;n<2;n++)assert.deepEqual(await f.authority.retire(id,binding,{localStopped:true}),{confirmed:false});
  assert.equal(f.calls.some(c=>c[0]==='retire'||c[0]==='settle'),false);assert.notEqual(f.authority.info(id).state,'retired');
  await assert.rejects(f.authority.issue(f.context()),/unconfirmed/);
  gate.resolve();await assert.rejects(issue);assert.throws(()=>f.authority.delivery(id));assert.equal(f.calls.some(c=>c[0]==='settle'),false);
  assert.deepEqual(await f.authority.retire(id,binding,{localStopped:true}),{confirmed:true,accessRevoked:true});
  const retirement=f.calls.find(c=>c[0]==='retire')[1];assert.deepEqual(retirement.providerIdentity,{appId:'synthetic-app',roomId:'synthetic-room',userId:'synthetic-user'});
  assert.equal(JSON.stringify(retirement).includes('NOT-A-VALID'),false);assert.equal(f.authority.info(id).state,'retired');
  assert.deepEqual(await f.authority.retire(id,binding,{localStopped:true}),{confirmed:true,accessRevoked:true});assert.equal(f.calls.filter(c=>c[0]==='settle').length,1);
  assert.throws(()=>f.authority.claim({id},binding,'viewer'));
});
test('128.1 unknown issuer outcome and uncertain local stop never settle',async()=>{
  const f=fixture();let id;f.authority.provider.issue=async r=>{id=r.operationId;throw Error('Synthetic transport outcome unknown');};
  await assert.rejects(f.authority.issue(f.context()));assert.deepEqual(await f.authority.retire(id,binding,{localStopped:true}),{confirmed:false});assert.equal(f.calls.some(c=>c[0]==='retire'||c[0]==='settle'),false);
  const x=fixture(),grant=await x.authority.issue(x.context());const receipt=await x.authority.retire(grant.id,binding,{localStopped:false});assert.equal(receipt.confirmed,false);assert.equal(receipt.accessRevoked,true);assert.equal(x.calls.some(c=>c[0]==='settle'),false);
});

test('expired settled grants and receiver replay records do not impose lifetime 1024 limit',async()=>{
 const f=fixture();
 for(let i=0;i<1030;i++){
  f.setTime(100000+i*101000);const grant=await f.authority.issue(f.context());
  f.authority.claim(grant,binding,'viewer');await f.authority.retire(grant.id,binding,{localStopped:true});
 }
 assert.equal(f.calls.filter(c=>c[0]==='settle').length,1030);
});
test('proven reservation refusal allows retry; transport uncertainty remains fenced',async()=>{
 let attempts=0;const f=fixture({allowance:{async reserve(q){attempts++;if(attempts===1)return {approved:false,uncertain:false};return {...q,id:q.operationId,appId:'synthetic-app',approved:true,uncertain:false};}}});
 await assert.rejects(f.authority.issue(f.context()),/refused/);const grant=await f.authority.issue(f.context());assert.ok(grant.id);assert.equal(attempts,2);
 const uncertain=fixture({allowance:{async reserve(){throw Error('transport timeout');}}});
 await assert.rejects(uncertain.authority.issue(uncertain.context()));await assert.rejects(uncertain.authority.issue(uncertain.context()),/unconfirmed/);
});
test('receiver keeps explicit authorization after transient renewal failure and recovers after real retirement',async()=>{
 const f=fixture();await f.receiver.start(binding);f.receiver.port.renew=async()=>{throw Error('temporary network failure');};
 await assert.rejects(f.receiver.renew());assert.equal(f.receiver.approved,true);assert.equal(f.receiver.localStopConfirmed,true);
 await f.receiver.start(binding);assert.equal(f.bridges.length,2);await f.receiver.stop();
});
test('cached classroom view does not refresh local authenticated receiver lease',async()=>{
 const media=new StudentMedia({leaseMs:1});media.lastAt=performance.now()-1000;
 await media.apply({authenticated:false,assignment:{},mode:'formal'});assert.ok(performance.now()-media.lastAt>500);
});

test('353 polling during renewal waits for the same receiver instead of starting another',async()=>{
 const f=fixture();
 const media=new StudentMedia({privateLive:{approved:true,fixture:true,port:f.port,now:()=>100000,sdkDirectory:'SYNTHETIC',bridgeFactory:f.bridgeFactory}});
 const view={authenticated:true,assignment:{},privateBinding:binding,mode:'formal'};
 await media.apply(view);const gate=deferred(),entered=deferred(),renew=f.port.renew;
 f.port.renew=async(...args)=>{entered.resolve();await gate.promise;return renew(...args);};
 const renewing=media.live.renew();await entered.promise;
 const poll=media.apply(view);await Promise.resolve();assert.equal(f.bridges.length,1);
 gate.resolve();await renewing;await poll;
 assert.equal(f.bridges.length,2);assert.equal(media.live.lastFailure,'');
 await media.stop();
});
