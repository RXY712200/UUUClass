import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {createClassroomAuthority} from './integration/authority.mjs';
import {startTeacherTransport} from './integration/teacher-host.mjs';
import {createJoinBundle} from './integration/join-bundle.mjs';
import {createStudentTransportProxy} from './integration/student-client.mjs';
import {createClassroomTransportClient} from './modules/classroom-transport/src/transport.mjs';
import {FormalPoolRuntime} from './integration/media/formal-runtime.mjs';
const require=createRequire(import.meta.url);
const {Classroom}=require('./domain.cjs'),{Gateway}=require('./gateway.cjs'),{createClassroomAdmin}=require('./classroom-admin.cjs');

test('355 TLS admin A-B-A, original replay audit, unknown admission and full homework backlog', {timeout:15000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-353-'));
 const classroom=new Classroom(path.join(dir,'classroom.json'));classroom.act('create',{title:'353 network'});
 const gateway=new Gateway(classroom),salt=crypto.randomBytes(16),password='synthetic-only';
 fs.writeFileSync(path.join(dir,'maintenance.json'),JSON.stringify({enabled:true,salt:salt.toString('base64'),hash:crypto.scryptSync(password,salt,32,{N:16384,r:8,p:1}).toString('base64'),N:16384,r:8,p:1}));
 const admin=createClassroomAdmin({classroom,gateway,userData:dir});
 const authority=createClassroomAuthority({classroom,gateway,options:{administrator:admin,requireJoinCapability:true}});
 const tls={key:fs.readFileSync('integration/fixtures/tls/teacher-key.pem'),cert:fs.readFileSync('integration/fixtures/tls/teacher-cert.pem')};
 const host=await startTeacherTransport({authority,tls});
 const proxy=createStudentTransportProxy({dataDir:path.join(dir,'student')});let replayClient;const backlog=new Map();
 const policy=ids=>fs.writeFileSync(path.join(dir,'administrator-authorizations.json'),JSON.stringify({classroomId:classroom.current().id,identities:ids}));
 try{
  const capability=classroom.issueJoinCapability({classroomId:classroom.current().id,route:'353',expiresAt:Date.now()+600000});
  const bundle=createJoinBundle({endpoint:host.endpoint,classroomId:classroom.current().id,certificatePem:tls.cert.toString(),expiresAt:Date.now()+600000,route:'353',joinCapability:capability});
  proxy.configure(bundle);const joined=await proxy.command('student',1,'join',{id:'353',name:'Test'});const identity=joined.identity.id;
  await assert.rejects(proxy.administrator('administratorAuthenticate',{password}),/not authorized/);
  policy([identity]);await assert.rejects(proxy.administrator('administratorAuthenticate',{password:'wrong'}),/authentication failed/);
  assert.equal((await proxy.administrator('administratorAuthenticate',{password})).authorized,true);
  assert.equal((await proxy.administrator('administratorView',{})).classes.length,1);
  const correction={action:'connection',payload:{studentId:identity,status:'disconnected',reason:'Network verification'}};
  const corrected=await proxy.administrator('administratorCorrect',correction);assert.equal(corrected.ok,true);assert.equal(corrected.result,undefined);assert.equal(corrected.audit.action,'adminConnection');
  assert.equal(classroom.current().maintenanceAudit.length,1);
  await proxy.administrator('administratorCorrect',{...correction,payload:{...correction.payload,status:'connected'}});
  await proxy.administrator('administratorCorrect',correction);
  assert.equal(classroom.current().maintenanceAudit.length,3);
  assert.equal(classroom.current().adminConnection[identity].status,'disconnected');
  // A second network client verifies durable operation-ID replay, not backend-only calls.
  replayClient=createClassroomTransportClient({endpoint:host.endpoint,socketOptions:{ca:[tls.cert]},pendingStore:backlog,limits:{maxPendingCommands:1}});replayClient.connect();
  await new Promise((resolve,reject)=>{const end=Date.now()+3000;const poll=()=>replayClient.getState().connected?resolve():Date.now()>end?reject(Error('connect deadline')):setTimeout(poll,20);poll();});
  const admitted=await replayClient.join({classroomId:bundle.classroomId,operationId:'join-second',admissionId:'z'.repeat(40),studentId:'',name:'Replay',route:'353',joinCapability:capability});assert.equal(admitted.ok,true);
  assert.ok(!admitted.result.snapshot.identity.studentId);const second=admitted.result.snapshot.identity.id;assert.notEqual(second,identity);policy([identity,second]);
  const call=(operation,args,operationId)=>replayClient.command({operation,args,operationId,requestId:operationId});
  assert.equal((await call('administratorAuthenticate',{password},'auth')).ok,true);
  const q={...correction,payload:{...correction.payload,studentId:second}};
  const original=await call('administratorCorrect',q,'correct-once');assert.equal(original.ok,true);
  await call('administratorCorrect',{...q,payload:{...q.payload,status:'connected'}},'correct-between');
  const replay=await call('administratorCorrect',q,'correct-once');assert.equal(replay.ok,true);
  assert.deepEqual(replay.result.audit,original.result.audit);
  assert.equal(classroom.current().adminConnection[second].status,'connected');
  assert.equal(classroom.current().maintenanceAudit.length,5);
  const held={envelope:{operation:'draft'},at:Date.now()};backlog.set('homework',held);backlog.archiveFull=true;
  authority.setMedia({view:()=>({state:'stopped'}),command:async()=>({accepted:true}),checkEvent:async()=>{}});
  for(const op of ['mediaDemand','mediaRelease','mediaStatus'])assert.equal((await call(op,{},op)).ok,true,op);
  classroom.act('attendance',{});const attendance=classroom.current().attendance.at(-1);
  assert.equal((await call('confirm',{check:attendance.id},'attendance')).ok,true);
  classroom.act('check',{});const check=classroom.current().checks.at(-1);
  assert.equal((await call('checkAck',{check:check.id},'ack')).ok,true);
  assert.equal((await call('checkRespond',{check:check.id,decision:'confirm'},'respond')).ok,true);
  classroom.current().challenges||={};classroom.current().challenges[second]={id:'presence',token:classroom.current().sessions[second],until:Date.now()+10000};
  assert.equal((await call('present',{challenge:'presence'},'present')).ok,true);
  assert.equal(backlog.get('homework'),held);assert.equal(backlog.size,1);
  assert.equal((await call('administratorCorrect',{...q,payload:{...q.payload,reason:'conflict'}},'correct-once')).ok,false);
  // Actual headless student core: leave both native save/overwrite requests pending
  // while authenticated attendance and submission continue through its stdio queue.
  const child=spawn(process.execPath,['native/core/main.cjs','--role=student','--data='+path.join(dir,'native-student'),'--version=1.2.0'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const pending=new Map(),ui=[];let serial=0,buffer='',readyResolve;const ready=new Promise(r=>readyResolve=r);
  child.stderr.on('data',()=>{});
  child.stdout.on('data',b=>{buffer+=b;let n;while((n=buffer.indexOf('\n'))>=0){const m=JSON.parse(buffer.slice(0,n));buffer=buffer.slice(n+1);if(m.event==='core.ready')readyResolve();if(m.event==='ui.request')ui.push(m.data);if(pending.has(m.id)){const x=pending.get(m.id);pending.delete(m.id);m.ok?x.resolve(m.result):x.reject(Error(m.error.message));}}});
  const rpc=(op,args={})=>new Promise((resolve,reject)=>{const id=++serial;const timer=setTimeout(()=>reject(Error('core RPC timeout: '+op)),5000);pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});child.stdin.write(JSON.stringify({id,op,args})+'\n');});
  const command=(op,args={})=>rpc('command',{op,args});
  const nextUi=async()=>{for(let n=0;n<100;n++){if(ui.length)return ui.shift();await new Promise(r=>setTimeout(r,10));}throw Error('save dialog missing');};
  try{
   await ready;await rpc('import-join',{value:JSON.stringify(bundle)});const nativeJoined=await command('join',{id:'',name:'Native'});assert.ok(nativeJoined.identity.id);
   const target=path.join(dir,'answer.html');fs.writeFileSync(path.join(dir,'answer.css'),'old');
   const saving=rpc('local-save-as',{html:'<unfinished',css:'body{color:red}',cssMode:'external',cssFilename:'answer.css'});
   const dialog=await nextUi();assert.equal(dialog.kind,'save');
   classroom.act('attendance',{});assert.equal((await command('confirm',{check:classroom.current().attendance.at(-1).id})).identity.id,nativeJoined.identity.id);
   await rpc('ui.respond',{id:dialog.id,result:{filePath:target,canceled:false}});
   const overwrite=await nextUi();assert.equal(overwrite.kind,'message');
   classroom.act('publish',{title:'Core work',minutes:3,startMode:'blank'});const exercise=classroom.current().exercises.at(-1);
   const html='<!doctype html><html><head></head><body>latest</body></html>';
   await command('submit',{exercise:exercise.id,html,css:'',cssMode:'internal',version:1});
   assert.equal(classroom.current().exercises.at(-1).submissions[nativeJoined.identity.id].html,html);
   await rpc('ui.respond',{id:overwrite.id,result:{response:0}});assert.equal((await saving).path,target);
   await rpc('local-save',{filePath:target,html,css:'body{color:blue}',cssMode:'external',cssFilename:'answer.css'});
   assert.equal(fs.readFileSync(target,'utf8'),html);assert.equal(fs.readFileSync(path.join(dir,'answer.css'),'utf8'),'body{color:blue}');
  }finally{child.stdin.end();await new Promise(r=>child.once('close',r));}
  policy([]);await assert.rejects(proxy.administrator('administratorView',{}),/not authorized/);
 }finally{proxy.close();replayClient?.close();await host.close();authority.close();fs.rmSync(dir,{recursive:true,force:true});}
});


