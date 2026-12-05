'use strict';
// Runs under the bootstrap's bundled official Node, or the verified installed core.
const fs=require('node:fs'),path=require('node:path');
let engine;
function argumentsOf(values){const out={};for(let i=0;i<values.length;i++){if(!values[i].startsWith('--')||!values[i+1])throw Error('Invalid maintenance arguments');out[values[i].slice(2)]=values[++i];}return out;}
function clean(error){return String(error?.stack||error).replace(/https?:\/\/[^\s]+/g,u=>{try{const x=new URL(u);return x.origin+x.pathname;}catch{return '[URL]';}});}
function reporter(args){
 let state={phase:'starting',pid:process.pid,position:0,total:0,detail:'',done:0,code:0},last=0;
 const phases={starting:'正在启动组件工具',recover:'正在检查安装目录与恢复状态',query:'正在查询可信发行',detect:'正在检查可复用组件',download:'正在下载组件',extract:'正在校验并解压组件',verify:'正在校验完整安装文件',apply:'正在安装组件',commit:'正在完成安装校验',complete:'组件操作完成',error:'组件操作失败'};
 function write(force=false){const now=Date.now();if(!force&&now-last<250)return;last=now;
  const label=phases[state.phase]||state.phase;
  if(args.progress){// Windows profile readers may omit FILE_SHARE_DELETE. Do not rename their open INI.
   // Completion is the last field, so an overlapping read cannot observe early success.
   const lines=Object.entries({...state,label}).filter(([k])=>k!=='done');lines.push(['done',state.done]);
   const bytes=Buffer.from('\ufeff[status]\r\n'+lines.map(([k,v])=>k+'='+String(v).replace(/[\r\n]/g,' ')).join('\r\n')+'\r\n','utf16le');
   for(let attempt=0;;attempt++){try{fs.writeFileSync(args.progress,bytes);break;}catch(e){if(attempt>=9||!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25);}}}
  if(args.diagnostic)fs.appendFileSync(args.diagnostic,JSON.stringify({at:new Date().toISOString(),command:args.command,role:args.role,root:args.root,cache:args.cache,...state})+'\n');
 }
 function update(p={}){const changed=p.phase&&p.phase!==state.phase;state={...state,...p};state.total=Number(p.total||0);state.position=state.total?Math.floor(Number(p.received||0)*1000/state.total):0;state.detail=state.total?(p.component||'')+' '+(Number(p.received||0)/1048576).toFixed(1)+' / '+(state.total/1048576).toFixed(1)+' MB':(p.component||'');write(changed||p.done===1);}
 write(true);return {update,finish:(code,error)=>{if(error&&args.diagnostic)fs.appendFileSync(args.diagnostic,clean(error)+'\n');update({phase:code?'error':'complete',done:1,code});}};
}
async function run(args){
 const progress=reporter(args);let cancellation;
 try{
 engine=require('./components.cjs');
 const command=args.command,role=args.role,root=path.resolve(args.root),channel=JSON.parse(fs.readFileSync(args.channel,'utf8'));
 if(!['teacher','student'].includes(role))throw Error('Invalid role');
 const cache=path.resolve(args.cache||path.join(path.dirname(root),'.uuuclass-cache-'+role));
 const controller=new AbortController();if(args.cancel)cancellation=setInterval(()=>{if(fs.existsSync(args.cancel))controller.abort(new Error('用户取消安装组件准备'));},200);const budget=600000;const timer=setTimeout(()=>controller.abort(),budget);const hard=setTimeout(()=>process.exit(124),budget+15000);
 try{
  progress.update({phase:command==='prepare'?'recover':command});let result;
  if(command==='prepare'){
   progress.update({phase:'recover'});await engine.recover({root,role,channel});let release;
   const selected=path.join(cache,'selected.json');
   if(args.selected==='true'&&fs.existsSync(selected)){const envelope=JSON.parse(fs.readFileSync(selected));release={envelope,manifest:engine.verifyEnvelope(envelope,channel,{role}),net:engine.channelOptions(channel,controller.signal)};}
   result=await engine.prepare({channel,role,root,cache,currentVersion:args.current||'0.0.0',signal:controller.signal,release,onProgress:p=>progress.update(p)});
   if(result.action==='local-newer')throw Error('Installed version is newer; downgrade refused');
   result={...result,stage:path.join(result.prepared,'payload')};
  }else if(command==='apply')result=await engine.applyPrepared({root,role,channel,prepared:args.prepared,deferCommit:true});
  else if(command==='commit'||command==='finalize')result=await engine.commit({root,role,channel,finalize:command==='finalize',version:args.version});
  else if(command==='recover')result={recovered:await engine.recover({root,role,channel,restorePrevious:args.previous==='true'})};
  else if(command==='verify'){const installed=engine.readInstalled(root,channel,role);if(!installed||installed.manifest.version!==args.version)throw Error('Restart role/version mismatch');await engine.verifyTree(root,installed.manifest,controller.signal);result={verified:true,role,version:args.version};}
  else throw Error('Unknown maintenance command');
  if(args.result){fs.writeFileSync(args.result,JSON.stringify(result,null,2));fs.writeFileSync(args.result+'.ini',Buffer.from('\ufeff[plan]\r\nstage='+String(result.stage||'')+'\r\nprepared='+String(result.prepared||'')+'\r\nversion='+String(result.manifest?.version||result.version||'')+'\r\n','utf16le'));}
  progress.finish(0);return result;
 }finally{clearTimeout(timer);clearTimeout(hard);}
 }catch(error){progress.finish(1,error);throw error;}finally{clearInterval(cancellation);}
}
if(require.main===module){let args;try{args=argumentsOf(process.argv.slice(2));}catch(e){console.error(e.message);process.exit(2);}run(args).then(r=>console.log(JSON.stringify(args.progress?{action:r.action,version:r.version||r.manifest?.version,role:args.role}:r))).catch(e=>{if(args?.result)fs.writeFileSync(args.result+'.error.txt',clean(e));console.error(e.message);process.exitCode=1;});}
module.exports={run};
