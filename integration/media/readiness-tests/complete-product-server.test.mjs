import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter, once} from "node:events";
import {spawn} from "node:child_process";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import http from "node:http";
import {Server} from "socket.io";
import {FormalPoolRuntime} from "../formal-runtime.mjs";
import {FormalMediaAgent} from "../formal-contract.mjs";
import {TeacherServerLink,connectServerAgent} from "../server-link.mjs";
import {ClassroomMedia} from "../coordinator.mjs";
import {schedulerAllowance} from "../s5-allowance.mjs";

const caps="x".repeat(43);
function pool(){
 const apps=Array.from({length:15},(_,i)=>{const slot=String(i+1).padStart(2,"0");return {slot,appId:"app-"+slot,room:"room-"+slot,publisherUserRef:"pub-"+slot,subscriberUserRef:"",tokenIssuerRef:"secret://issuer/"+slot,publisherCredentialRef:"secret://publisher/"+slot,status:"provisioned",capacity:8,budgetMinutes:300};});
 return {schema:"uuuclass.operator-provisioning/1",apps,allowance:{approvedAppIds:apps.map(a=>a.appId),mediaUnitConversion:"audio=1",expiryPolicy:"renew",overagePolicy:"prohibited"},server:{endpoint:"https://relay.invalid",port:443,route:"r",trustReference:"t",tokenIssuerEndpoint:"i"}};
}
const approvals={ownerApproved:true,providerContractApproved:true,accountPolicyApproved:true,assetRightsApproved:true,approvalId:"synthetic"};