test('355 interrupted update can retry, but active helper/installer or setup mutex keeps pending',async()=>{
 const {reconcileAttempt,installationActive}=require('./native/core/update-ops.cjs');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-retry-'));
 try{
  const file=path.join(dir,'update-state.json'),attempt={pending:true,success:false,version:'1.2.1',helperPid:0,installerPid:process.pid};
  fs.writeFileSync(file,JSON.stringify(attempt));
  assert.equal(await installationActive(attempt,dir,'student'),true);
  assert.equal((await reconcileAttempt({dataDir:dir,appRoot:dir,role:'student',isActive:async()=>true})).pending,true);
  const failed=await reconcileAttempt({dataDir:dir,appRoot:dir,role:'student',isActive:async()=>false});assert.equal(failed.pending,false);assert.equal(failed.success,false);assert.equal(failed.interrupted,true);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('355 blank and builtin publication uses only its effective template and resources',async()=>{
 const {attachResources}=require('./native/core/resource-ops.cjs');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-template-'));
 try{
 const c=new Classroom(path.join(dir,'class.json'));c.act('create',{title:'Templates'});const gateway=new Gateway(c);
 const command=async(op,args)=>gateway.command('teacher',1,op,args);
 const ops={command:({op,args})=>command(op,args),'local-save':()=>{},'local-save-as':()=>{}};
 attachResources({ops,dataDir:dir,command});
 for(const startMode of ['blank','builtin']){
  await ops.command({op:'publish',args:{title:startMode,minutes:1,startMode,html:'<img src="missing.png">',css:'',resources:null}});
  const e=c.current().exercises.at(-1);assert.equal(e.html,startMode==='blank'?'':require('./preview.js').BUILTIN_HTML);assert.equal(e.resources.entries.length,0);c.close(e);
 }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
