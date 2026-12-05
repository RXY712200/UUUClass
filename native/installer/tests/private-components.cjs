'use strict';
// Actual private archives -> disposable Windows directories. Never runs setup/UAC.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const E=require('../../../packaging/windows/components.cjs'),{start}=require('../../../packaging/windows/component-feed.cjs');
async function verify(delivery,channelFile,out){
 const channel=JSON.parse(fs.readFileSync(channelFile)),port=Number(new URL(channel.apiBase).port);
 fs.mkdirSync(out,{recursive:true});const server=start({root:delivery,port,initial:'1.0.0'});await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
 const records=[];
 function select(version){fs.writeFileSync(path.join(delivery,'selected-version.txt'),version);}
 function metadata(root){const command='[Diagnostics.FileVersionInfo]::GetVersionInfo($env:UUUCLASS_METADATA_FILE).FileVersion';const p=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{windowsHide:true,env:{...process.env,UUUCLASS_METADATA_FILE:path.join(root,'UUUClass.Native.dll')},encoding:'utf8'});if(p.status!==0)throw Error('Actual version metadata read failed');return p.stdout.trim();}
 try{for(const role of ['teacher','student']){
  const root=path.join(out,role),cache=path.join(out,role+'-cache'),args={channel,role,root,cache};
  select('1.0.0');const first=await E.prepare(args);await E.applyPrepared({...args,prepared:first.prepared});await E.verifyTree(root,first.manifest);
  if(metadata(root)!=='1.0.0.0')throw Error('First installed file version mismatch');
  const files=first.manifest.components.flatMap(c=>c.files),sdk=files.filter(f=>f.path.startsWith('media-runtime/sdk/'));
  if(!sdk.some(f=>f.path.endsWith('/VolcEngineRTC.dll'))||!files.some(f=>f.path==='media-runtime/native/rtc-receiver.exe'))throw Error('Incomplete private media trial');
  fs.unlinkSync(path.join(root,'UUUClass.Native.dll'));const repair=await E.prepare({...args,currentVersion:'1.0.0'});if(repair.downloaded.join(',')!=='application'||repair.downloadedBytes!==0)throw Error('Same-version repair did not reuse verified cache');await E.applyPrepared({...args,prepared:repair.prepared});
  select('1.0.1');const upgrade=await E.prepare({...args,currentVersion:'1.0.0'});if(upgrade.downloaded.join(',')!=='application'||upgrade.reused.join(',')!=='runtime,media')throw Error('Unchanged runtime/media was downloaded');await E.applyPrepared({...args,prepared:upgrade.prepared});await E.verifyTree(root,upgrade.manifest);
  if(metadata(root)!=='1.0.1.0')throw Error('Actual upgraded file version mismatch');
  records.push({role,firstVersion:'1.0.0',finalVersion:'1.0.1',files:files.length,sdkFiles:sdk.length,firstDownloadedBytes:first.downloadedBytes,repairDownloadedBytes:repair.downloadedBytes,repairComponents:repair.downloaded,upgradeDownloadedBytes:upgrade.downloadedBytes,upgradeComponents:upgrade.downloaded,reused:upgrade.reused,allFilesVerified:true,actualElevatedInstallation:false});
 }
 const result={passed:true,fixtureOnly:true,actualPrivateArchives:true,actualWindowsFileVersions:true,records};fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(result,null,2));return result;
 }finally{select('1.0.0');server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
module.exports={verify};
if(require.main===module)verify(...process.argv.slice(2).map(p=>path.resolve(p))).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e);process.exitCode=1;});
