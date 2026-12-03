"use strict";
const fs=require('node:fs'),path=require('node:path');
const images=require('./app/image-resources.cjs');
// Reuse the authenticated classroom channel, with small chunks under its existing
// 256 KB request bound. The document carries metadata, never repeated image bytes.
function attachResources({ops,dataDir,command,getBlob}){
  const blobs=images.store(path.join(dataDir,'image-blobs'));
  async function fetch(meta){
    let bytes=blobs.get(meta);if(bytes)return bytes;
    const value=getBlob?await getBlob(meta.sha256):await command('resourceGet',{sha256:meta.sha256});
    bytes=Buffer.from(value.data||'','base64');const actual=blobs.put(bytes);
    if(actual.sha256!==meta.sha256||actual.length!==meta.length||actual.mime!==meta.mime)throw Error('课堂图片校验失败：'+meta.ref);
    return bytes;
  }
  async function resolve(doc,allowMissing=false){
    const known=images.checkMap(doc.resources),entries=[],missing=[];
    let refs;try{refs=images.references(doc);}catch(error){if(!allowMissing)throw error;return {...known,missing:[error.message]};}
    for(const ref of refs){
      try{
        const existing=known.entries.find(e=>e.ref===ref);
        if(existing){await fetch(existing);entries.push(existing);continue;}
        if(!doc.localPath)throw Error('请导入图片或打开已保存的 HTML 文件');
        const bytes=images.localImage(path.dirname(doc.localPath),ref);entries.push({ref,...blobs.put(bytes)});
      }catch(error){if(!allowMissing)throw Error('图片 '+ref+'：'+error.message);missing.push(ref);}
    }
    return {version:1,entries,missing};
  }
  async function stage(doc,allowMissing){
    const resources=await resolve(doc,allowMissing);
    if(!resources.entries.length)return resources;
    const {missing}=await command('resourceMissing',{hashes:[...new Set(resources.entries.map(e=>e.sha256))]});
    for(const hash of missing){const e=resources.entries.find(e=>e.sha256===hash),b=blobs.get(e);
      try{for(let offset=0;offset<b.length;offset+=131072)await command('resourcePut',{sha256:hash,total:b.length,offset,data:b.subarray(offset,offset+131072).toString('base64')});}
      catch(error){if(!allowMissing)throw Error('图片上传失败：'+e.ref+'；'+error.message);resources.missing.push(e.ref);}
    }
    return resources;
  }
  ops['resource-import']=async({filePath,resources})=>{
    if(!fs.statSync(filePath).isFile()||fs.statSync(filePath).size>images.MAX)throw Error('每张图片须小于 700 KB');
    const b=fs.readFileSync(filePath),meta=blobs.put(b);let ref=path.basename(filePath);
    const entries=images.checkMap(resources).entries;
    if(entries.some(e=>e.ref===ref&&e.sha256!==meta.sha256))ref=meta.sha256.slice(0,8)+'-'+ref;
    ref=images.relative(ref);return {ref,entry:{ref,...meta}};
  };
  ops['resource-material']=async({material})=>{
    const result=await command('getMaterial',{material:material.id});
    const payload=result.material||result;
    const b=Buffer.from(payload.data,'base64'),meta=blobs.put(b);
    if(meta.sha256!==material.sha256)throw Error('课堂图片校验失败');
    const ref='materials/'+meta.sha256.slice(0,12)+path.extname(material.name||'.png');
    return {ref,entry:{ref,...meta}};
  };
  ops['preview-build']=async doc=>{
    // Validate authored bytes before parse5 or resource substitution can repair them.
    const validation=ops['validate-html'](doc);if(!validation.ok)return validation;
    try{const resources=await resolve(doc);const rendered=images.render({...doc,resources},blobs);
      const mode=['external','internal'].includes(doc.cssMode)?doc.cssMode:'legacy';
      const document=require('./preview-ops.cjs').buildPreviewDocument(rendered.html,rendered.css,mode,doc.cssFilename);
      if(Buffer.byteLength(document,'utf8')>1900000)throw Error('预览图片合计过大（预览上限约 1.8 MB），请使用较小图片。源代码和资源仍保留');
      return {ok:true,mode,document};}

    catch(error){return {ok:false,code:'resource',message:error.message};}
  };
  const original=ops.command;
  ops.command=async value=>{
    if(['prepare','publish','draft','submit'].includes(value.op)){
      const doc=value.args||{},allowMissing=value.op==='draft'||doc.collect===true;
      const resources=await stage(doc,allowMissing);
      const {localPath,...args}=doc;value={...value,args:{...args,resources}};
    }
    return original(value);
  };
  for(const name of ['local-save','local-save-as']){const save=ops[name];ops[name]=async doc=>save({...doc,resources:await resolve(doc),resourceStore:blobs});}
  return {blobs,resolve,stage};
}
module.exports={attachResources};
