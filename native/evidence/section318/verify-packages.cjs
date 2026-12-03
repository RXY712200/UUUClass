'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto'),{spawnSync}=require('child_process'),ZIP=require('jszip'),assert=require('assert/strict');
const repo=process.cwd(),E=require(path.join(repo,'packaging/windows/components.cjs')),channel=require(path.join(repo,'native/core/update-defaults.json')),out='D:/UUUClass-Releases/1.0.0/Section318-Repair',old='D:/UUUClass-Releases/1.0.0/Section315-Corrected/AtomGit-Upload',upload=out+'/AtomGit-Upload',unpack=path.join(repo,'.local/section303-recovery/innounp-tool/innounp.exe'),previous=require(path.join(repo,'native/evidence/section315/finalization.json')).attachments,sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{const roles=[];
 for(const role of ['teacher','student']){
  const name=`UUUCLASS-1.0.0-${role}-x64.components.json`,envelope=JSON.parse(fs.readFileSync(path.join(upload,name))),m=E.verifyEnvelope(envelope,channel,{role,version:'1.0.0'}),before=JSON.parse(fs.readFileSync(path.join(old,name))).manifest;
  for(const id of ['runtime','media'])assert.deepEqual(m.components.find(c=>c.id===id),before.components.find(c=>c.id===id));
  const a=m.components.find(c=>c.id==='application'),oldApp=before.components.find(c=>c.id==='application'),changed=a.files.filter(f=>JSON.stringify(f)!==JSON.stringify(oldApp.files.find(x=>x.path===f.path))).map(f=>f.path).sort();assert.deepEqual(changed,['core/app/packaging/windows/component-cli.cjs','core/app/packaging/windows/components.cjs','core/stage-manifest.json'].sort());
  const bytes=fs.readFileSync(path.join(upload,a.file));assert.equal(E.digest(bytes),a.sha512);const z=await ZIP.loadAsync(bytes);
  for(const f of ['components.cjs','component-cli.cjs'])assert.equal(sha(await z.file('core/app/packaging/windows/'+f).async('nodebuffer')),sha(fs.readFileSync('packaging/windows/'+f)));
  assert.equal(E.digest(fs.readFileSync(path.join(upload,m.bootstrap.file))),m.bootstrap.sha512);
  for(const kind of ['online','offline']){
   const exe=kind==='online'?path.join(upload,m.bootstrap.file):path.join(out,'Offline-Backup',role==='teacher'?'UUU课堂-教师端-Setup-x64.exe':'UUU课堂-学生端-Setup-x64.exe'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-repair-inspect-'));
   try{
    const masks=kind==='online'?[]:['*components.cjs','*component-cli.cjs','*update-defaults.json','*.uuuclass-components.json'];const r=spawnSync(unpack,['-x','-b','-q','-n','-d'+tmp,exe,...masks],{encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});assert.equal(r.status,0,r.stderr);
    const files=[];function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())walk(f);else files.push(f);}}walk(tmp);
    for(const name of ['components.cjs','component-cli.cjs'])assert.equal(sha(fs.readFileSync(files.find(f=>path.basename(f)===name))),sha(fs.readFileSync('packaging/windows/'+name)));
    const cfg=files.find(f=>path.basename(f)===(kind==='online'?'channel.json':'update-defaults.json'));assert.deepEqual(JSON.parse(fs.readFileSync(cfg)),channel);
    if(kind==='offline')assert.deepEqual(JSON.parse(fs.readFileSync(files.find(f=>path.basename(f)==='.uuuclass-components.json'))),envelope);
    else{
     const node=files.find(f=>path.basename(f)==='node.exe'),cli=files.find(f=>path.basename(f)==='component-cli.cjs');assert.equal(sha(fs.readFileSync(node)),sha(fs.readFileSync('.local/section318/failing-bootstrap/{tmp}/bootstrap/node.exe')));
     const result=spawnSync(node,[cli,'--command','recover','--root',`D:/UUUClass-318-Embedded-${role}`,'--role',role,'--channel',cfg,'--progress',path.join(out,'Evidence',role+'-embedded.status.ini'),'--diagnostic',path.join(out,'Evidence',role+'-embedded.log')],{encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(result.status,0,result.stderr);
    }
   }finally{fs.rmSync(tmp,{recursive:true,force:true});}
  }
  roles.push({role,productionSignature:true,changedApplicationFiles:changed,actualOnlineEmbeddedRecover:true,embeddedNodeMatchesFullPathTest:true,actualOfflineScriptsAndInventory:true,sharedIdentitiesUnchanged:true});
 }
 const attachments=fs.readdirSync(upload).map(file=>{const prev=previous.find(f=>f.file===file),shared=file.includes('-shared-'),b=shared?null:fs.readFileSync(path.join(upload,file)),hash=shared?prev.sha256:sha(b);return {file,bytes:fs.statSync(path.join(upload,file)).size,sha256:hash,action:prev?(prev.sha256===hash?'keep unchanged':'replace same-name attachment'):'upload new attachment'};});
 const obsolete=previous.filter(f=>!attachments.some(x=>x.file===f.file));const offline=fs.readdirSync(out+'/Offline-Backup').filter(f=>f.endsWith('.exe')).map(file=>{const b=fs.readFileSync(path.join(out,'Offline-Backup',file));return {file,bytes:b.length,sha256:sha(b)};});
 fs.writeFileSync(out+'/Evidence/finalization.json',JSON.stringify({productSource:'8055ee3cbc981680a5b3c85343b79e8a45f56b05',roles,attachments,obsolete,offline,interactiveInnoUacVerified:false,atomgitModified:false},null,2));console.log(JSON.stringify({roles,offline,obsolete:obsolete.map(f=>f.file)}));
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
