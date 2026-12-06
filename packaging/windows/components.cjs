'use strict';
// One signed contract and one transaction engine for online setup and app updates.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const ZIP = require('jszip');
const { ATOMGIT_API_BASE, fetchJson, latestStableRelease, releaseAttachmentUrl, downloadArtifact } = require('./atomgit-resolver.cjs');
const SCHEMA = 'uuuclass.components/1', BOOTSTRAP = 1, MAX_BYTES = 512 * 1024 * 1024;
const INVENTORY = '.uuuclass-components.json';
const digest = bytes => crypto.createHash('sha512').update(bytes).digest('base64');
function relative(value) {
  if (typeof value !== 'string' || value.length > 240 || value !== value.normalize('NFC') || value.includes('\\') || /[<>"|?*:\x00-\x1f]/.test(value)) throw Error('Unsafe installed path');
  const parts = value.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)) || parts[0].toLowerCase().startsWith('.uuuclass')) throw Error('Unsafe installed path');
  return value;
}
function contained(root, name) {
  const file = path.resolve(root, relative(name));
  if (!file.startsWith(path.resolve(root) + path.sep)) throw Error('Path escaped root');
  noLinks(file); return file;
}
function noLinks(file) {
  let current = path.resolve(file);
  for (;;) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw Error('Reparse/symlink path refused');
    const parent = path.dirname(current); if (parent === current) break; current = parent;
  }
}
function semver(v) { if (typeof v !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v) || v.split('.').some(n=>!Number.isSafeInteger(Number(n)))) throw Error('Invalid version');return v.split('.').map(Number); }
function compare(a,b) { const x=semver(a),y=semver(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i]?1:-1;return 0; }
function channelOptions(channel, signal) {
  const test = channel.fixtureOnly === true;
  const base = channel.apiBase || ATOMGIT_API_BASE;
  if (base !== ATOMGIT_API_BASE && !(test && /^http:\/\/127\.0\.0\.1:\d+\/api\/v5\/repos\/Phoenix3084\/UUUClass\/releases$/.test(base))) throw Error('Unofficial release origin');
  if (!channel.publicKeyPem) throw Error('Publisher trust key is not configured; publication pending');
  if (crypto.createPublicKey(channel.publicKeyPem).asymmetricKeyType !== "ed25519") throw Error("Ed25519 trust key required");
  return {apiBase:base, allowedHosts:test?['127.0.0.1']:['api.atomgit.com',...(channel.allowedDownloadHosts||[]).filter(host=>typeof host==='string'&&/^[a-z0-9.-]+$/.test(host)&&!host.includes('..'))], allowInsecureHttp:test,
    fetchImpl:(url,options={})=>fetch(url,{...options,signal:signal?AbortSignal.any([signal,options.signal].filter(Boolean)):options.signal})};
}
function verifyEnvelope(envelope, channel, {role,tag,version}={}) {
  const m=envelope?.manifest;
  if (!m || !crypto.verify(null,Buffer.from(JSON.stringify(m)),channel.publicKeyPem,Buffer.from(envelope.signature||'','base64'))) throw Error('Untrusted component manifest');
  if (m.schema!==SCHEMA || m.bootstrapMin!==BOOTSTRAP || !['teacher','student'].includes(m.role) || m.arch!=='x64' || m.role!==role || !/^[vV]?\d+\.\d+\.\d+$/.test(m.tag) || m.tag.replace(/^[vV]/,'')!==m.version || (tag&&m.tag!==tag) || (version&&m.version!==version)) throw Error('Incompatible component role/tag/schema/bootstrap');
  semver(m.version);
  if ((m.fixtureOnly===true)!==(channel.fixtureOnly===true) || (m.privateTrial===true && channel.privateTrial!==true)) throw Error('Private/test channel mismatch');
  const seen=new Set(),ids=new Set();let total=0;
  if (!Array.isArray(m.components) || !m.components.length || m.components.length>6) throw Error('Component bound');
  for (const c of m.components) {
    if (!/^[a-z][a-z0-9-]{0,40}$/.test(c.id)||ids.has(c.id)) throw Error('Component identity conflict');ids.add(c.id);
    archive(c);
    if (!Array.isArray(c.files)||!c.files.length||c.files.length>20000)throw Error('File inventory bound');
    for (const f of c.files) {
      relative(f.path);const key=f.path.toLowerCase();if(seen.has(key))throw Error('Duplicate/conflicting installed path');seen.add(key);
      if(!Number.isSafeInteger(f.size)||f.size<0||f.size>MAX_BYTES||!validHash(f.sha512))throw Error('Invalid expected file');total+=f.size;
    }
  }
  const paths=[...seen].sort();for(let i=1;i<paths.length;i++)if(paths[i].startsWith(paths[i-1]+'/'))throw Error('Conflicting parent/file path');
  if(total>3*1024*1024*1024 || seen.size>20000)throw Error('Payload bound');
  for(const c of m.components)if(!Array.isArray(c.requires)||c.requires.some(id=>id===c.id||!ids.has(id)))throw Error('Missing dependency');
  const visiting=new Set(),done=new Set();function visit(id){if(visiting.has(id))throw Error('Dependency cycle');if(done.has(id))return;visiting.add(id);for(const dep of m.components.find(c=>c.id===id).requires)visit(dep);visiting.delete(id);done.add(id);}for(const id of ids)visit(id);
  archive(m.bootstrap);
  if(m.bootstrap.file!==`UUUCLASS-Online-${m.role}-x64.exe`||m.bootstrap.protocol!==BOOTSTRAP)throw Error('Unsupported bootstrap identity');
  return m;
}
function validHash(h){return typeof h==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(h);}
function archive(c){if(!c||!/^[A-Za-z0-9._-]{1,180}$/.test(c.file)||!Number.isSafeInteger(c.size)||c.size<1||c.size>MAX_BYTES||!validHash(c.sha512))throw Error('Invalid archive identity/length/hash');}
async function hashFile(file,signal){noLinks(file);const h=crypto.createHash('sha512');for await(const b of fs.createReadStream(file,{signal}))h.update(b);return h.digest('base64');}
async function matches(root,f,signal){try{const file=contained(root,f.path);return fs.statSync(file).isFile()&&fs.statSync(file).size===f.size&&await hashFile(file,signal)===f.sha512;}catch(error){if(signal?.aborted)throw error;return false;}}
async function checkFiles(root,files,signal,stopOnMissing=false){
  const results=new Array(files.length);let cursor=0,error,missing=false;
  const worker=async()=>{while(!error&&!(stopOnMissing&&missing)){const index=cursor++;if(index>=files.length)return;try{results[index]=await matches(root,files[index],signal);if(!results[index])missing=true;}catch(e){error=e;}}};
  await Promise.all(Array.from({length:Math.min(8,files.length)},worker));if(error)throw error;return results;
}
async function verifyTree(root,m,signal){const files=m.components.flatMap(c=>c.files),results=await checkFiles(root,files,signal);const failed=results.indexOf(false);if(failed>=0)throw Error('Payload verification failed: '+files[failed].path);return true;}
function readInstalled(root,channel,role){try{const e=JSON.parse(fs.readFileSync(path.join(root,INVENTORY),'utf8'));return {envelope:e,manifest:verifyEnvelope(e,channel,{role})};}catch{return null;}}
async function resolveRelease(channel,role,signal){
  const net=channelOptions(channel,signal),release=await latestStableRelease(net);
  const file=`UUUCLASS-${release.version}-${role}-x64.components.json`;
  const {text}=await fetchJson({...net,url:releaseAttachmentUrl(release.tag,file,net.apiBase),maxBytes:8*1024*1024,timeoutMs:10000});
  const envelope=JSON.parse(text);const manifest=verifyEnvelope(envelope,channel,{role,...release});return {envelope,manifest,net};
}
async function getArchive(c,tag,cache,net,signal,onProgress){
  signal?.throwIfAborted();fs.mkdirSync(cache,{recursive:true});noLinks(cache);
  const file=path.join(cache,crypto.createHash('sha256').update(c.sha512).digest('hex')+path.extname(c.file));
  onProgress?.({phase:'verify'});if(fs.existsSync(file)&&fs.statSync(file).size===c.size&&await hashFile(file,signal)===c.sha512)return {file,bytes:0,cached:true};
  const partial=file+'.'+crypto.randomUUID()+'.partial';
  try{await downloadArtifact({...net,url:releaseAttachmentUrl(tag,c.file,net.apiBase),expected:c,targetPath:partial,maxBytes:MAX_BYTES,timeoutMs:120000,overallTimeoutMs:150000,retries:1,onProgress});signal?.throwIfAborted();if(fs.statSync(partial).size!==c.size||await hashFile(partial,signal)!==c.sha512)throw Error('Stored archive mismatch');fs.renameSync(partial,file);return {file,bytes:c.size,cached:false};}
  finally{fs.rmSync(partial,{force:true});}
}
function checkZipDirectory(bytes){
  let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){end=i;break;}
  if(end<0||bytes.readUInt16LE(end+4)!==0||bytes.readUInt16LE(end+6)!==0||end+22+bytes.readUInt16LE(end+20)!==bytes.length)throw Error('Unsupported ZIP directory');
  const count=bytes.readUInt16LE(end+10),start=bytes.readUInt32LE(end+16),size=bytes.readUInt32LE(end+12);if(count>40000||start+size!==end)throw Error('ZIP directory bound');
  let at=start;const seen=new Set();for(let i=0;i<count;i++){
    if(at+46>end||bytes.readUInt32LE(at)!==0x02014b50)throw Error('Invalid ZIP member');
    const nameLength=bytes.readUInt16LE(at+28),extra=bytes.readUInt16LE(at+30),comment=bytes.readUInt16LE(at+32);
    if(at+46+nameLength+extra+comment>end)throw Error('Truncated ZIP directory');
    const name=bytes.subarray(at+46,at+46+nameLength).toString('utf8');relative(name.replace(/\/$/,''));
    if(seen.has(name.toLowerCase()))throw Error('Duplicate ZIP member');seen.add(name.toLowerCase());at+=46+nameLength+extra+comment;
  }if(at!==end)throw Error('ZIP directory mismatch');
}
async function extract(file,component,root,signal,selected){
  const bytes=fs.readFileSync(file);checkZipDirectory(bytes);
  const zip=await ZIP.loadAsync(bytes,{createFolders:false});
  const expected=new Map(component.files.map(f=>[f.path,f]));const entries=Object.values(zip.files);
  if(entries.length>40000)throw Error('Archive entry bound');
  const seen=new Set();
  for(const entry of entries){
    signal?.throwIfAborted();const original=entry.unsafeOriginalName||entry.name;
    if(entry.dir){const dir=original.replace(/\/$/,'');relative(dir);if(!component.files.some(f=>f.path.startsWith(dir+'/')))throw Error('Unexpected archive directory');continue;}
    relative(original);if(original!==entry.name||!expected.has(original)||seen.has(original.toLowerCase())||((Number(entry.unixPermissions)||0)&0o170000)===0o120000)throw Error('Unexpected/unsafe archive member');seen.add(original.toLowerCase());
    if(selected&&!selected.has(original))continue;
    const f=expected.get(original),destination=contained(root,original);fs.mkdirSync(path.dirname(destination),{recursive:true});let size=0;const h=crypto.createHash('sha512');
    const check=new Transform({transform(chunk,encoding,cb){size+=chunk.length;if(size>f.size)return cb(Error('Decompressed file exceeds bound'));h.update(chunk);cb(null,chunk);}});
    await pipeline(entry.nodeStream('nodebuffer'),check,fs.createWriteStream(destination,{flags:'wx'}),{signal});
    if(size!==f.size||h.digest('base64')!==f.sha512)throw Error('Extracted content mismatch');
  }
  if(seen.size!==expected.size)throw Error('Missing archive member');
}
function changedFiles(current,next,repair=false){
 const old=new Map((current?.components||[]).flatMap(c=>c.files.map(f=>[f.path.toLowerCase(),f])));
 return next.components.flatMap(c=>c.files.filter(f=>repair||!old.has(f.path.toLowerCase())||old.get(f.path.toLowerCase()).sha512!==f.sha512||old.get(f.path.toLowerCase()).size!==f.size));
}
function sameArchive(current,c){const old=current?.components.find(x=>x.id===c.id);return old&&old.sha512===c.sha512&&old.size===c.size;}
async function downloadUpdate({channel,role,root,cache,currentVersion='0.0.0',signal,onProgress,release}){
 noLinks(root);noLinks(cache);const resolved=release||await resolveRelease(channel,role,signal),{envelope,manifest:m,net}=resolved;
 verifyEnvelope(envelope,channel,{role});let downloadedBytes=0;const reused=[];const installed=readInstalled(root,channel,role);
 for(const c of m.components){signal?.throwIfAborted();onProgress?.({phase:'detect',component:c.id});if(sameArchive(installed?.manifest,c)||(!installed&&(await checkFiles(root,c.files,signal,true)).every(Boolean))){reused.push(c.id);continue;}
 const result=await getArchive(c,m.tag,path.join(cache,'archives'),net,signal,p=>onProgress?.({...p,phase:p.phase||'download',component:c.id}));downloadedBytes+=result.bytes;}
 writeJSON(path.join(cache,'selected.json'),envelope);return {action:'ready',downloadedBytes,reused};
}
async function prepare({channel,role,root,cache,currentVersion='0.0.0',signal,onProgress,release}){
  onProgress?.({phase:'query'});noLinks(root);noLinks(cache);const resolved=release||await resolveRelease(channel,role,signal),{envelope,manifest:m,net}=resolved;
  verifyEnvelope(envelope,channel,{role});const installed=readInstalled(root,channel,role);
  if(compare(installed?.manifest.version||currentVersion,m.version)>0)return {action:'local-newer',manifest:m};
  const prepared=path.join(cache,'prepared',crypto.randomUUID());fs.mkdirSync(prepared,{recursive:true});
  const stage=path.join(prepared,'payload');fs.mkdirSync(stage);let downloadedBytes=0;const reused=[],downloaded=[];
  try{
    const repair=installed?.manifest.version===m.version;
    const changed=changedFiles(installed?.manifest,m,repair);const changedPaths=new Set(changed.map(f=>f.path));
    if(repair){const valid=await checkFiles(root,changed,signal);for(let i=changed.length-1;i>=0;i--)if(valid[i]){changedPaths.delete(changed[i].path);changed.splice(i,1);}}
    for(const c of m.components){signal?.throwIfAborted();onProgress?.({phase:'detect',component:c.id});const selected=new Set(c.files.filter(f=>changedPaths.has(f.path)).map(f=>f.path));
      if(!selected.size){reused.push(c.id);continue;}
      const result=await getArchive(c,m.tag,path.join(cache,'archives'),net,signal,p=>onProgress?.({...p,phase:p.phase||'download',component:c.id}));downloadedBytes+=result.bytes;downloaded.push(c.id);onProgress?.({phase:'extract',component:c.id});await extract(result.file,c,stage,signal,selected);
    }
    onProgress?.({phase:'verify'});const valid=await checkFiles(stage,changed,signal);if(valid.includes(false))throw Error('Staged file verification failed');signal?.throwIfAborted();
    const plan={envelope,downloadedBytes,reused,downloaded,changed:changed.map(f=>f.path),stage};writeJSON(path.join(prepared,'plan.json'),plan);
    return {...plan,prepared,manifest:m,action:'ready'};
  }catch(e){fs.rmSync(prepared,{recursive:true,force:true});throw e;}
}
function writeJSON(file,value){const temp=file+'.tmp';const fd=fs.openSync(temp,'w',0o600);try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);}
function lock(root){noLinks(root);const file=root+'.uuuclass-lock';const parent=path.dirname(root);if(!fs.existsSync(parent))fs.mkdirSync(parent,{recursive:true});
  try{const fd=fs.openSync(file,'wx',0o600);fs.writeFileSync(fd,JSON.stringify({pid:process.pid}));fs.closeSync(fd);}catch(error){if(error.code!=='EEXIST')throw error;const old=JSON.parse(fs.readFileSync(file));try{process.kill(old.pid,0);throw Error('Another installer/update is active');}catch(e){if(e.code!=='ESRCH')throw e;}fs.unlinkSync(file);return lock(root);}
  return ()=>fs.rmSync(file,{force:true});}
