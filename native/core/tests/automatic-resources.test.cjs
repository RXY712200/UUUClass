const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Classroom}=require('../../../domain.cjs'),{Gateway}=require('../../../gateway.cjs'),{attachResources}=require('../resource-ops.cjs'),{previewOps}=require('../preview-ops.cjs'),{writeSourceFile}=require('../../../local-source.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==','base64');
const html=ref=>'<!doctype html><html><head><title>Images</title></head><body><img src="'+ref+'"></body></html>';
test('automatic simultaneous cross-student transfer sends shared bytes once and tracks changed local content',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-auto-images-'));try{
 const d=new Classroom(path.join(dir,'class.json'),Date.now,{}),g=new Gateway(d);d.act('create',{title:'Automatic images'});d.act('importRoster',{records:[{id:'001',name:'A'},{id:'002',name:'B'}]});
 d.act('publish',{title:'Images',minutes:3,html:html(''),css:''});let bytes=0,queries=0;const clients=[];
 for(let i=0;i<2;i++){
  const id=i?'002':'001',name=i?'B':'A',token='token'+i;g.command('student',i+1,'join',{id,name,token});
  const root=path.join(dir,'project'+i);fs.mkdirSync(root);const ref=i?'b.png':'a.png';fs.writeFileSync(path.join(root,ref),png);
  const command=async(op,args)=>{if(op==='resourcePut')bytes+=Buffer.from(args.data,'base64').length;if(op==='resourceMissing')queries++;const r=g.command('student',i+1,op,{...args,id,token});return r;};
  const ops={...previewOps(),command:({op,args})=>command(op,args),'local-save':v=>writeSourceFile(v.filePath,v),'local-save-as':async v=>writeSourceFile(path.join(root,'first.html'),await v.resolveResources(path.join(root,'first.html')))};
  const attached=attachResources({ops,dataDir:path.join(dir,'data'+i),command,scopeKey:()=>d.current().id,materials:()=>d.current().materials||[]});
  clients.push({ops,attached,root,ref,doc:{html:html(ref),css:'',cssMode:'internal',localPath:path.join(root,'index.html'),exercise:d.current().exercises[0].id,version:1}});
 }
 await Promise.all(clients.map(c=>c.ops.command({op:'draft',args:c.doc})));assert.equal(bytes,png.length);
 const after=queries;await clients[1].attached.stage(clients[1].doc,false);assert.equal(queries,after);assert.equal(bytes,png.length);
 fs.writeFileSync(path.join(clients[1].root,'b.png'),gif);await clients[1].ops.command({op:'draft',args:{...clients[1].doc,version:2}});assert.equal(bytes,png.length+gif.length);
 const records=d.current().exercises[0].drafts;assert.notEqual(records['001'].resources.entries[0].sha256,records['002'].resources.entries[0].sha256);
 for(const c of clients){assert.equal((await c.ops['preview-build'](c.doc)).ok,true);const before=bytes;await c.ops['local-save-as']({...c.doc,localPath:''});assert.equal(bytes,before);assert.equal(fs.readFileSync(path.join(c.root,'first.html'),'utf8'),c.doc.html);}
 assert.equal((await clients[0].ops['preview-build']({...clients[0].doc,html:html('missing.png')})).ok,false);
 assert.equal((await clients[0].ops['preview-build']({...clients[0].doc,html:html('').replace('<img src="">','')})).ok,true);
 t.diagnostic(JSON.stringify({sharedImageUploadBytes:png.length,secondStudentDuplicateBytes:0,changedImageUploadBytes:gif.length,localSaveUploadBytes:0}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
