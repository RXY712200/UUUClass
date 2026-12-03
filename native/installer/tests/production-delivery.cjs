'use strict';
// Non-interactive verification of prepared assets. Does not run an installer.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process'),ZIP=require('jszip');
const {verifyEnvelope,digest}=require('../../../packaging/windows/components.cjs');
const root=process.argv[2],unpack=process.argv[3],repo=path.resolve(__dirname,'../../..');
if(!root||!unpack)throw Error('usage: node production-delivery.cjs <delivery-root> <innounp.exe>');
async function main(){
 const channel=JSON.parse(fs.readFileSync(path.join(repo,'native/core/update-defaults.json'))),upload=path.join(root,'AtomGit-Upload'),cache=new Map(),roles=[];
 if(channel.fixtureOnly||channel.privateTrial||channel.apiBase!=='https://api.atomgit.com/api/v5/repos/Phoenix3084/UUUClass/releases')throw Error('Non-production channel');
 for(const role of ['teacher','student']){
  const envelope=JSON.parse(fs.readFileSync(path.join(upload,`UUUCLASS-1.0.0-${role}-x64.components.json`))),m=verifyEnvelope(envelope,channel,{role,version:'1.0.0',tag:'v1.0.0'});
  let count=0;
  for(const c of m.components){let zip=cache.get(c.file);if(!zip){const b=fs.readFileSync(path.join(upload,c.file));if(b.length!==c.size||digest(b)!==c.sha512)throw Error('Component bytes mismatch');zip=await ZIP.loadAsync(b);cache.set(c.file,zip);}
   for(const f of c.files){if(/(^|\/)(sdk\/|rtc-receiver\.exe$)|\.(uuuconfig|pem|key|crt|pfx)$/i.test(f.path))throw Error('Private/restricted public member');const entry=zip.file(f.path);if(!entry||entry._data.uncompressedSize!==f.size)throw Error('Component member mismatch');count++;}
   const defaults=zip.file('core/update-defaults.json');if(defaults&&JSON.parse(await defaults.async('string')).publicKeyPem!==channel.publicKeyPem)throw Error('Role trust mismatch');
  }
  const bootstrap=fs.readFileSync(path.join(upload,m.bootstrap.file));if(bootstrap.length!==m.bootstrap.size||digest(bootstrap)!==m.bootstrap.sha512)throw Error('Bootstrap mismatch');
  const offline=fs.readdirSync(path.join(root,'Offline-Backup')).find(n=>n.endsWith('.exe')&&n.includes(role==='teacher'?'教师':'学生'));if(!offline)throw Error('Offline role missing');
  const listings=[];
  for(const [kind,file] of [['online',path.join(upload,m.bootstrap.file)],['offline',path.join(root,'Offline-Backup',offline)]]){
   const result=spawnSync(unpack,['-s','-u',file],{encoding:'utf8',maxBuffer:16*1024*1024,windowsHide:true});if(result.status!==0)throw Error('Installer content listing failed');const list=result.stdout;
   if(/\{app\}\\media-runtime\\sdk\\|\\rtc-receiver\.exe|release-private\.pem|\\owner\.uuuconfig/i.test(list))throw Error('Private material in installer');
   if(kind==='offline'&&(!list.includes('provisioning.cjs')||!list.includes('.uuuclass-components.json')))throw Error('Offline provisioning/inventory missing');
   if(kind==='online'&&!list.includes('channel.json'))throw Error('Bootstrap trust missing');
   const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'uuu-inspect-'));
   try {
    const extracted=spawnSync(unpack,['-x','-b','-q','-n','-d'+temp,file,kind==='online'?'*channel.json':'*update-defaults.json'],{encoding:'utf8',maxBuffer:1024*1024,windowsHide:true});
    if(extracted.status!==0)throw Error('Packaged trust extraction failed');
    function find(dir){for(const d of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,d.name);if(d.isDirectory()){const v=find(f);if(v)return v;}else if(d.name===(kind==='online'?'channel.json':'update-defaults.json'))return f;}}
    const trustFile=find(temp);if(!trustFile||JSON.parse(fs.readFileSync(trustFile)).publicKeyPem!==channel.publicKeyPem)throw Error('Actual EXE publisher trust mismatch');
   }finally{fs.rmSync(temp,{recursive:true,force:true});}
   listings.push({kind,listed:true,privateRuntimeExcluded:true,actualEmbeddedProductionKey:true});
  }
  roles.push({role,version:m.version,files:count,productionSignature:true,installerContents:listings});
 }
 const result={roles,uniqueArchives:cache.size,actualInstallation:false,rtcRoomJoined:false};fs.writeFileSync(path.join(root,'Evidence','package-verification.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
