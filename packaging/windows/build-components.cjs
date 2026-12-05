'use strict';
// Deterministic ZIP grouping from the actual role publish trees. Never publishes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ZIP=require('jszip');
const {digest,relative,semver}=require('./components.cjs');
function inventory(root,prefix=''){const list=[];for(const d of fs.readdirSync(path.join(root,prefix),{withFileTypes:true})){const name=(prefix?prefix+'/':'')+d.name;if(d.isSymbolicLink())throw Error('Publish reparse entry');if(d.isDirectory())list.push(...inventory(root,name));else if(d.isFile())list.push(relative(name));else throw Error('Non-file publish member');}return list.sort();}
function fileRecord(root,name){const data=fs.readFileSync(path.join(root,name));return {path:name,size:data.length,sha512:digest(data)};}
function group(name){if(name.startsWith('media-runtime/'))return 'media';if(name.startsWith('core/app/node_modules/')||name==='core/node.exe'||(!name.includes('/')&&!/^UUUClass\.Native\.|^UpdateHandoff\.exe$/.test(name)))return 'runtime';return 'application';}
async function build({trees,out,version,tag='v'+version,privateKey,fixtureOnly=false,privateTrial=false,bootstrapFiles}){
 semver(version);if(!/^[vV]?\d+\.\d+\.\d+$/.test(tag)||tag.replace(/^[vV]/,'')!==version)throw Error('Release tag/version mismatch');
 fs.mkdirSync(out,{recursive:true});const byRole={};
 for(const role of ['teacher','student']){
  const root=trees[role],files=inventory(root);
  if(files.some(f=>/\.(pem|key|pfx|uuuconfig|log)$/i.test(f)||/(^|\/)(owner|host|server-profiles|classroom|maintenance)\.(json|uuuconfig)$/i.test(f)))throw Error('Private configuration in publish tree');
  if(!privateTrial&&files.some(f=>f.startsWith('media-runtime/sdk/')||f.endsWith('.uuuruntime')||(f.endsWith('/rtc-receiver.exe')&&!f.startsWith('core/runtime-assets/native/'))))throw Error('Restricted media in public payload');
  byRole[role]={root,groups:Object.fromEntries(['runtime','media','application'].map(id=>[id,files.filter(f=>group(f)===id).map(f=>fileRecord(root,f))]))};
 }
 const shared={};for(const id of ['runtime','media'])shared[id]=JSON.stringify(byRole.teacher.groups[id])===JSON.stringify(byRole.student.groups[id]);
 const built=new Map(),artifacts=[],manifests={};
 for(const role of ['teacher','student']){
  const components=[];
  for(const id of ['runtime','media','application']){
   const files=byRole[role].groups[id];if(!files.length)continue;
   const identity=(shared[id]?'shared':role)+'-'+id;let record=built.get(identity);
   // Reuse an already signed, byte-verified archive only if the clean tree's
   // complete inventory matches. This avoids recompressing unchanged runtimes.
   if(!record){try{
    const prior=JSON.parse(fs.readFileSync(path.join(out,`UUUCLASS-${version}-${role}-x64.components.json`)));
    if(!crypto.verify(null,Buffer.from(JSON.stringify(prior.manifest)),crypto.createPublicKey(privateKey),Buffer.from(prior.signature,'base64')))throw Error('Untrusted previous output');
    const old=prior.manifest.components.find(c=>c.id===id);
    if(old&&JSON.stringify(old.files)===JSON.stringify(files)&&/^UUUCLASS-[A-Za-z0-9-]+\.zip$/.test(old.file)){
     const bytes=fs.readFileSync(path.join(out,old.file));if(bytes.length===old.size&&digest(bytes)===old.sha512){record=old;built.set(identity,record);artifacts.push({file:record.file,bytes:record.size,sha512:record.sha512,privateTrial});}
    }
   }catch{ /* changed or unavailable output is rebuilt from the clean tree */ }}

   if(!record){const zip=new ZIP();for(const f of files)zip.file(f.path,fs.readFileSync(path.join(byRole[role].root,f.path)),{date:new Date('1980-01-01T00:00:00Z'),createFolders:false,unixPermissions:0o100644});
    const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:6},platform:'UNIX'});
    const sha512=digest(bytes),suffix=crypto.createHash('sha256').update(bytes).digest('hex').slice(0,16),file=`UUUCLASS-x64-${identity}-${suffix}.zip`;
    fs.writeFileSync(path.join(out,file),bytes);record={id,requires:id==='application'?['runtime',...(byRole[role].groups.media.length?['media']:[])]:[],file,size:bytes.length,sha512,files};built.set(identity,record);artifacts.push({file,bytes:bytes.length,sha512,privateTrial});
   }
   components.push(record);
  }
  const bootstrap=fs.readFileSync(bootstrapFiles[role]);const bootstrapName=`UUUCLASS-Online-${role}-x64.exe`;fs.copyFileSync(bootstrapFiles[role],path.join(out,bootstrapName));
  const manifest={schema:'uuuclass.components/1',bootstrapMin:1,tag,version,role,arch:'x64',fixtureOnly,privateTrial,components,bootstrap:{file:bootstrapName,protocol:1,size:bootstrap.length,sha512:digest(bootstrap)}};
  const envelope={manifest,signature:crypto.sign(null,Buffer.from(JSON.stringify(manifest)),privateKey).toString('base64')};
  const name=`UUUCLASS-${version}-${role}-x64.components.json`;fs.writeFileSync(path.join(out,name),JSON.stringify(envelope));manifests[role]=name;
 }
 const result={version,tag,fixtureOnly,privateTrial,shared,artifacts,manifests};fs.writeFileSync(path.join(out,'release-inventory.json'),JSON.stringify(result,null,2));return result;
}
module.exports={inventory,build};
if(require.main===module){const args=process.argv.slice(2);if(args.length!==6)throw Error('usage: build-components <teacher-tree> <student-tree> <out> <version> <private-key-file> <bootstrap-dir>');build({trees:{teacher:args[0],student:args[1]},out:args[2],version:args[3],privateKey:fs.readFileSync(args[4]),fixtureOnly:process.env.UUUCLASS_COMPONENT_TEST==='1',privateTrial:process.env.UUUCLASS_PRIVATE_TRIAL==='1',bootstrapFiles:Object.fromEntries(['teacher','student'].map(r=>[r,path.join(args[5],`UUUCLASS-Online-${r}-x64.exe`)]))}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.message);process.exitCode=1;});}
