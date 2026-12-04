import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import crypto from 'node:crypto';import {createRequire} from 'node:module';import {EventEmitter} from 'node:events';import {spawn} from 'node:child_process';import readline from 'node:readline';
import {createClassroomAuthority} from './integration/authority.mjs';import {startTeacherTransport} from './integration/teacher-host.mjs';import {createJoinBundle} from './integration/join-bundle.mjs';import {LiveGrantAuthority} from './integration/media/live-grants.mjs';import {GrantedReceiver,privateGrantPort} from './integration/media/live-receiver.mjs';import {schedulerAllowance} from './integration/media/s5-allowance.mjs';import {ClassroomMedia} from './integration/media/coordinator.mjs';
const require=createRequire(import.meta.url),{Classroom}=require('./domain.cjs'),{Gateway}=require('./gateway.cjs'),{createClassroomAdmin}=require('./classroom-admin.cjs'),maintenance=require('./maintenance.cjs');
test('359 fresh signed private student: local password release then actual TLS teacher view/correction without identity registration',{timeout:20000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu359-admin-')),studentDir=path.join(dir,'student');let core,host,authority;
 try{
 const password=crypto.randomUUID(),salt=crypto.randomBytes(16),N=16384,r=8,p=1,keys=crypto.generateKeyPairSync('ed25519');
 const provisioning={enabled:true,ownerRemoteAdministration:true,salt:salt.toString('base64'),hash:crypto.scryptSync(password,salt,32,{N,r,p}).toString('base64'),N,r,p};
 const init=path.join(dir,'private-init.json');fs.writeFileSync(init,JSON.stringify({provisioning,signature:crypto.sign(null,Buffer.from(JSON.stringify(provisioning)),keys.privateKey).toString('base64')}));
 for(const userData of [dir,studentDir])maintenance.initializePrivateMaintenance({userData,initializationFile:init,publicKey:keys.publicKey});
 const classroom=new Classroom(path.join(dir,'classroom.json'));classroom.act('create',{title:'Private owner test'});const gateway=new Gateway(classroom);
 const admin=createClassroomAdmin({classroom,gateway,userData:dir});authority=createClassroomAuthority({classroom,gateway,options:{requireJoinCapability:true,administrator:admin}});
 const tls={key:fs.readFileSync('integration/fixtures/tls/teacher-key.pem'),cert:fs.readFileSync('integration/fixtures/tls/teacher-cert.pem')};host=await startTeacherTransport({authority,tls});
 const capability=classroom.issueJoinCapability({classroomId:classroom.current().id,route:'359',expiresAt:Date.now()+600000});const bundle=createJoinBundle({endpoint:host.endpoint,classroomId:classroom.current().id,certificatePem:tls.cert.toString(),expiresAt:Date.now()+600000,route:'359',joinCapability:capability});
 core=await require('./native/core/student.cjs').startStudentCore({dataDir:studentDir,version:'1.3.1',send:()=>{}});
 await core.ops['import-join']({value:JSON.stringify(bundle)});const joined=await core.ops.command({op:'join',args:{id:'',name:'Owner test'}});assert.ok(joined.identity?.id);const identity=joined.identity.id;
 await assert.rejects(core.ops['student-maintenance-authenticate']({password:'wrong'}),/authentication failed/);
 assert.equal((await core.ops['student-maintenance-authenticate']({password})).windowRelease.active,true);
 await assert.rejects(core.ops['student-administrator-view'](),/authentication required/);
 await core.ops['student-maintenance-authenticate']({password,remote:true});assert.equal((await core.ops['student-administrator-view']()).classes.length,1);
 const corrected=await core.ops['student-administrator-correct']({action:'connection',payload:{studentId:identity,status:'disconnected',reason:'Authorized network correction'}});assert.equal(corrected.ok,true);assert.equal(classroom.current().maintenanceAudit.length,1);
 assert.equal(fs.existsSync(path.join(dir,'administrator-authorizations.json')),false);
 classroom.act('end');await assert.rejects(core.ops['student-administrator-view']());
 }finally{await core?.ops.shutdown();await host?.close();authority?.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('359 proven revoke + lost controller ACK: actual S5 ledger admits separately funded replacement, receiver stops/restarts',{timeout:15000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu359-grants-')),p=spawn('python',['modules/server-media/tests/s5_grant_fixture.py',path.join(dir,'ledger')],{stdio:['pipe','pipe','pipe']});let rejectReady,resolveReady;const ready=new Promise((r,j)=>{resolveReady=r;rejectReady=j});const pending=new Map();let stderr='';p.stderr.on('data',b=>stderr+=b);p.on('exit',code=>{if(code)rejectReady(Error(stderr));});
 readline.createInterface({input:p.stdout}).on('line',l=>{const r=JSON.parse(l);if(r.event==='fixtureReady')resolveReady(r);else{const cb=pending.get(r.request);pending.delete(r.request);cb?.(r);}});
 const send=q=>new Promise(resolve=>{const request=crypto.randomUUID();pending.set(request,resolve);p.stdin.write(JSON.stringify({...q,request})+'\n');});
 let receiver;
 try{
 const f=await ready,base=schedulerAllowance(send);let lost=true;
 const allowance={...base,async revoke(id,proof){const r=await base.revoke(id,proof);if(lost){lost=false;throw Error('Simulated lost ACK after actual controller application');}return r;}};
 const provider={kind:'synthetic-fixture',async issue(q){return {appId:q.appId,roomId:'room',userId:q.operationId,streamId:'screen',publisherUserId:'teacher',token:'SYNTHETIC-NO-RTC',expiresAtMs:q.expiresAtMs,privileges:['subscribe']};},async retire(q){return {operationId:q.operationId,accessRevoked:true,reentryBlockedUntilMs:q.banUntilMs};}};
 const authority=new LiveGrantAuthority({provider,allowance,now:()=>f.now,profile:{mode:'synthetic-fixture',ownerApproved:true,providerContractApproved:true,accountPolicyApproved:true,assetRightsApproved:true,approvalId:'OFFLINE359'}});
 const context=()=>({binding:f.binding,role:'viewer',workerId:f.worker,classroomActive:true,broadcastActive:true,teacherApproved:true,authorityUntilMs:f.now+60000,isCurrent:()=>true});const port=privateGrantPort(authority,context),bridges=[];
 const factory=()=>{const b=new EventEmitter();b.start=async()=>{b.emit('nativeState',{code:101});b.emit('presented');};b.stop=async()=>{b.stopped=true;};bridges.push(b);return b;};factory.syntheticOnly=true;
 receiver=new GrantedReceiver({approved:true,fixture:true,now:()=>f.now,port,bridgeFactory:factory,sdkDirectory:'SYNTHETIC'});
 await receiver.start(f.binding);const old=receiver.grant.id,before=(await send({op:'inspect'})).result;
 await receiver.stop();assert.equal(bridges[0].stopped,true);assert.equal(receiver.grant,null);assert.notEqual(authority.info(old).state,'retired');
 const retired=(await send({op:'inspect'})).result;assert.equal(retired.remaining,before.remaining);
 await receiver.start(f.binding);assert.notEqual(receiver.grant.id,old);assert.equal(receiver.status,'playing-synthetic');
 const after=(await send({op:'inspect'})).result;assert.equal(after.charges,before.charges+1);assert(after.remaining<before.remaining);assert.equal(after.grants.find(x=>x[0]===old)[1],'retired');await receiver.stop();
 }finally{await receiver?.stop().catch(()=>{});p.stdin.end();await new Promise(r=>p.once('exit',r));fs.rmSync(dir,{recursive:true,force:true});}
});
test('359 admission priority comes from classroom join order, not watch order',async()=>{
 const requests=[],c={id:'c',ended:false,presence:{early:{joined:1},late:{joined:2}}},server=new EventEmitter();server.request=async q=>{requests.push(q);return {ok:true};};const media=new ClassroomMedia({classroom:{s:{classes:[c]}},server,source:new EventEmitter()});media.broadcast='b';media.classId='c';media.openClass='c';media.generation=1;
 const record=id=>({classroomId:'c',identityId:id,participantId:id,sessionId:id,generation:1});
 await media.command(record('late'),'mediaDemand',{broadcast:'b',broadcastGeneration:1});await media.command(record('early'),'mediaDemand',{broadcast:'b',broadcastGeneration:1});assert.equal(requests[0].joinOrder,2);assert.equal(requests[1].joinOrder,1);
 await media.serverEvent({classroom:'c',broadcast:'b',broadcastGeneration:1,data:{event:'mediaDemandRefused',viewer:'early'}});await media.command(record('early'),'mediaDemand',{broadcast:'b',broadcastGeneration:1});assert.equal(requests.length,3);assert.equal(requests[2].joinOrder,1);
 c.presence.early.joined=100;media.joinOrders=null;media.joinOrderClass=null;c.firstJoinOrder={early:1,late:2};await media.command({...record('early'),sessionId:'renewed',generation:3},'mediaDemand',{broadcast:'b',broadcastGeneration:1});assert.equal(requests[3].joinOrder,1);
});

test('review: a stalled offline cleanup never blocks available admission; cleanup failure never stops broadcast',async()=>{
 const c={id:'c',ended:false,presence:{old:{joined:1},fresh:{joined:2}}},server=new EventEmitter(),requests=[],diagnostics=[];let finish;
 server.request=q=>{requests.push(q.op);if(q.op==='cancelSession')return new Promise((resolve,reject)=>{finish={resolve,reject};});return Promise.resolve({ok:true});};
 const media=new ClassroomMedia({classroom:{s:{classes:[c]}},server,source:new EventEmitter()});Object.assign(media,{broadcast:'b',classId:'c',openClass:'c',generation:1});media.on('diagnostic',e=>diagnostics.push(e));media.connectionState=id=>({offline:id==='old'});
 media.viewers.set('old',{identity:'old',session:'old-session',binding:{viewer:'old',classroom:'c',session:'old-session',generation:1},worker:'w',stopped:false});
 const admission=media.command({classroomId:'c',identityId:'fresh',participantId:'fresh',sessionId:'new-session',generation:1},'mediaDemand',{broadcast:'b',broadcastGeneration:1});
 let timeout;try{await Promise.race([admission,new Promise((_,reject)=>timeout=setTimeout(()=>reject(Error('Admission waited for unrelated cleanup')),500))]);}finally{clearTimeout(timeout);}
 assert.equal(requests[0],'demand');assert(finish);assert.equal(media.viewers.get('fresh').pending,true);
 finish.reject(Error('Simulated old connection timeout'));await new Promise(r=>setImmediate(r));assert.equal(media.broadcast,'b');assert.equal(media.viewers.get('old').cleanupPending,true);assert.equal(diagnostics.length,1);
 const cleanupEvent=media.serverEvent({classroom:'c',broadcast:'b',broadcastGeneration:1,data:{event:'mediaReleaseRequested',viewer:'old',generation:1}});finish.reject(Error('Simulated retry refusal'));await cleanupEvent;assert.equal(media.broadcast,'b');assert.equal(diagnostics.length,2);
});
