import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {createClassroomAuthority} from './integration/authority.mjs';
import {startTeacherTransport} from './integration/teacher-host.mjs';
import {createJoinBundle} from './integration/join-bundle.mjs';
import {createStudentTransportProxy} from './integration/student-client.mjs';
import {createClassroomTransportClient} from './modules/classroom-transport/src/transport.mjs';
const require=createRequire(import.meta.url);
const {Classroom}=require('./domain.cjs'),{Gateway}=require('./gateway.cjs'),{createClassroomAdmin}=require('./classroom-admin.cjs');

test('353 actual TLS student proxy -> teacher admin authentication/view/correction, replay and revocation', {timeout:15000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-353-'));
 const classroom=new Classroom(path.join(dir,'classroom.json'));classroom.act('create',{title:'353 network'});
 const gateway=new Gateway(classroom),password='synthetic-only';let availablePassword=password;
 const admin=createClassroomAdmin({classroom,gateway,userData:dir,passwordLoader:()=>availablePassword});
 const authority=createClassroomAuthority({classroom,gateway,options:{administrator:admin,requireJoinCapability:true}});
 const tls={key:fs.readFileSync('integration/fixtures/tls/teacher-key.pem'),cert:fs.readFileSync('integration/fixtures/tls/teacher-cert.pem')};
 const host=await startTeacherTransport({authority,tls});
 const proxy=createStudentTransportProxy({dataDir:path.join(dir,'student')});let replayClient;
 try{
  const capability=classroom.issueJoinCapability({classroomId:classroom.current().id,route:'353',expiresAt:Date.now()+600000});
  const bundle=createJoinBundle({endpoint:host.endpoint,classroomId:classroom.current().id,certificatePem:tls.cert.toString(),expiresAt:Date.now()+600000,route:'353',joinCapability:capability});
  proxy.configure(bundle);const joined=await proxy.command('student',1,'join',{id:'353',name:'Test'});const identity=joined.identity.id;

  await assert.rejects(proxy.administrator('administratorAuthenticate',{password:'wrong'}),/authentication failed/);
  assert.equal((await proxy.administrator('administratorAuthenticate',{password})).authorized,true);
  assert.equal((await proxy.administrator('administratorView',{})).classes.length,1);
  const correction={action:'connection',payload:{studentId:identity,status:'disconnected',reason:'Network verification'}};
  const corrected=await proxy.administrator('administratorCorrect',correction);assert.equal(corrected.ok,true);assert.equal(corrected.result,undefined);assert.equal(corrected.audit.action,'adminConnection');
  assert.equal(classroom.current().maintenanceAudit.length,1);
  // A second network client verifies durable operation-ID replay, not backend-only calls.
  replayClient=createClassroomTransportClient({endpoint:host.endpoint,socketOptions:{ca:[tls.cert]}});replayClient.connect();
  await new Promise((resolve,reject)=>{const end=Date.now()+3000;const poll=()=>replayClient.getState().connected?resolve():Date.now()>end?reject(Error('connect deadline')):setTimeout(poll,20);poll();});
  const admitted=await replayClient.join({classroomId:bundle.classroomId,operationId:'join-second',admissionId:'z'.repeat(40),studentId:'354',name:'Replay',route:'353',joinCapability:capability});assert.equal(admitted.ok,true);
  const second=admitted.result.snapshot.identity.id;
  const call=(operation,args,operationId)=>replayClient.command({operation,args,operationId,requestId:operationId});
  assert.equal((await call('administratorAuthenticate',{password},'auth')).ok,true);
  const q={...correction,payload:{...correction.payload,studentId:second}};
  assert.equal((await call('administratorCorrect',q,'correct-once')).ok,true);
  assert.equal((await call('administratorCorrect',q,'correct-once')).ok,true);
  assert.equal(classroom.current().maintenanceAudit.length,2);
  assert.equal((await call('administratorCorrect',{...q,payload:{...q.payload,reason:'conflict'}},'correct-once')).ok,false);
  availablePassword=null;await assert.rejects(proxy.administrator('administratorView',{}),/not authorized/);
 }finally{proxy.close();replayClient?.close();await host.close();authority.close();fs.rmSync(dir,{recursive:true,force:true});}
});
