"use strict";
// Document-scoped references. Stored source is never rewritten; only the confined
// preview tree receives data URLs. Keep the existing 700 KB material envelope limit.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const parse5=require('parse5'),postcss=require('postcss'),values=require('postcss-value-parser');
const MAX=700000,hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function image(bytes){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX)throw Error('图片须小于 700 KB');
  let mime='';
  if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))mime='image/png';
  else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)mime='image/jpeg';
  else if(/^GIF8[79]a$/.test(bytes.toString('ascii',0,6)))mime='image/gif';
  else if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')mime='image/webp';
  if(!mime)throw Error('仅支持 PNG/JPEG/GIF/WebP 图片');
  const size=require('image-size').imageSize(bytes);
  if(!size.width||!size.height)throw Error('图片文件无效');
  return {sha256:hash(bytes),mime,length:bytes.length};
}
function relative(ref){
  let value;try{value=decodeURIComponent(String(ref).split(/[?#]/)[0]).replaceAll('\\','/');}catch{throw Error('图片路径无效：'+ref);}
  if(!value||value.startsWith('/')||/^[a-z][a-z\d+.-]*:/i.test(value)||value.split('/').includes('..'))throw Error('图片路径必须位于所选项目内：'+ref);
  return path.posix.normalize(value);
}
function cssRefs(css,base,add,rewrite){
  const root=postcss.parse(css||'');
  root.walkDecls(d=>{const parsed=values(d.value);parsed.walk(n=>{if(n.type!=='function'||n.value.toLowerCase()!=='url')return;
    const ref=values.stringify(n.nodes).trim().replace(/^(['"])([\s\S]*)\1$/,'$2');
    const replacement=add(ref,base);if(rewrite&&replacement)n.nodes=[{type:'string',quote:'"',value:replacement}];
  });if(rewrite)d.value=parsed.toString();});return root.toString();
}
function transform(html,css,cssFilename,visit,rewrite=false){
  const tree=parse5.parse(html||'');
  const walk=node=>{
    for(const a of node.attrs||[]){
      if(node.tagName==='img'&&a.name==='src'){const v=visit(a.value,'');if(rewrite&&v)a.value=v;}
      if(['img','source'].includes(node.tagName)&&a.name==='srcset'){
        // Data URLs contain commas; keep these self-contained candidates unchanged.
        if(!a.value.trim().startsWith('data:'))a.value=a.value.split(',').map(candidate=>{const m=/^(\s*)(\S+)([\s\S]*)$/.exec(candidate);if(!m)return candidate;const v=visit(m[2],'');return rewrite&&v?m[1]+v+m[3]:candidate;}).join(',');
      }
      if(a.name==='style'){const v=cssRefs('x{'+a.value+'}','',visit,rewrite);if(rewrite)a.value=v.slice(v.indexOf('{')+1,v.lastIndexOf('}'));}
    }
    if(node.tagName==='style')for(const child of node.childNodes||[])if(child.nodeName==='#text'){const v=cssRefs(child.value,'',visit,rewrite);if(rewrite)child.value=v;}
    for(const child of node.childNodes||[])walk(child);
  };walk(tree);
  const styled=cssRefs(css,cssFilename?path.posix.dirname(cssFilename):'',visit,rewrite);
  return {html:rewrite?parse5.serialize(tree):html,css:rewrite?styled:css};
}
function references(doc){
  const refs=new Set();transform(doc.html,doc.css,doc.cssFilename,(ref,base)=>{
    if(!ref||/^data:/i.test(ref)||ref.startsWith('#'))return;
    const name=relative(ref),resolved=relative(path.posix.join(base,name));refs.add(resolved);
  });if(refs.size>30)throw Error('每份文档最多关联 30 张图片');return [...refs];
}
function checkMap(map){
  if(map==null)return {version:1,entries:[]};
  if(map.version!==1||!Array.isArray(map.entries)||map.entries.length>30)throw Error('图片资源映射无效');
  const names=new Set();for(const e of map.entries){if(relative(e.ref)!==e.ref||names.has(e.ref)||!/^[a-f\d]{64}$/.test(e.sha256)||!['image/png','image/jpeg','image/gif','image/webp'].includes(e.mime)||!Number.isSafeInteger(e.length)||e.length<1||e.length>MAX)throw Error('图片资源映射无效');names.add(e.ref);}
  return structuredClone(map);
}
function store(directory){
  fs.mkdirSync(directory,{recursive:true});
  return {
    put(bytes){const meta=image(bytes),file=path.join(directory,meta.sha256);if(!fs.existsSync(file))fs.writeFileSync(file,bytes,{flag:'wx'});return meta;},
    get(meta){const file=path.join(directory,meta.sha256);if(!fs.existsSync(file))return null;const b=fs.readFileSync(file),actual=image(b);if(actual.sha256!==meta.sha256||actual.mime!==meta.mime||actual.length!==meta.length)throw Error('图片校验失败：'+meta.ref);return b;},
  };
}
function localImage(root,ref){
  const boundary=fs.realpathSync(root),file=fs.realpathSync(path.join(boundary,relative(ref)));
  const rel=path.relative(boundary,file);if(rel.startsWith('..')||path.isAbsolute(rel)||!fs.statSync(file).isFile())throw Error('图片超出所选项目：'+ref);
  if(fs.statSync(file).size>MAX)throw Error('图片超过 700 KB：'+ref);return fs.readFileSync(file);
}
function render(doc,blobs){
  const entries=checkMap(doc.resources).entries;
  return transform(doc.html,doc.css,doc.cssFilename,(ref,base)=>{
    if(!ref||/^data:/i.test(ref)||ref.startsWith('#'))return null;
    const name=relative(path.posix.join(base,relative(ref))),e=entries.find(x=>x.ref===name),bytes=e&&blobs.get(e);
    if(!bytes)throw Error('缺少图片：'+ref);return 'data:'+e.mime+';base64,'+bytes.toString('base64');
  },true);
}
module.exports={MAX,image,hash,relative,references,checkMap,store,localImage,render};
