import test from 'node:test';import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';import {createRequire} from 'node:module';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {ClassroomMedia} from '../../media/coordinator.mjs';
import {createStudentTransportProxy} from '../../student-client.mjs';
import {createClassroomAuthority} from '../../authority.mjs';
import {startTeacherTransport} from '../../teacher-host.mjs';
import {createJoinBundle} from '../../join-bundle.mjs';
const require=createRequire(import.meta.url),{Classroom}=require('../../../domain.cjs'),{Gateway}=require('../../../gateway.cjs'),{windowPolicyFor}=require('../../../window-policy-client.js'),{networkActionsEnabled,editorLocked}=require('../../../local-document.cjs');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
class MediaHost extends EventEmitter{
 async start(){return {ingress:{}};}async stop(){}async finishStop(){}async renew(){if(this.failRenew)throw Error('Media host down');}
}
function context(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'d1-authority-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const classroom=new Classroom(path.join(dir,'state.json'));classroom.act('create',{title:'Retained classroom'});return {dir,classroom};}
test('media-host-only loss and renew failure never revoke healthy business authority',async t=>{
 const {classroom}=context(t);let now=0;const host=new MediaHost();const media=new ClassroomMedia({classroom,server:host,source:{async start(){},async stop(){}},now:()=>now,leaseMs:20});
 media.authorizeOpen();await media.start('explicit-source');host.emit('lost');await delay(35);now=35;media.heartbeat();await media.tick();
 assert.ok(!classroom.current().ended);assert.equal(media.broadcast,null);assert.equal(media.lossTimer,null);
 await media.start('new-explicit-broadcast');host.failRenew=true;await media.tick();await delay(25);assert.ok(!classroom.current().ended);assert.equal(media.broadcast,null);
 host.failRenew=false;await media.start('third-broadcast');await media.serverEvent({...media.scope(),data:{event:'teacherLeaseExpired'}});assert.ok(!classroom.current().ended,'media control lease is not teacher business authority');
 // Genuine authority expiry, including a classroom without active video, ends the class.
 now+=21;await media.tick();assert.ok(classroom.s.classes.at(-1).ended);
});
test('actual TLS student proxy preserves revoked question view but releases every live right',async t=>{
 const {dir,classroom}=context(t);classroom.act('importRoster',{records:[{id:'001',name:'Synthetic'}]});
 classroom.act('publish',{title:'Keep this question',minutes:30,html:'<!doctype html><h1>Question</h1>',css:''});
 classroom.act('windowPolicy',{global:true,onTop:true});
 const authority=createClassroomAuthority({classroom,gateway:new Gateway(classroom),options:{reconnectGraceMs:0}});
 const certificate=fs.readFileSync('integration/fixtures/tls/teacher-cert.pem','utf8');
 const host=await startTeacherTransport({authority,tls:{cert:certificate,key:fs.readFileSync('integration/fixtures/tls/teacher-key.pem','utf8')}});
 const studentDir=path.join(dir,'student');const proxy=createStudentTransportProxy({dataDir:studentDir,appVersion:'0.1.0',limits:{ackTimeoutMs:1000},connectTimeoutMs:3000});
 t.after(async()=>{proxy.close();await host.close();authority.close();});
 proxy.configure(createJoinBundle({endpoint:`https://127.0.0.1:${host.port}`,classroomId:classroom.current().id,certificatePem:certificate,expiresAt:Date.now()+60000}));
 const joined=await proxy.command('student',1,'join',{id:'001',name:'Synthetic'});assert.ok(joined.identity);
 const before=await proxy.command('student',1,'state');assert.equal(before.windowPolicy.active,true);
 const exercise=before.classes.at(-1).exercises.at(-1);
 await proxy.command('student',1,'draft',{exercise:exercise.id,html:'<p>Saved classroom draft</p>',css:'',cssMode:'internal',version:1});
 const local=path.join(studentDir,'unsaved-local.html');fs.writeFileSync(local,'<p>Independent local buffer</p>');
 const bytes=new Map(fs.readdirSync(studentDir).filter(f=>fs.statSync(path.join(studentDir,f)).isFile()).map(f=>[f,fs.readFileSync(path.join(studentDir,f))]));
 proxy.expireTeacherAuthority();await delay(20);
 const revoked=await proxy.command('student',1,'state');
 assert.equal(revoked.identity,null);assert.equal(revoked.authorityRevoked,true);assert.equal(revoked.classes.at(-1).exercises.at(-1).html,'<!doctype html><h1>Question</h1>');assert.ok(revoked.classes.at(-1).ended);
 assert.equal(revoked.media.mustStop,true);assert.deepEqual(windowPolicyFor({result:revoked}),{active:false,onTop:false});
 assert.equal(networkActionsEnabled({classroomEnded:true,hasExercise:true,identity:''}),false);assert.equal(editorLocked({hasExercise:true}),false);
 await assert.rejects(proxy.command('student',1,'submit',{exercise:exercise.id,html:'forbidden',version:2}),/Invalid session/);
 for(const [file,content] of bytes)assert.deepEqual(fs.readFileSync(path.join(studentDir,file)),content,file+' must be preserved');
 assert.ok(!classroom.current().ended,'retained client snapshot does not overwrite teacher state');
});
