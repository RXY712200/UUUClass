// One no-room composition: actual classroom authority/Socket.IO host control,
// B US31 adapter -> S private-fd controller/native worker. Synthetic encoded input.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {ClassroomMedia} from '../coordinator.mjs';
import {TeacherServerLink,connectServerAgent} from '../server-link.mjs';
import {LinuxMediaAgent} from '../linux-agent.mjs';
import {createClassroomAuthority} from '../../authority.mjs';
import {startTeacherTransport} from '../../teacher-host.mjs';
import {S3SourceAdapter} from '../../../modules/local-screen-media/src/s3-adapter.mjs';
import {AccessUnits} from '../../../modules/local-screen-media/src/protocol.mjs';
const require=createRequire(import.meta.url),{Classroom}=require('../../../domain.cjs'),{Gateway}=require('../../../gateway.cjs');
const root=resolve('integration/media/.local/s6'),pki=root+'/pki';mkdirSync(root,{recursive:true});
const evidence=resolve('evidence/s6');mkdirSync(evidence,{recursive:true});
const events=[];const record=e=>{events.push(e);console.log(JSON.stringify(e));};
const wait=async predicate=>{const end=performance.now()+20000;while(performance.now()<end){if(predicate())return;await new Promise(r=>setTimeout(r,30));}throw Error('Composition state deadline');};
const units=[],parser=new AccessUnits((payload,flags)=>units.push({payload,flags}));parser.push(Buffer.from(readFileSync('modules/server-media/tests/fixtures/s5.h264.b64','utf8'),'base64'));parser.end();
class FixtureSource extends EventEmitter{
 c={fps:15};sequence=0n;index=0;
 async start(){this.timer=setInterval(()=>{const unit=units[this.index++%units.length];this.emit('accessUnit',{...unit,sequence:++this.sequence,timestampUs:this.sequence*66667n});},67);}
 requestKeyframe(){this.index=0;}async stop(){clearInterval(this.timer);}
}
const classroom=new Classroom(root+'/classroom.json');if(classroom.s.classes.at(-1)&&!classroom.s.classes.at(-1).ended)classroom.act('end');classroom.act('create',{title:'S6 no-room composition'});
const gateway=new Gateway(classroom),authority=createClassroomAuthority({classroom,gateway});
const host=await startTeacherTransport({authority,tls:{cert:readFileSync(pki+'/server.pem'),key:readFileSync(pki+'/server.key')}});
const cap=randomBytes(32).toString('base64url');
const server=new TeacherServerLink({transport:host.transport,hostCapability:cap,ingressConfig:{ca:pki+'/ca.pem',cert:pki+'/client.pem',key:pki+'/client.key'}});
const app={app_id:'synthetic-app',room_id:'room',publisher_uid:'pub',subscriber_uid:'sub',token_ref:'secret://synthetic',status:'provisioned',capacity:2,budget_minutes:20};
writeFileSync(root+'/apps.json',JSON.stringify({apps:[app]}),{mode:0o600});
const config={mode:'no-room',config:root+'/apps.json',ledger:root+'/usage.sqlite',supervisor:resolve('modules/server-media/.local/s5/build/supervisor'),'worker-binary':resolve('modules/server-media/.local/s5/build/worker'),cert:pki+'/server.pem',key:pki+'/server.key',ca:pki+'/ca.pem',trace:evidence+'/linux-controller.jsonl',seconds:45};
writeFileSync(root+'/controller.json',JSON.stringify(config),{mode:0o600});
const agent=new LinuxMediaAgent({mode:'no-room',controllerConfig:root+'/controller.json',fenceFile:root+'/fence.json'});
agent.on('event',record);const socket=connectServerAgent({endpoint:host.endpoint,ca:readFileSync(pki+'/ca.pem'),hostCapability:cap,agent});
let sender;
const source={async start(_,ingress){sender=new S3SourceAdapter(new FixtureSource(),ingress);sender.on('fault',e=>record({fault:e.message}));await sender.start();},async stop(){await sender?.stop();}};
const media=new ClassroomMedia({classroom,server,source});authority.setMedia(media);media.authorizeOpen();
let timer;
try{
 await wait(()=>server.socket?.connected);
 await media.start('explicit-synthetic-fixture');
 timer=setInterval(()=>{media.heartbeat();void media.tick().catch(e=>record({fault:e.message}));},500);
 const joined=await authority.admitJoin({classroomId:classroom.current().id,admissionId:randomBytes(32).toString('base64url'),studentId:'1',name:'Synthetic',socketId:'student'});assert.ok(joined.ok);
 const identity=Object.keys(classroom.current().sessions)[0],r=authority.sessionFor(classroom.current().id,identity);
 const reply=await authority.command({session:{sessionId:r.sessionId},socketId:'student',operationId:randomUUID(),operation:'mediaDemand',args:media.scope()});assert.ok(reply.ok,JSON.stringify(reply));
 await wait(()=>media.view(r).assignment);
 await wait(()=>events.some(e=>e.data?.event==='workerReceipt'&&e.data.op==='STATUS'&&e.data.frames>0));
 assert.equal(media.view(r).mode,'no-room');assert.equal(media.view(r).firstFrame,false);assert.ok(sender.stats.sent>0);
 const stopped=await media.stop('teacher-stop');assert.equal(stopped.cleanupConfirmed,true);
 assert.ok(!classroom.current().ended,'media stop preserves teaching');assert.equal(media.view(r).mustStop,true);
 assert.ok(events.some(e=>e.data?.event==='workerReceipt'&&e.data.op==='DRAIN'&&e.data.status==='STOPPED'&&e.data.frames>0));
 const summary={ok:true,actualClassroomAuthority:true,actualExistingSocketIOHostChannel:true,actualBSourceAdapter:true,syntheticEncoderInput:true,actualS5PrivateCapability:true,actualNativeLinuxWorker:true,realSDKJoined:false,studentRemotePlayback:false,encodedSent:sender.stats.sent,serverEnded:events.find(e=>e.data?.event==='controllerFinal')?.data,scope:media.scope()};
 writeFileSync(evidence+'/linux-composition.json',JSON.stringify(summary,null,2));console.log('S6_SUMMARY '+JSON.stringify(summary));
}finally{clearInterval(timer);await media.stop('test-finally');socket.disconnect();authority.close();await host.close();}
