import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {ClassroomMedia} from '../coordinator.mjs';
import {createClassroomAuthority} from '../../authority.mjs';
const require=createRequire(import.meta.url),{Classroom}=require('../../../domain.cjs'),{Gateway}=require('../../../gateway.cjs');
class Server extends EventEmitter{
  calls=[];async start(s){this.scope=s;this.calls.push('server-start');return {ingress:{}};}
  async request(q){this.calls.push(q);return {ok:true};}async renew(){}
  async stop(){this.calls.push('workers-stop');}async finishStop(){this.calls.push('workers-exit');}
}
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'s6-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const classroom=new Classroom(join(dir,'classroom.json'));classroom.act('create',{title:'S6'});
  const gateway=new Gateway(classroom),authority=createClassroomAuthority({classroom,gateway});t.after(()=>authority.close());
  let now=0,idle=0;const server=new Server(),source={async start(){server.calls.push('one-encoder');},async stopCapture(){server.calls.push('capture-stop');},async stop(){server.calls.push('wire-stop');}};
  const media=new ClassroomMedia({classroom,server,source,now:()=>now,idleSeconds:()=>idle});authority.setMedia(media);
  return {classroom,authority,server,media,setTime:(n,i)=>{now=n;idle=i;}};
}
async function student(x){const a=await x.authority.admitJoin({classroomId:x.classroom.current().id,admissionId:'admission-s6'.padEnd(40,'x'),studentId:'1',name:'Synthetic',socketId:'s'});assert.equal(a.ok,true);return x.authority.sessionFor(x.classroom.current().id,Object.keys(x.classroom.current().sessions)[0]);}

test('explicit open/start, authenticated student demand and stale broadcast refusal',async t=>{
 const x=setup(t);await assert.rejects(x.media.start('source'),/Explicit/);x.media.authorizeOpen();
 const r=await student(x);assert.ok(r);await assert.rejects(x.media.command(r,'mediaDemand',{}),/Retired|mismatch/);
 await x.media.start('source');const scope=x.media.scope();await x.media.command(r,'mediaDemand',scope);
 assert.equal(x.server.calls.filter(c=>c.op==='demand').length,1);
 const wrong=await x.authority.command({session:{sessionId:r.sessionId},socketId:'attacker',operation:'mediaDemand',operationId:'bad',args:scope});assert.equal(wrong.ok,false);
 await x.media.stop();assert.ok(x.classroom.current().ended===undefined);assert.equal(x.media.view(r).mustStop,true);
 await assert.rejects(x.media.command(r,'mediaDemand',scope),/Retired/);
 assert.deepEqual(x.server.calls.slice(-4),['capture-stop','workers-stop','wire-stop','workers-exit']);
});
test('30+10 system idle stops only broadcast, no automatic resume',async t=>{
 const x=setup(t);x.media.authorizeOpen();await x.media.start('s');
 x.setTime(30000,30);x.media.heartbeat();await x.media.tick();assert.equal(x.media.snapshot.state,'idle-warning');
 x.setTime(39999,39.999);x.media.heartbeat();await x.media.tick();assert.ok(x.media.broadcast);
 x.setTime(40000,40);x.media.heartbeat();await x.media.tick();assert.equal(x.media.broadcast,null);assert.ok(!x.classroom.current().ended);
 x.setTime(41000,0);x.media.heartbeat();await x.media.tick();assert.equal(x.media.broadcast,null);
});
test('teacher lease ends classroom immediately, quota stops only media',async t=>{
 const x=setup(t);x.media.authorizeOpen();await x.media.start('s');x.setTime(6001,0);await x.media.tick();assert.ok(x.classroom.s.classes.at(-1).ended);
 const y=setup(t);y.media.authorizeOpen();await y.media.start('s');await y.media.serverEvent({...y.media.scope(),data:{event:'broadcastAllowanceStopped'}});assert.ok(!y.classroom.current().ended);assert.equal(y.media.broadcast,null);
});
test('targeted admission check precedes revocation and waits for manual check',async t=>{
 const x=setup(t);x.media.authorizeOpen();await x.media.start('s');const r=await student(x);await x.media.command(r,'mediaDemand',x.media.scope());
 const v=x.media.viewers.get(r.participantId);v.worker='w';
 x.classroom.act('check',{trigger:'manual'});assert.ok(x.media.broadcast);assert.equal(v.stopped,false);
 // Let the manual check finish before the ordinary automatic prompt.
 x.classroom.current().checks.at(-1).until=0;x.classroom.tick();
 await x.media.serverEvent({...x.media.scope(),data:{event:'viewerPrompt',viewer:r.participantId,worker:'w',classroom:r.classroomId,session:r.sessionId,generation:1,challenge:'prompt'}});
 await new Promise(r=>setTimeout(r,70));assert.equal(x.classroom.current().checks.at(-1).trigger,'automatic');
 const check=x.classroom.current().checks.at(-1).id;await x.media.checkEvent(r,'checkAck',{check});await x.media.checkEvent(r,'checkRespond',{check,decision:'confirm'});
 assert.equal(x.media.view(r).mustStop,false);
 await x.media.serverEvent({...x.media.scope(),data:{event:'mediaAssignment',viewer:r.participantId,worker:'other',generation:2,workerGeneration:1}});
 assert.equal(x.media.view(r).mustStop,false);assert.equal(v.binding.generation,2);
 await x.media.serverEvent({...x.media.scope(),data:{event:'mediaStopRequired',viewer:r.participantId,worker:'w',generation:1}});
 assert.equal(x.media.view(r).mustStop,false,'old subscription cannot retire renewed assignment');await x.media.stop();
});

