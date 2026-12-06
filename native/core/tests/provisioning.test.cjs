'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),ZIP=require('jszip');
const p=require('../provisioning.cjs');
const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
const key=publicKey.export({format:'pem',type:'spki'});
async function archive(change=()=>{},extra=false){const files=[{path:'native/rtc-receiver.exe',data:Buffer.from('receiver')},{path:'sdk/bin/x64/VolcEngineRTC.dll',data:Buffer.from('sdk')}];const m={schema:'uuuclass.runtime/1',id:'volcengine-windows-x64',version:'1.0.0',platform:'win32',arch:'x64',receiverProtocol:1,sdkVersion:'3.60.107.2100',files:files.map(f=>({path:f.path,bytes:f.data.length,sha256:p.sha(f.data)}))};change(m);const z=new ZIP();for(const f of files)z.file(f.path,f.data);z.file('manifest.json',JSON.stringify({manifest:m,signature:crypto.sign(null,Buffer.from(JSON.stringify(m)),privateKey).toString('base64')}));if(extra)z.file('evil.exe','bad');return z.generateAsync({type:'nodebuffer'});}
test('signed runtime imports, sharing, persistence and failed replacement',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-provision-')),root=path.join(tmp,'shared'),dataDir=path.join(tmp,'teacher');try{
 const bytes=await archive(),file=path.join(tmp,'media.uuuruntime');fs.writeFileSync(file,bytes);
 await p.importFile(file,{role:'teacher',root,key,dataDir});const first=p.trustedRuntime({root,key});assert.ok(first);assert.equal(first.manifest.arch,'x64');
 await p.importFile(file,{role:'student',root,key,dataDir:path.join(tmp,'student')});assert.equal(p.trustedRuntime({root,key}).root,first.root);
 // Simulate ordinary installer repair/update replacing its own tree only.
 const app=path.join(tmp,'program');fs.mkdirSync(app);fs.writeFileSync(path.join(app,'old'),'old');fs.rmSync(app,{recursive:true});fs.mkdirSync(app);assert.ok(p.trustedRuntime({root,key}));
 const bad=await archive(m=>m.arch='arm64');fs.writeFileSync(file,bad);await assert.rejects(p.importFile(file,{role:'student',root,key}),/不兼容/);assert.equal(p.trustedRuntime({root,key}).root,first.root);
 await assert.rejects(p.runtimeBytes(bytes,{key:crypto.generateKeyPairSync('ed25519').publicKey}),/签名/);
 await assert.rejects(p.runtimeBytes(await archive(()=>{},true),{key}),/未授权/);
 const z=await ZIP.loadAsync(bytes);z.file('sdk/bin/x64/VolcEngineRTC.dll','changed');await assert.rejects(p.runtimeBytes(await z.generateAsync({type:'nodebuffer'}),{key}));
 fs.writeFileSync(path.join(first.root,'sdk','extra.dll'),'untrusted');assert.equal(p.trustedRuntime({root,key}),null);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('combined teacher import and student runtime-only extraction',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-modules-'));try{
 const raw={schema:'uuuclass.server-profile/1',selectedId:'profile001',profiles:[{id:'profile001',name:'课堂',mode:'volcengine-vps',endpoint:'https://example.invalid'}],ownerOperations:{apps:[{appKey:'server-only'}]}};
 const z=new ZIP();z.file('owner.uuuconfig',JSON.stringify(raw));z.file('volcengine-windows-x64.uuuruntime',await archive());const file=path.join(tmp,'combined.zip');fs.writeFileSync(file,await z.generateAsync({type:'nodebuffer'}));
 let saved;await p.importFile(file,{role:'teacher',root:path.join(tmp,'runtime'),key,dataDir:path.join(tmp,'teacher'),importConfig:v=>{saved=v;}});assert.ok(saved);assert.ok(!saved.includes('server-only'));assert.ok(!saved.includes('ownerOperations'));
 let called=false;const studentData=path.join(tmp,'student');const result=await p.importFile(file,{role:'student',root:path.join(tmp,'runtime'),key,dataDir:studentData,importConfig:()=>{called=true;}});assert.equal(called,false);assert.equal(result.configuration,false);assert.equal(fs.existsSync(studentData),false);
 const single=path.join(tmp,'owner.uuuconfig');fs.writeFileSync(single,JSON.stringify(raw));await assert.rejects(p.importFile(single,{role:'student',root:tmp,key}),/学生端/);
 await p.importFile(single,{role:'teacher',dataDir:path.join(tmp,'teacher'),importConfig:v=>{saved=v;}});assert.equal(JSON.parse(saved).profiles.length,1);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
