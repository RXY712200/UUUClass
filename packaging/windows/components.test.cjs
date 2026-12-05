'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),http=require('node:http'),ZIP=require('jszip');
const E=require('./components.cjs'),{build}=require('./build-components.cjs'),{latestStableRelease}=require('./atomgit-resolver.cjs');
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-components-'));const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
 const bootstrap=path.join(dir,'bootstrap.exe');fs.writeFileSync(bootstrap,'MZ isolated fixture; never executed');
 const sets={};for(const version of ['1.0.0','1.0.1']){
  const trees={};for(const role of ['teacher','student']){const root=trees[role]=path.join(dir,version,role);for(const [name,bytes] of Object.entries({'core/node.exe':'MZ compatible shared runtime','shared.dll':'same .NET fixture','media-runtime/native/rtc-receiver.exe':'PRIVATE fixture receiver','UUUClass.Native.dll':role+' '+version,'core/update-defaults.json':'public fixture metadata only'})){fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});fs.writeFileSync(path.join(root,name),bytes);}}
  const out=path.join(dir,'releases','v'+version);sets[version]=await build({trees,out,version,privateKey,fixtureOnly:true,privateTrial:true,bootstrapFiles:{teacher:bootstrap,student:bootstrap}});
 }
 const requests=[];let selected='1.0.0',status=200,releaseOverride=null,hang=false;
 const server=http.createServer((req,res)=>{requests.push(req.url);const u=new URL(req.url,'http://127.0.0.1');if(status!==200){res.writeHead(status);return res.end('fixture failure');}if(u.pathname.endsWith('/latest')){assert.equal(u.searchParams.get('type'),'latest');return res.end(JSON.stringify(releaseOverride||{tag_name:'v'+selected,prerelease:false,body:'https://evil.invalid/not-code'}));}const m=/\/releases\/([^/]+)\/attach_files\/([^/]+)\/download$/.exec(u.pathname);if(!m){res.writeHead(404);return res.end();}if(hang){res.writeHead(200);res.write('partial');return;}const file=path.join(dir,'releases',decodeURIComponent(m[1]),decodeURIComponent(m[2]));if(!fs.existsSync(file)){res.writeHead(404);return res.end();}res.setHeader('content-length',fs.statSync(file).size);fs.createReadStream(file).pipe(res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});});
 const channel={apiBase:`http://127.0.0.1:${server.address().port}/api/v5/repos/Phoenix3084/UUUClass/releases`,publicKeyPem:publicKey.export({format:'pem',type:'spki'}),fixtureOnly:true,privateTrial:true};
 const root=path.join(dir,'installed'),cache=path.join(dir,'cache');const options={root,cache,role:'teacher',channel,currentVersion:'0.0.0'};
 const envelope=v=>JSON.parse(fs.readFileSync(path.join(dir,'releases','v'+v,sets[v].manifests.teacher)));
 const sign=m=>({manifest:m,signature:crypto.sign(null,Buffer.from(JSON.stringify(m)),privateKey).toString('base64')});
 return {dir,root,cache,channel,options,sets,requests,envelope,sign,select:v=>selected=v,status:v=>status=v,override:v=>releaseOverride=v,hang:v=>hang=v};
}
test('actual signed first install, shared reuse, same-version repair and changed-component upgrade for both roles',async t=>{
 const f=await fixture(t);assert.equal(f.sets['1.0.0'].shared.runtime,true);assert.equal(f.sets['1.0.0'].shared.media,true);
 for(const role of ['teacher','student']){
  const options={...f.options,role,root:f.root+'-'+role,cache:f.cache+'-'+role};f.select('1.0.0');
  const first=await E.prepare(options);assert.equal(first.downloadedBytes,first.manifest.components.reduce((sum,c)=>sum+c.size,0));await E.applyPrepared({...options,prepared:first.prepared});await E.verifyTree(options.root,first.manifest);
  fs.unlinkSync(path.join(options.root,'UUUClass.Native.dll'));const repaired=await E.prepare(options);assert.deepEqual(repaired.downloaded,['application']);assert.ok(repaired.reused.includes('runtime'));assert.equal(repaired.downloadedBytes,0);await E.applyPrepared({...options,prepared:repaired.prepared});
  f.select('1.0.1');const next=await E.prepare({...options,currentVersion:'1.0.0'});assert.deepEqual(next.downloaded,['application']);assert.deepEqual(next.reused,['runtime','media']);assert.equal(next.downloadedBytes,next.manifest.components.find(c=>c.id==='application').size);assert.deepEqual(next.changed,['UUUClass.Native.dll']);assert.equal(fs.existsSync(path.join(next.stage,'shared.dll')),false);const applied=await E.applyPrepared({...options,prepared:next.prepared});assert.equal(applied.changed,1);assert.equal(fs.readFileSync(path.join(options.root,'UUUClass.Native.dll'),'utf8'),role+' 1.0.1');
  f.select('1.0.0');assert.equal((await E.prepare(options)).action,'local-newer');
 }
 assert.ok(f.requests.every(url=>url.startsWith('/api/v5/repos/Phoenix3084/UUUClass/releases/')));
});
test('failed replacement and interrupted commit restore actual old bytes and inventory',async t=>{
 const f=await fixture(t),first=await E.prepare(f.options);await E.applyPrepared({...f.options,prepared:first.prepared});const old=fs.readFileSync(path.join(f.root,'UUUClass.Native.dll'));f.select('1.0.1');const next=await E.prepare(f.options);
 await assert.rejects(E.applyPrepared({...f.options,prepared:next.prepared,interruptBackup:true}),/backup interruption/);await E.recover(f.options);await E.verifyTree(f.root,first.manifest);
 await assert.rejects(E.applyPrepared({...f.options,prepared:next.prepared,failAfter:1}),/replacement failure/);assert.deepEqual(fs.readFileSync(path.join(f.root,'UUUClass.Native.dll')),old);await E.verifyTree(f.root,first.manifest);
 await assert.rejects(E.applyPrepared({...f.options,prepared:next.prepared,interruptAfter:1}),/interruption/);assert.ok(fs.existsSync(f.root+'.uuuclass-transaction'));await E.recover(f.options);await E.verifyTree(f.root,first.manifest);
 await E.applyPrepared({...f.options,prepared:next.prepared,deferCommit:true});await E.commit(f.options);assert.ok(fs.existsSync(f.root+'.uuuclass-previous'));await E.recover({...f.options,restorePrevious:true});await E.verifyTree(f.root,first.manifest);
});
test('active classroom and parallel application cannot alter installed files',async t=>{
 const f=await fixture(t),plan=await E.prepare(f.options);await assert.rejects(E.applyPrepared({...f.options,prepared:plan.prepared,canInstall:()=>false}),/Classroom/);assert.equal(fs.existsSync(path.join(f.root,'UUUClass.Native.dll')),false);
 fs.writeFileSync(f.root+'.uuuclass-lock',JSON.stringify({pid:process.pid}));await assert.rejects(E.applyPrepared({...f.options,prepared:plan.prepared}),/active/);fs.unlinkSync(f.root+'.uuuclass-lock');
});
test('tampered manifest, archive, stage and installed runtime are never trusted from inventory alone',async t=>{
 const f=await fixture(t),env=f.envelope('1.0.0');env.manifest.version='9.0.0';assert.throws(()=>E.verifyEnvelope(env,f.channel,{role:'teacher'}),/Untrusted/);
 const plan=await E.prepare(f.options);fs.appendFileSync(path.join(plan.stage,'shared.dll'),'tampered');await assert.rejects(E.applyPrepared({...f.options,prepared:plan.prepared}),/verification/);
 const fresh=await E.prepare(f.options);await E.applyPrepared({...f.options,prepared:fresh.prepared});fs.appendFileSync(path.join(f.root,'shared.dll'),'tampered');const repaired=await E.prepare(f.options);assert.ok(repaired.downloaded.includes('runtime'));await E.applyPrepared({...f.options,prepared:repaired.prepared});await E.verifyTree(f.root,fresh.manifest);
 const runtime=fresh.manifest.components.find(c=>c.id==='runtime');const archive=path.join(f.dir,'releases','v1.0.0',runtime.file);fs.appendFileSync(archive,'tampered');fs.rmSync(f.cache,{recursive:true,force:true});fs.unlinkSync(path.join(f.root,'shared.dll'));await assert.rejects(E.prepare(f.options),/size|hash|oversize/);
});
test('unsafe paths, duplicate paths, role/schema mismatch and symlink escape are rejected',async t=>{
 const f=await fixture(t);for(const name of ['../outside','C:/outside','a\\b','/absolute','aux.txt','a/../b','x.','a:b','a*'])assert.throws(()=>E.relative(name));
 const original=f.envelope('1.0.0').manifest;
 for(const mutate of [m=>m.role='student',m=>m.schema='unknown',m=>m.components[0].files.push({...m.components[0].files[0]})]){const m=structuredClone(original);mutate(m);assert.throws(()=>E.verifyEnvelope(f.sign(m),f.channel,{role:'teacher'}));}
 const outside=path.join(f.dir,'outside');fs.mkdirSync(outside);fs.symlinkSync(outside,f.root,'junction');await assert.rejects(E.prepare(f.options),/symlink|Reparse/);
});
test('signed archive with traversal or unexpected member fails before activation',async t=>{
 const f=await fixture(t),m=f.envelope('1.0.0').manifest,c=m.components.find(c=>c.id==='application');const zip=new ZIP();zip.file('../outside.txt','escape');const bytes=await zip.generateAsync({type:'nodebuffer'});fs.writeFileSync(path.join(f.dir,'releases','v1.0.0',c.file),bytes);c.size=bytes.length;c.sha512=E.digest(bytes);const release={manifest:m,envelope:f.sign(m),net:E.channelOptions(f.channel)};await assert.rejects(E.prepare({...f.options,release}),/Unsafe|Unexpected/);assert.equal(fs.existsSync(path.join(f.dir,'outside.txt')),false);
});
test('missing, empty, prerelease, malformed release and HTTP errors remain fail-closed',async t=>{
 const f=await fixture(t);for(const status of [400,401,404,429,500]){f.status(status);await assert.rejects(E.resolveRelease(f.channel,'teacher'));}f.status(200);
 for(const value of [{},{tag_name:'v1.0.1-beta',prerelease:true},{tag_name:'1.0',prerelease:false},{tag_name:'v1.0.0',prerelease:true}]){f.override(value);await assert.rejects(E.resolveRelease(f.channel,'teacher'));}f.override({tag_name:'V1.0.0',prerelease:false});assert.equal((await latestStableRelease(E.channelOptions(f.channel))).tag,'V1.0.0');
});
test('cancelled partial download is cleaned; manual retry installs with actual verified bytes',async t=>{
 const f=await fixture(t);const release=await E.resolveRelease(f.channel,'teacher');f.hang(true);const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30);await assert.rejects(E.prepare({...f.options,release:{...release,net:E.channelOptions(f.channel,controller.signal)},signal:controller.signal}));clearTimeout(timer);f.hang(false);
 assert.equal(fs.existsSync(f.root),false);const plan=await E.prepare(f.options);await E.applyPrepared({...f.options,prepared:plan.prepared});await E.verifyTree(f.root,plan.manifest);
});
test('actual core update policy is fail-open, class-gated, signed and manually retryable',async t=>{
 const f=await fixture(t);const {createUpdateOps}=require('../../native/core/update-ops.cjs');const dataDir=path.join(f.dir,'data');fs.mkdirSync(dataDir);let allowed=false;
 const ops=createUpdateOps({dataDir,version:'1.0.0',role:'teacher',channel:f.channel,appRoot:f.root,canInstall:()=>allowed,send:()=>{}});
 assert.equal((await ops.check()).reason,'classroom-active');assert.equal(f.requests.length,0);allowed=true;f.status(429);assert.equal((await ops.check()).action,'enter');f.status(200);f.select('1.0.1');
 fs.writeFileSync(path.join(dataDir,'update-state.json'),JSON.stringify({version:'1.0.1',success:false}));assert.equal((await ops.check()).reason,'install-previously-failed');const ready=await ops.check({manual:true});assert.equal(ready.action,'restart');allowed=false;assert.equal(await ops.installer(),null);allowed=true;
 const installer=await ops.installer();assert.equal(installer.role,'teacher');assert.equal(installer.sha512,ready.installer.sha512);assert.equal(installer.size,ready.installer.size);
});