function transactionRoot(root){return root+'.uuuclass-transaction';}
function loadJournal(root,channel,role,previous=false){const dir=previous?root+".uuuclass-previous":transactionRoot(root);noLinks(dir);if(!fs.existsSync(dir))return null;const j=JSON.parse(fs.readFileSync(path.join(dir,'journal.json'),'utf8'));
  const m=verifyEnvelope(j.next,channel,{role});const old=j.previous?verifyEnvelope(j.previous,channel,{role}):null;
  const allowed=new Set([INVENTORY,...m.components.flatMap(c=>c.files.map(f=>f.path)),...(old?.components||[]).flatMap(c=>c.files.map(f=>f.path))]);
  if(j.root!==root||j.entries.some(e=>!allowed.has(e.path)))throw Error('Invalid recovery journal');return {dir,j};}
function rollback(root,channel,role){const record=loadJournal(root,channel,role);if(!record)return false;const {dir,j}=record;
  for(const e of [...j.entries].reverse()){const target=e.path===INVENTORY?path.join(root,INVENTORY):contained(root,e.path);noLinks(target);
    if(e.had){const backup=path.join(dir,'backup',e.path);noLinks(backup);if(!fs.existsSync(backup))continue;const temp=target+'.uuuclass-restore';fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(backup,temp);fs.renameSync(temp,target);}
    else fs.rmSync(target,{force:true});
  }
  fs.rmSync(dir,{recursive:true,force:true});return true;
}
async function recover({root,channel,role,restorePrevious=false}){const unlock=lock(root);try{if(restorePrevious&&!fs.existsSync(transactionRoot(root))&&loadJournal(root,channel,role,true))fs.renameSync(root+'.uuuclass-previous',transactionRoot(root));return rollback(root,channel,role);}finally{unlock();}}
async function applyPrepared({root,prepared,channel,role,canInstall=()=>true,deferCommit=false,failAfter=0,interruptAfter=0,interruptBackup=false}){
  root=path.resolve(root);const unlock=lock(root);let changed=0;
  try{
    rollback(root,channel,role);const plan=JSON.parse(fs.readFileSync(path.join(prepared,'plan.json'),'utf8'));
    const m=verifyEnvelope(plan.envelope,channel,{role}),stage=path.join(prepared,'payload');
    const previous=readInstalled(root,channel,role);if(previous&&compare(previous.manifest.version,m.version)>0)throw Error('Downgrade refused');
    const files=m.components.flatMap(c=>c.files),byPath=new Map(files.map(f=>[f.path,f]));
    const repair=previous?.manifest.version===m.version;
    const required=new Set(changedFiles(previous?.manifest,m,repair).map(f=>f.path));
    if(!Array.isArray(plan.changed)||plan.changed.some(p=>!required.has(p))||(!repair&&plan.changed.length!==required.size))throw Error('Invalid prepared file plan');
    const changedFilesToApply=plan.changed.map(p=>byPath.get(p));
    if((await checkFiles(stage,changedFilesToApply)).includes(false))throw Error('Staged file verification failed');
    if(await canInstall()!==true)throw Error('Classroom active or state unknown');
    const names=new Set(files.map(f=>f.path.toLowerCase()));const obsolete=[];
    for(const f of previous?.manifest.components.flatMap(c=>c.files)||[])if(f.path!=='core/app/owner-password.cjs'&&!names.has(f.path.toLowerCase())&&fs.existsSync(contained(root,f.path)))obsolete.push(f);
    fs.mkdirSync(root,{recursive:true});const dir=transactionRoot(root);fs.mkdirSync(path.join(dir,'backup'),{recursive:true});
    const entries=[...changedFilesToApply,...obsolete].map(f=>({path:f.path,had:fs.existsSync(contained(root,f.path))}));entries.push({path:INVENTORY,had:fs.existsSync(path.join(root,INVENTORY))});
    // Back up before any active file is changed; sufficient space is thus preflighted.
    const journal={root,next:plan.envelope,previous:previous?.envelope||null,entries};writeJSON(path.join(dir,'journal.json'),journal);
    for(const e of entries)if(e.had){
      const src=e.path===INVENTORY?path.join(root,INVENTORY):contained(root,e.path);if(!fs.statSync(src).isFile())throw Error('Installation path is not a file');
      const dst=path.join(dir,'backup',e.path),partial=dst+'.pending';fs.mkdirSync(path.dirname(dst),{recursive:true});
      if(interruptBackup){fs.writeFileSync(partial,'incomplete backup');const failure=Error('Simulated backup interruption');failure.interrupted=true;throw failure;}
      fs.copyFileSync(src,partial);fs.renameSync(partial,dst);
    }
    if(await canInstall()!==true)throw Error('Classroom became active');
    for(const f of changedFilesToApply){const target=contained(root,f.path);fs.mkdirSync(path.dirname(target),{recursive:true});const temp=target+'.uuuclass-new';try{fs.copyFileSync(contained(stage,f.path),temp);fs.renameSync(temp,target);}finally{fs.rmSync(temp,{force:true});}changed++;
      if(interruptAfter&&changed===interruptAfter){const error=Error('Simulated power interruption');error.interrupted=true;throw error;}
      if(failAfter&&changed===failAfter)throw Error('Simulated file replacement failure');
    }
    for(const f of obsolete)fs.unlinkSync(contained(root,f.path));writeJSON(path.join(root,INVENTORY),plan.envelope);if((await checkFiles(root,changedFilesToApply)).includes(false))throw Error('Applied file verification failed');
    if(!deferCommit)fs.rmSync(dir,{recursive:true,force:true});return {version:m.version,role,changed,committed:!deferCommit};
  }catch(error){if(!error.interrupted){try{rollback(root,channel,role);}catch(recovery){error.message+='; rollback incomplete: '+recovery.message;}}throw error;}finally{unlock();}
}
async function commit({root,channel,role,finalize=false,version}){const unlock=lock(root);try{const record=loadJournal(root,channel,role);const installed=readInstalled(root,channel,role);if(!installed||(version&&installed.manifest.version!==version))throw Error('Missing trusted installation or version mismatch');if(record){const previous=root+'.uuuclass-previous';if(fs.existsSync(previous)){loadJournal(root,channel,role,true);fs.rmSync(previous,{recursive:true,force:true});}record.j.state='installed-awaiting-start';writeJSON(path.join(record.dir,'journal.json'),record.j);fs.renameSync(record.dir,previous);}return {version:installed.manifest.version,role};}finally{unlock();}}
module.exports={SCHEMA,BOOTSTRAP,INVENTORY,digest,relative,contained,noLinks,checkZipDirectory,semver,compare,verifyEnvelope,verifyTree,readInstalled,resolveRelease,downloadUpdate,prepare,getArchive,applyPrepared,recover,commit,hashFile,channelOptions,writeJSON};
