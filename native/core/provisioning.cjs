'use strict';
// Private provisioning stays in user data, outside installer/update ownership.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ZIP=require('./app/node_modules/jszip');
const engine=require('./app/packaging/windows/components.cjs');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function sharedRoot(){return path.join(process.env.APPDATA||require('node:os').homedir(),'UUUCLASS','runtimes');}
function safe(root,name){engine.relative(name);const out=path.join(root,name);engine.noLinks(out);return out;}
function verifyManifest(e,key){
 const m=e?.manifest;
 if(!m||!crypto.verify(null,Buffer.from(JSON.stringify(m)),key,Buffer.from(e.signature||'','base64')))throw Error('运行组件签名不可信，请使用发行者提供的 .uuuruntime');
 if(m.schema!=='uuuclass.runtime/1'||m.id!=='volcengine-windows-x64'||m.arch!=='x64'||m.platform!=='win32'||m.receiverProtocol!==1||m.sdkVersion!=='3.60.107.2100'||!/^\d+\.\d+\.\d+$/.test(m.version)||!Array.isArray(m.files)||m.files.length>500||m.files.length<2)throw Error('运行组件版本或架构不兼容，需要 Windows x64 运行包');
 const names=new Set();let total=0;
 for(const f of m.files){engine.relative(f.path);if(!/^(sdk\/|native\/rtc-receiver\.exe$|notices\/)/.test(f.path)||names.has(f.path.toLowerCase())||!/^[a-f0-9]{64}$/.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<0)throw Error('运行组件清单无效');names.add(f.path.toLowerCase());total+=f.bytes;}
 if(total>512*1024*1024||!names.has('native/rtc-receiver.exe')||!Array.from(names).some(n=>n.endsWith('/volcenginertc.dll')))throw Error('运行组件缺少接收器或 SDK');return m;
}
function trustedRuntime({root=sharedRoot(),key=require('./update-defaults.json').publicKeyPem}={}){
 try{engine.noLinks(root);const active=JSON.parse(fs.readFileSync(path.join(root,'active.json'),'utf8'));if(!/^[a-f0-9]{64}(?:-[a-f0-9-]{36})?$/.test(active.directory))throw Error();const dir=safe(root,active.directory),e=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),m=verifyManifest(e,key);
 const expected=new Set(['manifest.json',...m.files.map(f=>f.path)]);
 function walk(folder,prefix=''){for(const d of fs.readdirSync(folder,{withFileTypes:true})){const n=prefix+d.name;if(d.isSymbolicLink())throw Error();if(d.isDirectory())walk(path.join(folder,d.name),n+'/');else if(!d.isFile()||!expected.delete(n))throw Error();}}
 walk(dir);if(expected.size)throw Error();
 for(const f of m.files){const b=fs.readFileSync(safe(dir,f.path));if(b.length!==f.bytes||sha(b)!==f.sha256)throw Error();}return {root:dir,manifest:m};
 }catch{return null;}
}
async function runtimeBytes(bytes,{root=sharedRoot(),key=require('./update-defaults.json').publicKeyPem}={}){
 if(bytes.length>512*1024*1024)throw Error('运行组件过大');
 engine.checkZipDirectory(bytes);const zip=await ZIP.loadAsync(bytes,{checkCRC32:true});const mf=zip.file('manifest.json');if(!mf||mf._data.uncompressedSize>256*1024)throw Error('缺少运行组件清单');
 const envelope=JSON.parse(await mf.async('string')),m=verifyManifest(envelope,key),expected=new Set(['manifest.json',...m.files.map(f=>f.path)]);
 for(const [name,f] of Object.entries(zip.files)){if(f.dir)continue;if(name!==f.unsafeOriginalName||!expected.has(name)||((Number(f.unixPermissions)||0)&0o170000)===0o120000)throw Error('运行组件含未授权文件或不安全路径');}
 const files=[];for(const f of m.files){const z=zip.file(f.path);if(!z||z._data.uncompressedSize!==f.bytes)throw Error('运行组件文件缺失');const b=await z.async('nodebuffer');if(sha(b)!==f.sha256)throw Error('运行组件已损坏，请重新取得原始包');files.push([f.path,b]);}
 return {envelope,files,key,directory:sha(Buffer.from(JSON.stringify(envelope)))};
}
function activate(prepared,root=sharedRoot()){
 engine.noLinks(root);fs.mkdirSync(root,{recursive:true});let directory=prepared.directory;const previous=trustedRuntime({root,key:prepared.key||require('./update-defaults.json').publicKeyPem});if(fs.existsSync(safe(root,directory))&&previous?.root!==safe(root,directory))directory+='-'+crypto.randomUUID();const dir=safe(root,directory),stage=safe(root,`stage-${crypto.randomUUID()}`);
 try{fs.mkdirSync(stage);for(const [name,b] of prepared.files){const dest=safe(stage,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,b);}
 fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(prepared.envelope));
 if(!fs.existsSync(dir))fs.renameSync(stage,dir);
 else {for(const [name,b] of prepared.files){const old=fs.readFileSync(safe(dir,name));if(!old.equals(b))throw Error('已有运行组件损坏，请保留当前课堂并联系维护人员');}}
 const pointer=safe(root,`active-${crypto.randomUUID()}.json`);fs.writeFileSync(pointer,JSON.stringify({directory}));fs.renameSync(pointer,path.join(root,'active.json'));return dir;
 }finally{fs.rmSync(stage,{recursive:true,force:true});}
}
function clientConfig(raw,dataDir){
 const value=JSON.parse(raw.replace(/^\uFEFF/,''));if(value.schema!=='uuuclass.server-profile/1'||!Array.isArray(value.profiles)||value.profiles.length>50)throw Error('配置文件格式无效');
 const {validateProfile}=require('./app/server-profiles.cjs');
 const signed=value.clientFilesSignature && crypto.verify(null,Buffer.from(JSON.stringify(value.clientFiles)),require('./update-defaults.json').publicKeyPem,Buffer.from(value.clientFilesSignature,'base64'));
 if(value.clientFiles){const folder=path.join(dataDir,'deployment-files',sha(Buffer.from(JSON.stringify(value.clientFiles))));engine.noLinks(folder);fs.mkdirSync(folder,{recursive:true});
 for(const [name,entry] of Object.entries(value.clientFiles)){if(!/^[A-Za-z0-9_.-]+$/.test(name)||!entry||typeof entry.base64!=='string')throw Error('配置附件无效');const b=Buffer.from(entry.base64,'base64');if(b.length>32*1024*1024||sha(b)!==entry.sha256)throw Error('配置附件损坏');if(/\.(exe|dll)$/i.test(name)&&!signed)throw Error('程序附件需要发行者签名');fs.writeFileSync(safe(folder,name),b,{mode:0o600});}}
 const profiles=value.profiles.map(p=>{const result={};for(const k of ['id','name','mode','endpoint','port','route','appIdPool','trust','hostCapability','liveIngress','tlsCertPath','tlsKeyPath','relayConfigPath','frpcPath'])if(p[k]!==undefined)result[k]=p[k];
 for(const field of ['tlsCertPath','tlsKeyPath','relayConfigPath','frpcPath']){
 const ref=result[field];if(!ref)continue;
 if(ref.startsWith('embedded:')){const entry=value.clientFiles?.[ref.slice(9)];if(!entry||typeof entry.base64!=='string')throw Error('配置缺少所引用的本地文件');const b=Buffer.from(entry.base64,'base64');if(b.length>32*1024*1024||sha(b)!==entry.sha256)throw Error('配置附件损坏');const folder=path.join(dataDir,'deployment-files',sha(Buffer.from(JSON.stringify(value.clientFiles))));engine.noLinks(folder);fs.mkdirSync(folder,{recursive:true});const target=safe(folder,ref.slice(9));if(field==='frpcPath'&&!signed)throw Error('frpc 程序附件需要发行者签名');fs.writeFileSync(target,b,{mode:0o600});result[field]=target;}
 else if(!path.isAbsolute(ref)||!fs.existsSync(ref))throw Error('配置引用的本地文件不可用，请使用可移植配置');
 }
 if(result.liveIngress && Object.keys(result.liveIngress).length===1 && typeof result.liveIngress.room==="string")result.liveIngress=null;
 if(result.liveIngress){result.liveIngress={...result.liveIngress};for(const field of ['ca','cert','key']){const ref=result.liveIngress[field];if(!ref)continue;if(ref.startsWith('embedded:')){const name=ref.slice(9),entry=value.clientFiles?.[name];if(!signed||!entry)throw Error('媒体证书附件缺失或未签名');const folder=path.join(dataDir,'deployment-files',sha(Buffer.from(JSON.stringify(value.clientFiles))));result.liveIngress[field]=safe(folder,name);}else if(!path.isAbsolute(ref)||!fs.existsSync(ref))throw Error('媒体 mTLS '+field+' 文件不可用');}}
 return validateProfile(result);});return JSON.stringify({schema:value.schema,selectedId:value.selectedId,profiles});
}
async function importFile(file,{role,dataDir,importConfig,root,key}={}){
 const stat=fs.statSync(file);if(stat.size>600*1024*1024)throw Error('导入包过大');const bytes=fs.readFileSync(file),ext=path.extname(file).toLowerCase();let config=null,runtime=null;
 if(ext==='.uuuconfig'){if(role!=='teacher')throw Error('学生端不能导入所有者部署配置');config=bytes.toString('utf8');}
 else if(ext==='.uuuruntime')runtime=await runtimeBytes(bytes,{root,key});
 else if(ext==='.zip'){engine.checkZipDirectory(bytes);const z=await ZIP.loadAsync(bytes);const modules=Object.values(z.files).filter(f=>!f.dir);if(modules.length>2||modules.some(f=>!['owner.uuuconfig','volcengine-windows-x64.uuuruntime'].includes(f.name)||f.name!==f.unsafeOriginalName))throw Error('合并包只能包含配置及运行组件');
 const rt=z.file('volcengine-windows-x64.uuuruntime');if(rt){if(rt._data.uncompressedSize>512*1024*1024)throw Error('运行组件过大');runtime=await runtimeBytes(await rt.async('nodebuffer'),{root,key});}
 if(role==='teacher'){const c=z.file('owner.uuuconfig');if(c){if(c._data.uncompressedSize>64*1024*1024)throw Error('配置过大');config=await c.async('string');}}
 }else throw Error('请选择 .uuuconfig、.uuuruntime 或合并 ZIP');
 if(!runtime&&!config)throw Error('包内没有此客户端可导入的模块');
 if(config){if(Buffer.byteLength(config)>64*1024*1024)throw Error('配置过大');config=clientConfig(config,dataDir);}
 if(runtime)activate(runtime,root);
 const configurationResult=config?await importConfig(config):null;
 return {runtime:!!runtime,configuration:!!config,restartRequired:configurationResult?.restartRequired===true,message:'导入成功，部署配置已保存。'};
}
module.exports={sharedRoot,verifyManifest,trustedRuntime,runtimeBytes,activate,clientConfig,importFile,sha};
