'use strict';
// Refresh only changed application code after a JS-only correction. Existing
// signed application snapshots restore the exact product/role version; shared
// runtime/media archives are reused only after full inventory/hash comparison.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ZIP=require('jszip');
const {build}=require('./build-components.cjs'),{digest,relative}=require('./components.cjs');
async function refresh(root,delivery,keyFile){
 const privateKey=fs.readFileSync(keyFile),snapshots={};
 for(const version of ['1.0.0','1.0.1'])for(const role of ['teacher','student']){
  const out=path.join(delivery,'releases','v'+version),envelope=JSON.parse(fs.readFileSync(path.join(out,`UUUCLASS-${version}-${role}-x64.components.json`)));
  if(!crypto.verify(null,Buffer.from(JSON.stringify(envelope.manifest)),crypto.createPublicKey(privateKey),Buffer.from(envelope.signature,'base64')))throw Error('Untrusted application snapshot');
  const c=envelope.manifest.components.find(c=>c.id==='application'),bytes=fs.readFileSync(path.join(out,c.file));if(digest(bytes)!==c.sha512)throw Error('Snapshot archive mismatch');snapshots[version+role]={c,zip:await ZIP.loadAsync(bytes)};
 }
 for(const version of ['1.0.0','1.0.1']){
  for(const role of ['teacher','student']){
   const publish=path.join(root,'native/publish',role),{c,zip}=snapshots[version+role];
   for(const f of c.files){relative(f.path);const bytes=await zip.file(f.path).async('nodebuffer');if(bytes.length!==f.size||digest(bytes)!==f.sha512)throw Error('Snapshot file mismatch');const target=path.join(publish,f.path);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);}
   for(const name of ['components.cjs','component-cli.cjs','atomgit-resolver.cjs'])fs.copyFileSync(path.join(root,'packaging/windows',name),path.join(publish,'core/app/packaging/windows',name));
   fs.copyFileSync(path.join(root,'native/core/update-ops.cjs'),path.join(publish,'core/update-ops.cjs'));
   fs.copyFileSync(path.join(root,'native/core/stage-manifest.json'),path.join(publish,'core/stage-manifest.json'));
  }
  await build({trees:{teacher:path.join(root,'native/publish/teacher'),student:path.join(root,'native/publish/student')},out:path.join(delivery,'releases','v'+version),version,privateKey,fixtureOnly:true,privateTrial:true,bootstrapFiles:Object.fromEntries(['teacher','student'].map(role=>[role,path.join(delivery,'online-installers',`UUUCLASS-Online-${role}-x64.exe`)]))});
 }
 console.log('Refreshed signed application components and bootstraps; verified shared runtime/media reused.');
}
if(require.main===module)refresh(...process.argv.slice(2).map(p=>path.resolve(p))).catch(e=>{console.error(e);process.exitCode=1;});
