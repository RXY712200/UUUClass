'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const ZIP=require('./app/node_modules/jszip'),P=require('./provisioning.cjs');
let job;
async function ensureRuntime({onProgress=()=>{}}={}){
 const ready=P.trustedRuntime();if(ready)return ready;
 if(job)return job;
 job=(async()=>{
  const shared=P.sharedRoot();fs.mkdirSync(shared,{recursive:true});
  const lock=path.join(shared,'prepare.lock');let owned=false;const until=Date.now()+180000;
  while(!owned){try{fs.writeFileSync(lock,String(process.pid),{flag:'wx'});owned=true;}catch(e){
    if(e.code!=='EEXIST')throw e;
    try{const pid=Number(fs.readFileSync(lock,'utf8'));if(Number.isInteger(pid)&&pid>0)process.kill(pid,0);else throw Error('stale');}catch{try{fs.unlinkSync(lock);}catch{}continue;}
    onProgress('正在等待本机媒体组件准备');if(Date.now()>=until)throw Error('本机媒体组件准备超时，请重试');await new Promise(resolve=>setTimeout(resolve,500));
  }}
  try {
  const existing=P.trustedRuntime();if(existing)return existing;
  const assets=path.join(__dirname,'runtime-assets'),key=require('./update-defaults.json').publicKeyPem;
  const privateBundle=path.join(assets,'offline.uuuruntime');
  if(fs.existsSync(privateBundle)){onProgress('正在准备本机媒体组件');P.activate(await P.runtimeBytes(fs.readFileSync(privateBundle)));return P.trustedRuntime();}
  const signed=JSON.parse(fs.readFileSync(path.join(assets,'recipe.json'),'utf8')),r=signed.recipe;
  if(!crypto.verify(null,Buffer.from(JSON.stringify(r)),key,Buffer.from(signed.signature,'base64')))throw Error('媒体组件准备清单签名无效');
  P.verifyManifest(r.runtime,key);
  if(r.schema!=='uuuclass.runtime-recipe/1'||r.url!=='https://portal.volccdn.com/obj/volcfe/cloud-universal-doc/upload_ea0375d4e0a1dba99e6c4adc082da1b3.zip'||r.bytes!==54226331||r.sha256!=='3c90a7cb0e57a4e6b1f5eda3fa8dbfdb190635360a149cb739098713623463d7')throw Error('媒体 SDK 版本不兼容');
  const cache=path.join(P.sharedRoot(),'download-cache');fs.mkdirSync(cache,{recursive:true});const target=path.join(cache,r.sha256+'.zip');
  let bytes;try{bytes=fs.readFileSync(target);if(bytes.length!==r.bytes||P.sha(bytes)!==r.sha256)bytes=null;}catch{}
  if(!bytes){onProgress('正在下载媒体组件');let url=r.url,response;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);try{
   for(let hop=0;hop<4;hop++){const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='portal.volccdn.com'||u.port||u.username||u.password)throw Error('媒体下载来源无效');response=await fetch(url,{redirect:'manual',signal:controller.signal});if(response.status>=300&&response.status<400){url=new URL(response.headers.get('location'),url).href;await response.body?.cancel();continue;}break;}
   if(response.status!==200)throw Error('媒体组件下载失败，请重试');const chunks=[];let count=0;for await(const chunk of response.body){count+=chunk.length;if(count>r.bytes)throw Error('媒体组件下载大小异常');chunks.push(chunk);onProgress('正在下载媒体组件 '+Math.floor(count*100/r.bytes)+'%');}bytes=Buffer.concat(chunks);
   if(bytes.length!==r.bytes||P.sha(bytes)!==r.sha256)throw Error('媒体组件校验失败');fs.writeFileSync(target,bytes);
  }finally{clearTimeout(timer);}}
  onProgress('正在校验媒体组件');const zip=await ZIP.loadAsync(bytes),files=[];
  for(const f of r.runtime.manifest.files){const mapping=r.mappings.find(m=>m.path===f.path);let b;if(mapping){const entry=zip.file(mapping.source);if(!entry||entry._data.uncompressedSize!==f.bytes)throw Error('媒体 SDK 文件缺失');b=await entry.async('nodebuffer');}else b=fs.readFileSync(path.join(assets,f.path));if(b.length!==f.bytes||P.sha(b)!==f.sha256)throw Error('媒体组件文件校验失败');files.push([f.path,b]);}
  P.activate({envelope:r.runtime,files,key,directory:P.sha(Buffer.from(JSON.stringify(r.runtime)))});onProgress('媒体组件已就绪');return P.trustedRuntime();
  }finally{if(owned)fs.unlinkSync(lock);}
 })().finally(()=>{job=null;});return job;
}
function automaticRuntime({onReady=async()=>{}}={}){
 let running=null,closed=false,status={phase:'preparing',message:'正在准备媒体组件'};
 async function retry(){if(running)return running;status={phase:'preparing',message:'正在准备媒体组件'};
 running=ensureRuntime({onProgress:message=>{status={phase:'preparing',message};}}).then(async()=>{if(!closed)await onReady();status={phase:'ready',message:'媒体组件已就绪'};}).catch(error=>{status={phase:'failed',message:'媒体组件准备失败：'+error.message+'；可点击重试'};}).finally(()=>{running=null;});return running;}
 if(fs.existsSync(path.join(__dirname,'runtime-assets','recipe.json')))setImmediate(()=>void retry());
 return {state:()=>status,retry,close:()=>{closed=true;}};
}
module.exports={ensureRuntime,automaticRuntime};