test("production serialized FormalMediaAgent/FormalPoolRuntime/TeacherServerLink/ClassroomMedia with real Scheduler/SQLite",{timeout:20000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),"uuu-prod-"));
 const child=spawn(process.env.UUU_TEST_PYTHON||"python",["-u",fileURLToPath(new URL("../../../modules/server-media/tests/s5_formal_fixture.py",import.meta.url)),join(dir,"ledger"),"--deferred"],{stdio:["pipe","pipe","pipe"]});
 let buf="",readyResolve,client,httpServer,io;const readyP=new Promise(r=>readyResolve=r);const pending=new Map();let ready,native;
 child.stdout.on("data",b=>{buf+=b;let i;while((i=buf.indexOf("\n"))>=0){const line=buf.slice(0,i);buf=buf.slice(i+1);const e=JSON.parse(line);if(e.event==="fixtureReady"){ready=e;readyResolve(e);}else if(e.event==="grantRefused"){console.error("GRANT_REFUSED",JSON.stringify(e));}else if(e.event==="authorityReceipt"){const r=pending.get(e.request);if(r){pending.delete(e.request.request);r(e);}}else if(e.event==="schedulerEvent"){native?.emit("event",{...e.data,data:e.data});}}});
 t.after(async()=>{
   try{client?.close();}catch{}
   try{io?.close();}catch{}
   try{httpServer?.close();}catch{}
   child.stdin.end();
   const d=setTimeout(()=>child.kill(),3000);
   try{await Promise.race([once(child,"close"),new Promise(r=>setTimeout(r,3000))]);}finally{clearTimeout(d);rmSync(dir,{recursive:true,force:true});}
 });
 ready=await readyP;
 native=new EventEmitter();
 const command=q=>new Promise((resolve,reject)=>{const id=`q-${Math.random().toString(16).slice(2)}`;const timer=setTimeout(()=>{pending.delete(id);reject(Error("fixture timeout"));},5000);pending.set(id,e=>{clearTimeout(timer);resolve(e);});child.stdin.write(JSON.stringify({...q,request:id})+"\n");});
 native.command=command;
 native.handle=async f=>{
   if(f.op==="start"){
     const r=await command({op:"start",classroom:f.body.classroom,broadcast:f.body.broadcast,generation:f.body.broadcastGeneration});
     if(!r.ok)return {ok:false,reason:"scheduler start refused"};
     return {ok:true,ingress:{room:"synthetic",endpoint:"synthetic"},leaseExpiresAt:Date.now()+6000,broadcastDeadlineMs:ready.now+240000};
   }
   if(f.op==="command"&&f.body?.op==="demand"){
     const r=await command({op:"demand",viewer:f.body.viewer,classroom:f.body.classroom,session:f.body.session,generation:f.body.generation});
     return r.result||{ok:r.ok===true};
   }
   if(f.op==="renew")return {ok:true,leaseExpiresAt:Date.now()+6000};
   if(["stop","finishStop"].includes(f.op)){
     const r=await command({op:"stop"});
     return r.result||{ok:r.ok===true};
   }
   if(f.op==="retire")return {ok:true};
   return {ok:false,reason:"unsupported synthetic native op"};
 };
 const provider={kind:"verified-volcengine-server",async issue(r){return {appId:r.appId,roomId:r.roomId,userId:"u",streamId:"s",token:"t",expiresAtMs:r.expiresAtMs,privileges:r.role==="viewer"?["subscribe"]:["publish"]};},async retire(r){return {operationId:r.operationId,confirmed:true,reentryBlockedUntilMs:r.banUntilMs};}};
 const runtime=new FormalPoolRuntime({pool:pool(),provider,allowance:schedulerAllowance(command),agent:native,approvals,leaseMs:60000,capMs:3600000});
 const agent=new FormalMediaAgent({runtime,agent:native});
 httpServer=http.createServer();io=new Server(httpServer,{serveClient:false});await new Promise(r=>httpServer.listen(0,"127.0.0.1",r));const port=httpServer.address().port;
 const link=new TeacherServerLink({transport:{io},hostCapability:caps,ingressConfig:{endpoint:`https://127.0.0.1:${port}`}});
 client=connectServerAgent({endpoint:`http://127.0.0.1:${port}`,ca:"",hostCapability:caps,agent,allowLoopbackHttp:true});
 await Promise.race([once(client,"connect"),new Promise((_,rej)=>setTimeout(()=>rej(Error("socket connect timeout")),3000))]);
 const classroom={s:{classes:[{id:"class",ended:false,checks:[]}]},act:()=>{}};
 const source={start:async()=>{},stopCapture:async()=>{},stop:async()=>{}};
 const media=new ClassroomMedia({classroom,server:link,source,mode:"formal",grantMs:180000,leaseMs:6000,now:Date.now,idleSeconds:()=>0,endClassroom:()=>{}});
 media.authorizeOpen();
 await media.start("token");
 assert.equal(media.snapshot.state,"ingress-ready");
 const record={classroomId:"class",participantId:"v",sessionId:"session",generation:1,identityId:"v"};
 const initial=await media.command(record,"mediaDemand",{broadcast:media.broadcast,broadcastGeneration:media.generation});
 assert.ok(initial);
 const deadline=Date.now()+5000;
 while(!media.view(record).assignment&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
 const assignment=media.view(record).assignment;
 assert.match(assignment.worker, /^app-/);
 assert.ok(/^app-/.test(assignment.appId));
 runtime.publisherStreams.set(assignment.appId,"publisher-stream");runtime.publisherUsers.set(assignment.appId,"publisher-user");
 const grant=await media.grantForStudent(record);
 assert.ok(grant.expiresAtMs-Date.now()>120000);
 const binding=media.view(record).privateBinding;
 await assert.rejects(media.grantRenew(record,{localStopped:true}), /Current student media grant required/);
 await media.grantRenew(record,{id:grant.id,binding,localStopped:true});
 await media.tick();
 await media.stop("test-stop");
 const ledger=(await command({op:"inspect"})).result;
 assert.equal(ledger.workers,0);
 assert.equal(ledger.viewers,0);
 assert.ok(ledger.charges>0);
 client.close();
 console.log("S5_PRODUCTION_WIRE",JSON.stringify({fixtureOnly:true,actualScheduler:true,sqlite:true,worker:assignment.worker,appId:assignment.appId,grantMs:grant.expiresAtMs-Date.now(),rtcJoined:false,stopped:true,workers:ledger.workers}));
});
