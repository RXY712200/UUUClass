const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Classroom}=require('../../../domain.cjs'),{Gateway}=require('../../../gateway.cjs'),{attachResources}=require('../resource-ops.cjs'),{previewOps}=require('../preview-ops.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
test('native teacher image import, authored preview correction and Save As retain original source',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-native-images-'));
 try{
  const domain=new Classroom(path.join(dir,'class.json'),Date.now,{}),g=new Gateway(domain);domain.act('create',{title:'Native image workflow'});
  const cmd=async(op,args)=>g.command('teacher',1,op,args),ops={...previewOps(),command:({op,args})=>cmd(op,args),'local-save':v=>require('../../../local-source.cjs').writeSourceFile(v.filePath,v),'local-save-as':v=>require('../../../local-source.cjs').writeSourceFile(v.filePath,v)};
  attachResources({ops,dataDir:dir,command:cmd,getBlob:h=>domain.s.resourceBlobs[h]});
  await cmd('addMaterial',{name:'one.png',type:'image/png',size:png.length,data:png.toString('base64')});
  const material=domain.s.classes[0].materials[0],entry=await ops['resource-material']({material});
  const html='<!doctype html><html><head><title>Images</title></head><body><img src="'+entry.ref+'"><span>text</span></body></html>',resources={version:1,entries:[entry.entry]},doc={html,css:'',cssMode:'internal',resources};
  const preview=await ops['preview-build'](doc);assert.equal(preview.ok,true,preview.message);assert.match(preview.document,/data:image\/png;base64/);
  assert.equal((await ops['preview-build']({...doc,html:html.replace('</span>','</span\n')})).ok,false);
  assert.equal((await ops['preview-build'](doc)).ok,true);
  const target=path.join(dir,'saved','index.html');await ops['local-save']({...doc,filePath:target});assert.equal(fs.readFileSync(target,'utf8'),html);assert.deepEqual(fs.readFileSync(path.join(path.dirname(target),entry.ref)),png);
  await ops.command({op:'publish',args:{...doc,title:'Published images',minutes:3}});assert.equal(domain.current().exercises[0].resources.entries[0].sha256,entry.entry.sha256);
  const one=path.join(dir,'one.png');fs.writeFileSync(one,png);const imported=await ops['resource-import']({filePath:one,resources});assert.equal(imported.entry.sha256,entry.entry.sha256);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
