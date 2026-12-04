const fs=require('fs'),path=require('path'),crypto=require('crypto'),ZIP=require('jszip'),assert=require('assert/strict');
process.chdir(path.resolve(__dirname,'../../..'));
const root='D:/UUUClass-Releases/1.3.1',dir=root+'/AtomGit-Upload',channel=require('../../../native/core/update-defaults.json'),engine=require('../../../packaging/windows/components.cjs');
const sha=b=>crypto.createHash('sha512').update(b).digest('base64');
(async()=>{const roles=[],attachments=new Set(['release-inventory.json']);for(const role of ['teacher','student']){
 const name=`UUUCLASS-1.3.1-${role}-x64.components.json`,envelope=JSON.parse(fs.readFileSync(path.join(dir,name))),manifest=engine.verifyEnvelope(envelope,channel,{role});assert.equal(manifest.version,'1.3.1');attachments.add(name);attachments.add(manifest.bootstrap.file);
 assert.equal(sha(fs.readFileSync(path.join(dir,manifest.bootstrap.file))),manifest.bootstrap.sha512);
 for(const c of manifest.components){attachments.add(c.file);const bytes=fs.readFileSync(path.join(dir,c.file));assert.equal(bytes.length,c.size);assert.equal(sha(bytes),c.sha512);if(c.id!=='application')continue;
 const zip=await ZIP.loadAsync(bytes);for(const [packaged,source] of Object.entries({'core/student.cjs':'native/core/student.cjs','core/teacher.cjs':'native/core/teacher.cjs','core/main.cjs':'native/core/main.cjs','core/update-ops.cjs':'native/core/update-ops.cjs','core/resource-ops.cjs':'native/core/resource-ops.cjs','core/app/local-source.cjs':'local-source.cjs','core/app/css-policy.cjs':'css-policy.cjs','core/app/maintenance.cjs':'maintenance.cjs','core/app/classroom-admin.cjs':'classroom-admin.cjs','core/app/integration/media/coordinator.mjs':'integration/media/coordinator.mjs','core/app/integration/media/windows-host.mjs':'integration/media/windows-host.mjs','core/app/integration/media/live-grants.mjs':'integration/media/live-grants.mjs','core/app/integration/media/live-receiver.mjs':'integration/media/live-receiver.mjs','core/app/modules/local-screen-media/src/source.mjs':'modules/local-screen-media/src/source.mjs','core/app/domain.cjs':'domain.cjs','core/app/integration/student-client.mjs':'integration/student-client.mjs','core/app/modules/classroom-transport/src/transport.mjs':'modules/classroom-transport/src/transport.mjs','UUUClass.Native.dll':`native/publish/${role}/UUUClass.Native.dll`}))assert.equal(sha(await zip.file(packaged).async('nodebuffer')),sha(fs.readFileSync(source)),packaged);
 assert(!Object.keys(zip.files).some(n=>/\.uuuruntime$|\.uuuconfig$|maintenance-init\.json$|VolcEngineRTC\.dll$/.test(n)));
 }
 roles.push({role,productionManifestSignature:true,archivesAndBootstrapMatch:true,currentSourceAndAssemblyMatch:true});
 }
 assert.deepEqual(fs.readdirSync(dir).sort(),[...attachments].sort());
 const privateRoles=[];let checkedRuntime=false;
 for(const role of ['teacher','student']){
  const app=path.join(process.cwd(),'.local/section359/installed-'+role,'{app}');
  for(const f of ['UUUClass.Native.exe','UUUClass.Native.dll','UpdateHandoff.exe','core/node.exe','core/student.cjs','core/teacher.cjs','core/update-ops.cjs'])assert.equal(sha(fs.readFileSync(path.join(app,f))),sha(fs.readFileSync(path.join('native/publish',role,f))),f);
  const runtime=fs.readFileSync(path.join(app,'core/runtime-assets/offline.uuuruntime'));assert.equal(sha(runtime),sha(fs.readFileSync('.local/section349/contents-teacher/{app}/core/runtime-assets/offline.uuuruntime')));
  if(!checkedRuntime){await require('../../../native/core/provisioning.cjs').runtimeBytes(runtime,{key:channel.publicKeyPem});checkedRuntime=true;}
  {const b=fs.readFileSync(path.join(app,'core/runtime-assets/maintenance-init.json'));assert.equal(sha(b),sha(fs.readFileSync('.local/section359/private-maintenance-init.json')));const e=JSON.parse(b);assert.equal(e.provisioning.ownerRemoteAdministration,true);assert(crypto.verify(null,Buffer.from(JSON.stringify(e.provisioning)),channel.publicKeyPem,Buffer.from(e.signature,'base64')));}
  privateRoles.push({role,installerExtracted:true,currentBinariesAndCore:true,authorizedRuntimeUnchanged:true,privateOwnerProvisioning:true});
 }
 const prior=JSON.parse(fs.readFileSync('D:/UUUClass-Releases/1.3.0/AtomGit-Upload/release-inventory.json'));
 const current=JSON.parse(fs.readFileSync(path.join(dir,'release-inventory.json')));
 const result={version:'1.3.1',sourceRevision:'041fda24bd3277f888e7de6ad4ce98c113e4d096',roles,privateRoles,publicAttachments:[...attachments].sort(),reusedSharedArchives:current.artifacts.filter(a=>prior.artifacts.some(b=>a.file===b.file&&a.sha512===b.sha512)).map(a=>a.file)};
 fs.writeFileSync(root+'/Evidence/package-integrity.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1;});
