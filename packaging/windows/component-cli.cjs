'use strict';
// Runs under the bootstrap's bundled official Node, or the verified installed core.
const fs=require('node:fs'),path=require('node:path');
const engine=require('./components.cjs');
function argumentsOf(values){const out={};for(let i=0;i<values.length;i++){if(!values[i].startsWith('--')||!values[i+1])throw Error('Invalid maintenance arguments');out[values[i].slice(2)]=values[++i];}return out;}
async function run(args){
 const command=args.command,role=args.role,root=path.resolve(args.root),channel=JSON.parse(fs.readFileSync(args.channel,'utf8'));
 if(!['teacher','student'].includes(role))throw Error('Invalid role');
 const cache=path.resolve(args.cache||path.join(path.dirname(root),'.uuuclass-cache-'+role));
 const controller=new AbortController();const budget=600000;const timer=setTimeout(()=>controller.abort(),budget);const hard=setTimeout(()=>process.exit(124),budget+15000);
 try{
  let result;
  if(command==='prepare'){
   await engine.recover({root,role,channel});let release;
   const selected=path.join(cache,'selected.json');
   if(args.selected==='true'&&fs.existsSync(selected)){const envelope=JSON.parse(fs.readFileSync(selected));release={envelope,manifest:engine.verifyEnvelope(envelope,channel,{role}),net:engine.channelOptions(channel,controller.signal)};}
   result=await engine.prepare({channel,role,root,cache,currentVersion:args.current||'0.0.0',signal:controller.signal,release});
   if(result.action==='local-newer')throw Error('Installed version is newer; downgrade refused');
   result={...result,stage:path.join(result.prepared,'payload')};
  }else if(command==='apply')result=await engine.applyPrepared({root,role,channel,prepared:args.prepared,deferCommit:true});
  else if(command==='commit'||command==='finalize')result=await engine.commit({root,role,channel,finalize:command==='finalize',version:args.version});
  else if(command==='recover')result={recovered:await engine.recover({root,role,channel,restorePrevious:args.previous==='true'})};
  else if(command==='verify'){const installed=engine.readInstalled(root,channel,role);if(!installed||installed.manifest.version!==args.version)throw Error('Restart role/version mismatch');await engine.verifyTree(root,installed.manifest,controller.signal);result={verified:true,role,version:args.version};}
  else throw Error('Unknown maintenance command');
  if(args.result){fs.writeFileSync(args.result,JSON.stringify(result,null,2));fs.writeFileSync(args.result+'.ini',Buffer.from('\ufeff[plan]\r\nstage='+String(result.stage||'')+'\r\nprepared='+String(result.prepared||'')+'\r\nversion='+String(result.manifest?.version||result.version||'')+'\r\n','utf16le'));}
  return result;
 }finally{clearTimeout(timer);clearTimeout(hard);}
}
if(require.main===module){let args;try{args=argumentsOf(process.argv.slice(2));}catch(e){console.error(e.message);process.exit(2);}run(args).then(r=>console.log(JSON.stringify(r))).catch(e=>{if(args?.result)fs.writeFileSync(args.result+'.error.txt',String(e.message));console.error(e.message);process.exitCode=1;});}
module.exports={run};