test('real Windows file sharing lock refuses replacement and preserves prior payload',{skip:process.platform!=='win32'},async t=>{
 const f=await fixture(t),first=await E.prepare(f.options);await E.applyPrepared({...f.options,prepared:first.prepared});f.select('1.0.1');const next=await E.prepare(f.options);
 const script='$file=[IO.File]::Open($env:UUUCLASS_LOCK_TARGET,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None);[Console]::WriteLine("READY");[Console]::Out.Flush();[Console]::ReadLine() | Out-Null;$file.Dispose()';
 const {spawn}=require('node:child_process');const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,env:{...process.env,UUUCLASS_LOCK_TARGET:path.join(f.root,'UUUClass.Native.dll')},stdio:['pipe','pipe','pipe']});
 try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('File lock fixture deadline')),5000);child.once('error',reject);child.stdout.once('data',b=>{clearTimeout(timer);b.toString().includes('READY')?resolve():reject(Error('File lock not ready'));});});await assert.rejects(E.applyPrepared({...f.options,prepared:next.prepared}),/EPERM|EBUSY|EACCES|operation not permitted|resource busy/);}
 finally{child.stdin.end();await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill();resolve();},5000);child.once('close',()=>{clearTimeout(timer);resolve();});});}
 await E.verifyTree(f.root,first.manifest);
});