test('normal stop lets confirmed viewer retirement settle before controller teardown',async t=>{
 const x=setup(t);x.media.authorizeOpen();await x.media.start('source');
 x.media.ownedGrants.set('viewer-grant',{binding:{broadcastId:x.media.broadcast}});
 const retire=setTimeout(()=>{x.server.calls.push('viewer-settled');x.media.ownedGrants.delete('viewer-grant');},80);
 t.after(()=>clearTimeout(retire));
 await x.media.stop();
 assert.ok(x.server.calls.indexOf('viewer-settled')<x.server.calls.indexOf('workers-stop'));
 assert.equal(x.media.snapshot.state,'stopped');
});

test('capture fault is reported and stops the broadcast instead of disappearing as a relay EOF',async t=>{
 const x=setup(t),source=Object.assign(new EventEmitter(),x.media.source);
 const media=new ClassroomMedia({classroom:x.classroom,server:x.server,source});
 media.authorizeOpen();await media.start('source');
 let diagnostic;media.on('diagnostic',d=>diagnostic=d);source.emit('fault',Error('Encoder restart budget exhausted'));
 if(media.stopTask)await media.stopTask;
 assert.equal(diagnostic.error,'Encoder restart budget exhausted');assert.equal(media.snapshot.state,'stopped');
});

test('three distinct viewers, duplicate claim recovery, failed claim cleanup and offline rejoin',async t=>{
 const x=setup(t);x.media.mode='formal';x.media.authorizeOpen();await x.media.start('source');
 let issued=0,claims=0,failClaim=false;const live=new Map();
 x.server.grantIssue=async q=>{const g={id:'g'+(++issued),binding:q.binding,expiresAtMs:Date.now()+60000,stopAtMs:Date.now()+58000};live.set(g.id,g);return g;};
 x.server.grantClaim=async q=>{claims++;if(failClaim){failClaim=false;throw Error('lost claim');}return q.delivery;};
 x.server.grantRetire=async q=>{assert.ok(live.has(q.id));live.delete(q.id);return {confirmed:q.proof.localStopped,accessRevoked:true};};
 const records=[];
 for(let i=1;i<=3;i++){
  const joined=await x.authority.admitJoin({classroomId:x.classroom.current().id,admissionId:('admission-'+i).padEnd(40,'x'),studentId:String(i),name:'Fixture '+i,socketId:'sock'+i});assert.equal(joined.ok,true);
  const r=x.authority.sessionFor(x.classroom.current().id,Object.keys(x.classroom.current().sessions).at(-1));records.push(r);
  await x.media.command(r,'mediaDemand',x.media.scope());
  await x.media.serverEvent({...x.media.scope(),data:{event:'mediaAssignment',viewer:r.participantId,worker:'w',appId:'app',generation:1,workerGeneration:1}});
 }
 const [a,b,c]=records;
 const duplicate=await Promise.all([x.media.grantForStudent(a),x.media.grantForStudent(a)]);assert.equal(issued,1);assert.equal(duplicate[0].id,duplicate[1].id);
 await x.media.grantForStudent(b);failClaim=true;await assert.rejects(x.media.grantForStudent(c),/lost claim/);assert.equal(live.size,2,'undelivered grant revoked');
 const retry=await x.media.grantForStudent(c);assert.ok(retry.id);assert.equal(live.size,3);
 const receipt=await x.media.grantRetire(c,{id:retry.id,binding:retry.binding,proof:{localStopped:true}});
 assert.deepEqual(await x.media.grantRetire(c,{id:retry.id,binding:retry.binding,proof:{localStopped:true}}),receipt,'lost retire ACK recovers result');
 await x.media.removeSession({participantId:b.participantId,sessionId:b.sessionId});assert.equal(x.media.view(a).mustStop,false);
 await x.media.command(b,'mediaDemand',x.media.scope());const v=x.media.viewers.get(b.participantId);
 await x.media.serverEvent({...x.media.scope(),data:{event:'mediaAssignment',viewer:b.participantId,worker:'w',appId:'app',generation:v.mediaGeneration,workerGeneration:1}});
 await x.media.grantForStudent(b);assert.equal(x.media.view(b).mustStop,false);
 x.media.ownedGrants.clear();await x.media.stop();await x.media.start('source');await x.media.stop();
 assert.ok(claims>=5);
});
