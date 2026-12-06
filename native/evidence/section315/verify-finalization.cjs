'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os'),{spawnSync}=require('child_process'),ZIP=require('jszip');
const repo=process.cwd(),E=require(path.join(repo,'packaging/windows/components.cjs')),channel=require(path.join(repo,'native/core/update-defaults.json'));
const base='D:/UUUClass-Releases/1.0.0',out=base+'/Section315-Corrected',upload=out+'/AtomGit-Upload',old=base+'/AtomGit-Upload',oldRecords=JSON.parse(fs.readFileSync(base+'/Download-Verification/results.json')).records;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{const roles=[];
for(const role of ['teacher','student']){
 const name=`UUUCLASS-1.0.0-${role}-x64.components.json`,prev=JSON.parse(fs.readFileSync(path.join(old,name))),next=JSON.parse(fs.readFileSync(path.join(upload,name))),m=E.verifyEnvelope(next,channel,{role,version:'1.0.0',tag:'v1.0.0'});E.verifyEnvelope(prev,channel,{role,version:'1.0.0'});
 for(const id of ['runtime','media']){const a=prev.manifest.components.find(c=>c.id===id),b=m.components.find(c=>c.id===id);if(JSON.stringify(a)!==JSON.stringify(b)||fs.statSync(path.join(upload,b.file)).size!==b.size)throw Error('Unexpected shared-component change');}
 const a=prev.manifest.components.find(c=>c.id==='application'),b=m.components.find(c=>c.id==='application');const changed=b.files.filter(f=>JSON.stringify(f)!==JSON.stringify(a.files.find(x=>x.path===f.path))).map(f=>f.path);if(a.files.length!==b.files.length||JSON.stringify(changed)!==JSON.stringify(['core/update-defaults.json']))throw Error('Unexpected application changes: '+changed);
 const bytes=fs.readFileSync(path.join(upload,b.file));if(bytes.length!==b.size||E.digest(bytes)!==b.sha512)throw Error('Application archive mismatch');const z=await ZIP.loadAsync(bytes),cfg=JSON.parse(await z.file('core/update-defaults.json').async('string'));if(JSON.stringify(cfg)!==JSON.stringify(channel))throw Error('Application channel mismatch');
 const bootstrap=fs.readFileSync(path.join(upload,m.bootstrap.file));if(bootstrap.length!==m.bootstrap.size||E.digest(bootstrap)!==m.bootstrap.sha512)throw Error('Bootstrap binding mismatch');
 for(const kind of ['online','offline']){
  const exe=kind==='online'?path.join(upload,m.bootstrap.file):path.join(out,'Offline-Backup',role==='teacher'?'UUU课堂-教师端-Setup-x64.exe':'UUU课堂-学生端-Setup-x64.exe');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-cdn-exe-'));
  try{const masks=kind==='online'?['*channel.json']:['*update-defaults.json','*.uuuclass-components.json'];const r=spawnSync(path.join(repo,'.local/section303-recovery/innounp-tool/innounp.exe'),['-x','-b','-q','-n','-d'+tmp,exe,...masks],{encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});if(r.status!==0)throw Error('EXE config extraction failed');
   const files=[];function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory())walk(f);else files.push(f);}}walk(tmp);const cfgPath=files.find(f=>path.basename(f)===(kind==='online'?'channel.json':'update-defaults.json'));if(!cfgPath||JSON.stringify(JSON.parse(fs.readFileSync(cfgPath)))!==JSON.stringify(channel))throw Error('Actual EXE channel mismatch');
   if(kind==='offline'){const inv=files.find(f=>path.basename(f)==='.uuuclass-components.json');if(!inv||JSON.stringify(JSON.parse(fs.readFileSync(inv)))!==JSON.stringify(next))throw Error('Offline signed inventory mismatch');}
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
 }
 roles.push({role,changedApplicationFiles:changed,productionSignature:true,bootstrapHashBound:true,actualOnlineAndOfflineChannelVerified:true,sharedRuntimeAndMediaIdentitiesUnchanged:true});
}
const files=fs.readdirSync(upload).map(file=>{const previous=oldRecords.find(r=>r.file===file),bytes=previous&&file.includes('-shared-')?null:fs.readFileSync(path.join(upload,file)),sha256=bytes?hash(bytes):previous.originalSha256;return {file,bytes:bytes?bytes.length:fs.statSync(path.join(upload,file)).size,sha256,action:previous?(previous.originalSha256===sha256?'keep unchanged':'replace same-name attachment'):'upload new attachment',previousSha256:previous?.originalSha256};});
const obsolete=oldRecords.filter(r=>!files.some(f=>f.file===r.file)).map(r=>({file:r.file,bytes:r.bytes,sha256:r.originalSha256,action:'remove only after corrected manifests and all referenced assets are present'}));
const offline=fs.readdirSync(out+'/Offline-Backup').filter(n=>n.endsWith('.exe')).map(file=>{const b=fs.readFileSync(path.join(out,'Offline-Backup',file));return {file,bytes:b.length,sha256:hash(b)};});
const result={productSource:'522874dcf6e006a889173825ba2d6364d4d879ce',version:'1.0.0',roles,attachments:files,obsolete,offline,privateKitRegenerated:false,unchangedDependenciesRebuilt:false,ciRun:false,publishedReleaseModified:false};fs.writeFileSync(out+'/Evidence/finalization.json',JSON.stringify(result,null,2));console.log(JSON.stringify({roles,attachments:files.map(f=>({file:f.file,action:f.action})),obsolete:obsolete.map(f=>f.file)}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});

