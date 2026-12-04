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
import {FormalPoolRuntime} from './integration/media/formal-runtime.mjs';
const require=createRequire(import.meta.url);
const {Classroom}=require('./domain.cjs'),{Gateway}=require('./gateway.cjs'),{createClassroomAdmin}=require('./classroom-admin.cjs');

test('353 actual TLS student proxy -> teacher admin authentication/view/correction, replay and revocation', {timeout:15000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-353-'));
 const classroom=new Classroom(path.join(dir,'classroom.json'));classroom.act('create',{title:'353 network'});
 const gateway=new Gateway(classroom),salt=crypto.randomBytes(16),password='synthetic-only';
 fs.writeFileSync(path.join(dir,'maintenance.json'),JSON.stringify({enabled:true,salt:salt.toString('base64'),hash:crypto.scryptSync(password,salt,32,{N:16384,r:8,p:1}).toString('base64'),N:16384,r:8,p:1}));
 const admin=createClassroomAdmin({classroom,gateway,userData:dir});
 const authority=createClassroomAuthority({classroom,gateway,options:{administrator:admin,requireJoinCapability:true}});
 const tls={key:fs.readFileSync('integration/fixtures/tls/teacher-key.pem'),cert:fs.readFileSync('integration/fixtures/tls/teacher-cert.pem')};
 const host=await startTeacherTransport({authority,tls});
 const proxy=createStudentTransportProxy({dataDir:path.join(dir,'student')});let replayClient;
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
  // A second network client verifies durable operation-ID replay, not backend-only calls.
  replayClient=createClassroomTransportClient({endpoint:host.endpoint,socketOptions:{ca:[tls.cert]}});replayClient.connect();
  await new Promise((resolve,reject)=>{const end=Date.now()+3000;const poll=()=>replayClient.getState().connected?resolve():Date.now()>end?reject(Error('connect deadline')):setTimeout(poll,20);poll();});
  const admitted=await replayClient.join({classroomId:bundle.classroomId,operationId:'join-second',admissionId:'z'.repeat(40),studentId:'354',name:'Replay',route:'353',joinCapability:capability});assert.equal(admitted.ok,true);
  const second=admitted.result.snapshot.identity.id;policy([identity,second]);
  const call=(operation,args,operationId)=>replayClient.command({operation,args,operationId,requestId:operationId});
  assert.equal((await call('administratorAuthenticate',{password},'auth')).ok,true);
  const q={...correction,payload:{...correction.payload,studentId:second}};
  assert.equal((await call('administratorCorrect',q,'correct-once')).ok,true);
  assert.equal((await call('administratorCorrect',q,'correct-once')).ok,true);
  assert.equal(classroom.current().maintenanceAudit.length,2);
  assert.equal((await call('administratorCorrect',{...q,payload:{...q.payload,reason:'conflict'}},'correct-once')).ok,false);
  policy([]);await assert.rejects(proxy.administrator('administratorView',{}),/not authorized/);
 }finally{proxy.close();replayClient?.close();await host.close();authority.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('353 formal forwarding retains expiry through start, demand, retirement, commands and recursive grants',async()=>{
 const seen=[],now=()=>1000;
 const apps=Array.from({length:15},(_,i)=>{const slot=String(i+1).padStart(2,'0');return {slot,appId:'app-'+slot,room:'room-'+slot,publisherUserRef:'pub-'+slot,subscriberUserRef:'',tokenIssuerRef:'secret://issuer/'+slot,publisherCredentialRef:'secret://publisher/'+slot,status:'provisioned',capacity:8,budgetMinutes:300};});
 const pool={schema:'uuuclass.operator-provisioning/1',apps,allowance:{approvedAppIds:apps.map(a=>a.appId),mediaUnitConversion:'audio=1',expiryPolicy:'renew',overagePolicy:'prohibited'},server:{endpoint:'https://relay.invalid',port:443,route:'r',trustReference:'t',tokenIssuerEndpoint:'i'}};
 const runtime=new FormalPoolRuntime({pool,now,provider:{kind:'verified-volcengine-server'},allowance:{reserve(){},uncertain(){},settle(){}},agent:{handle:async q=>{seen.push(q);return {ok:true};}},approvals:{ownerApproved:true,providerContractApproved:true,accountPolicyApproved:true,assetRightsApproved:true,approvalId:'synthetic'}});
 const expiresAt=11000,body={classroom:'c',broadcast:'b',broadcastGeneration:1};
 await runtime.handle({request:'start',op:'start',body,expiresAt});
 for(const op of ['demand','retire','command'])await runtime.handle({request:op,op,body,expiresAt});
 assert.equal(seen.length,4);assert.ok(seen.every(q=>q.expiresAt===expiresAt));
 runtime.issueGrant=async()=>({id:'new'});
 assert.equal((await runtime.handle({request:'grant',op:'grantIssue',body:{},expiresAt})).id,'new');
 await assert.rejects(runtime.handle({request:'expired',op:'start',body:{},expiresAt:999}),/expired/);
});
