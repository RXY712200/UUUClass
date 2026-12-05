'use strict';
// Run using the packaged Node: verify-product.cjs <teacher tree> <student tree> <disposable data> <fixture cert> <fixture key>.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [teacherTree,studentTree,data,cert,key]=process.argv.slice(2);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 fs.mkdirSync(data,{recursive:true});
 const teacher=await require(path.join(teacherTree,'core/teacher.cjs')).startTeacherCore({dataDir:path.join(data,'teacher'),version:'1.1.0',options:{tlsCert:cert,tlsKey:key,transportHost:'127.0.0.1'},send:()=>{}});
 let student;
 try{
  await teacher.ops.command({op:'create',args:{title:'325 verification'}});
  await teacher.ops.command({op:'importRoster',args:{records:[{id:'001',name:'First'},{id:'002',name:'Second'}]}});
  const bundle=await teacher.ops['join-bundle']();
  const start=()=>require(path.join(studentTree,'core/student.cjs')).startStudentCore({dataDir:path.join(data,'student'),version:'1.1.0',send:()=>{}});
  student=await start();await student.ops['import-join']({value:JSON.stringify(bundle)});
  const joined=await student.ops.command({op:'join',args:{id:'001',name:'First'}});
  const id=joined.identity.id;assert.equal(id,'001');assert.equal(joined.identity.studentId,'001');assert.equal(joined.identity.name,'First');
  let state=await teacher.ops.command({op:'state'});assert.equal(state.classes.at(-1).liveConnections[id],true);
  await student.ops.command({op:'activity',args:{windowPresent:false}});await student.ops.command({op:'state'});
  state=await teacher.ops.command({op:'state'});assert.equal(state.classes.at(-1).windowPresence[id],false);
  await student.ops.shutdown();student=null;await wait(300);
  state=await teacher.ops.command({op:'state'});assert.equal(state.classes.at(-1).liveConnections[id],undefined);assert.ok(state.classes.at(-1).sessions[id]);
  student=await start();await student.ops['import-join']({value:JSON.stringify(bundle)});await student.ops.command({op:'join',args:{id:'001',name:'First'}});
  for(let n=0;n<15&&student.proxy.status().phase!=='ready';n++){await wait(200);await student.ops.command({op:'state'});}
  state=await teacher.ops.command({op:'state'});assert.equal(state.classes.at(-1).liveConnections[id],true);
  await student.ops.shutdown();student=null;
  student=await require(path.join(studentTree,'core/student.cjs')).startStudentCore({dataDir:path.join(data,'second'),version:'1.1.0',send:()=>{}});
  await student.ops['import-join']({value:JSON.stringify(bundle)});
  const second=await student.ops.command({op:'join',args:{id:'002',name:'Second'}});assert.notEqual(second.identity.id,id);
  state=await teacher.ops.command({op:'state'});assert.equal(state.classes.at(-1).liveConnections[second.identity.id],true);
  console.log(JSON.stringify({actualPackagedTLS:true,join:true,leadingZeroId:true,disconnectRetainsSession:true,resumeSameIdentity:true,secondIdentity:true,windowPresenceSeparate:true}));
 }finally{if(student)await student.ops.shutdown();await teacher.ops.shutdown({promptStatistics:false});}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});