// Ordinary custom installations may be direct children of a Windows volume.
test('recovery at a Windows volume child does not try to mkdir the existing volume',{skip:process.platform!=='win32'},async()=>{
 const root=path.join(path.parse(process.cwd()).root,'UUUCLASS-regression-'+crypto.randomUUID());
 const result=await E.recover({root,role:'teacher',channel:{}});assert.equal(result,false);assert.equal(fs.existsSync(root+'.uuuclass-lock'),false);assert.equal(fs.existsSync(root),false);
});
test('prepare reports real bounded download and verification phases',async t=>{
 const f=await fixture(t),events=[];await E.prepare({...f.options,onProgress:p=>events.push(p)});
 for(const phase of ['query','detect','download','extract','verify'])assert.ok(events.some(p=>p.phase===phase),phase);
 assert.ok(events.some(p=>p.phase==='download'&&p.received>0&&p.total>0&&p.received<=p.total));
 const controller=new AbortController();controller.abort();await assert.rejects(E.prepare({...f.options,signal:controller.signal}));
});

test('client cache download omits staging; installer performs the single verified preparation',async t=>{
 const f=await fixture(t),events=[];
 const started=performance.now();const download=await E.downloadUpdate({...f.options,onProgress:e=>events.push(e)});
 assert.equal(download.action,'ready');assert.equal(fs.existsSync(path.join(f.cache,'prepared')),false);
 assert.ok(fs.existsSync(path.join(f.cache,'selected.json')));assert.ok(events.some(e=>e.phase==='download'&&e.received>0));
 const prepared=await E.prepare(f.options);assert.equal(prepared.downloadedBytes,0);await E.applyPrepared({...f.options,prepared:prepared.prepared});
 f.select('1.0.1');const next=await E.downloadUpdate({...f.options,currentVersion:'1.0.0'});assert.deepEqual(next.reused,['runtime','media']);
 assert.equal(next.downloadedBytes,f.envelope('1.0.1').manifest.components.find(c=>c.id==='application').size);
 t.diagnostic('isolated small-fixture cache download + installer prepare/apply + next download: '+Math.round(performance.now()-started)+' ms; not production timing');
});
