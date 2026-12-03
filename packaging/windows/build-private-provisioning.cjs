'use strict';
// Local-only: never include this output in an upload set.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ZIP=require('jszip');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function build({owner,operator,runtime,out,privateKey}){
 fs.mkdirSync(out,{recursive:true});
 const z=new ZIP(),files=[];
 function add(root,prefix){for(const d of fs.readdirSync(root,{withFileTypes:true})){if(d.isSymbolicLink())throw Error('Runtime reparse entry');const name=prefix+'/'+d.name,full=path.join(root,d.name);if(d.isDirectory())add(full,name);else{const b=fs.readFileSync(full);files.push({path:name,bytes:b.length,sha256:sha(b)});z.file(name,b);}}}
 add(path.join(runtime,'sdk'),'sdk');const receiver=fs.readFileSync(path.join(runtime,'native/rtc-receiver.exe'));files.push({path:'native/rtc-receiver.exe',bytes:receiver.length,sha256:sha(receiver)});z.file('native/rtc-receiver.exe',receiver);
 if(fs.existsSync(path.join(runtime,'notices')))add(path.join(runtime,'notices'),'notices');
 const sdkVersion=fs.existsSync(path.join(runtime,'runtime-manifest.json'))?JSON.parse(fs.readFileSync(path.join(runtime,'runtime-manifest.json'))):{};
 const manifest={schema:'uuuclass.runtime/1',id:'volcengine-windows-x64',version:'1.0.0',platform:'win32',arch:'x64',receiverProtocol:1,sdkVersion:'3.60.107.2100',upstream:sdkVersion.sdkVersion||'pinned-local-inventory',files:files.sort((a,b)=>a.path.localeCompare(b.path))};
 z.file('manifest.json',JSON.stringify({manifest,signature:crypto.sign(null,Buffer.from(JSON.stringify(manifest)),privateKey).toString('base64')}));
 const runtimeBytes=await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'});fs.writeFileSync(path.join(out,'volcengine-windows-x64.uuuruntime'),runtimeBytes);
 const config=JSON.parse(fs.readFileSync(owner,'utf8'));config.clientFiles={};
 for(const p of config.profiles)if(p.liveIngress&&Object.keys(p.liveIngress).length===1&&typeof p.liveIngress.room==='string')p.liveIngress=null;
 for(const [index,p] of config.profiles.entries()){for(const f of ['tlsCertPath','tlsKeyPath','relayConfigPath','frpcPath']){if(!p[f])continue;const full=p[f];if(!fs.existsSync(full))throw Error('Missing owner reference category: '+f);const name='business-'+index+'-'+(f==='tlsCertPath'?'client.crt':f==='tlsKeyPath'?'client.key':f==='relayConfigPath'?'frpc.toml':'frpc.exe');const b=fs.readFileSync(full);config.clientFiles[name]={base64:b.toString('base64'),sha256:sha(b)};p[f]='embedded:'+name;
 if(f==='tlsCertPath'){const ca=path.join(path.dirname(full),'ca.crt');if(fs.existsSync(ca)){const b=fs.readFileSync(ca);config.clientFiles['business-'+index+'-ca.crt']={base64:b.toString('base64'),sha256:sha(b)};}}
 }}
 for(const [index,p] of config.profiles.entries()){if(!p.liveIngress)continue;for(const field of ['ca','cert','key']){const full=p.liveIngress[field];if(!full)continue;if(!fs.existsSync(full))throw Error('Missing media mTLS reference: '+field);const b=fs.readFileSync(full),name='media-'+index+'-'+field+'.dat';config.clientFiles[name]={base64:b.toString('base64'),sha256:sha(b)};p.liveIngress[field]='embedded:'+name;}}
 config.clientFilesSignature=crypto.sign(null,Buffer.from(JSON.stringify(config.clientFiles)),privateKey).toString('base64');
 // Operator-only material is retained for the owner, never consumed by client imports.
 if(operator&&fs.existsSync(operator))config.ownerOperations=JSON.parse(fs.readFileSync(operator,'utf8'));
 const configBytes=Buffer.from(JSON.stringify(config));fs.writeFileSync(path.join(out,'owner.uuuconfig'),configBytes,{mode:0o600});
 const combined=new ZIP();combined.file('owner.uuuconfig',configBytes);combined.file('volcengine-windows-x64.uuuruntime',runtimeBytes);fs.writeFileSync(path.join(out,'UUUCLASS-Deployment.zip'),await combined.generateAsync({type:'nodebuffer',compression:'STORE'}));
 return {runtimeFiles:files.length,receiverSha256:sha(receiver),configProfiles:config.profiles.length,hasOwnerOperations:!!config.ownerOperations};
}
module.exports={build};
if(require.main===module){const [owner,operator,runtime,out,key]=process.argv.slice(2);build({owner,operator,runtime,out,privateKey:fs.readFileSync(key)}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.message);process.exitCode=1;});}
