const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const images=require('./image-resources.cjs'),{Classroom}=require('./domain.cjs'),{Gateway}=require('./gateway.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const html=body=>'<!doctype html><html><head><title>Images</title></head><body>'+body+'</body></html>';
test('scoped chunk transport, immutable resource maps, correction/library and archive recovery',async()=>{
  const {createClassroomAuthority}=await import('./integration/authority.mjs');
  const {startTeacherTransport}=await import('./integration/teacher-host.mjs');
  const {createClassroomTransportClient}=await import('./modules/classroom-transport/src/transport.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-images-'));
  const domain=new Classroom(path.join(dir,'class.json'),Date.now,{}),gateway=new Gateway(domain);
  domain.act('create',{title:'images'});domain.act('importRoster',{records:[{id:'001',name:'A'},{id:'002',name:'B'}]});
  const authority=await createClassroomAuthority({classroom:domain,gateway,options:{requireJoinCapability:false}});
  const host=await startTeacherTransport({authority,port:0,tls:null});const clients=[];
  try{
    for(let i=0;i<2;i++){
      const store={getResumeCredential:()=>'',getAdmissionId:()=>'',setResumeCredential(){},setAdmissionId(){},clear(){}};
      const c=createClassroomTransportClient({endpoint:host.endpoint,credentialStore:store,allowLoopbackHttp:true});clients.push(c);c.connect();
      const until=Date.now()+5000;while(!c.getState().connected&&Date.now()<until)await new Promise(r=>setTimeout(r,30));
      assert.equal((await c.join({classroomId:domain.current().id,operationId:'join'+i,admissionId:String(i+1).repeat(40),studentId:i?'002':'001',name:i?'B':'A'})).ok,true);
    }
    async function cmd(i,operation,args={}){const r=await clients[i].command({operation,args,operationId:crypto.randomUUID()});if(!r.ok)throw Error(r.error?.message);return r.result;}
    const teacher=images.image(png);domain.resourceCommand('resourcePut',{sha256:teacher.sha256,total:png.length,offset:0,data:png.toString('base64')});
    const map={version:1,entries:[{ref:'teacher.png',...teacher}]};
    domain.act('publish',{title:'images',minutes:3,html:html('<img src="teacher.png">'),css:'',resources:map});
    assert.deepEqual((await cmd(0,'resourceMissing',{hashes:[teacher.sha256]})).missing,[]);
    assert.equal((await cmd(0,'resourceGet',{sha256:teacher.sha256})).data,png.toString('base64'));
    // A real GIF, padded in a legal comment extension, exercises multiple chunks.
    const header=Buffer.from('47494638396101000100800000000000ffffff21f90401000000002c0000000001000100000202440100','hex');
    const blocks=[];for(let i=0;i<600;i++)blocks.push(Buffer.from([255]),Buffer.alloc(255,65));
    const gif=Buffer.concat([header,Buffer.from([0x21,0xfe]),...blocks,Buffer.from([0,0x3b])]),local=images.image(gif);
    for(let offset=0;offset<gif.length;offset+=131072)await cmd(0,'resourcePut',{sha256:local.sha256,total:gif.length,offset,data:gif.subarray(offset,offset+131072).toString('base64')});
    await assert.rejects(cmd(1,'resourceGet',{sha256:local.sha256}),/authorized/);
    const resources={version:1,entries:[...map.entries,{ref:'student.gif',...local},{ref:'same.gif',...local}]};
    const answer={exercise:domain.current().exercises[0].id,html:html('<img src="teacher.png"><img srcset="student.gif 1x, same.gif 2x">'),css:'body{background:url(student.gif)}',cssMode:'external',cssFilename:'lesson.css',resources,version:1};
    await cmd(0,'draft',answer);await cmd(0,'submit',{...answer,version:2});
    const submitted=domain.current().exercises[0].submissions['001'];assert.equal(submitted.resources.entries.length,3);assert.equal(Object.keys(domain.s.resourceBlobs).length,2);
    const definition={title:'correction',minutes:3,html:submitted.html,css:submitted.css,cssFilename:'lesson.css',resources:submitted.resources};domain.act('prepare',definition);
    assert.deepEqual(domain.s.library[0].resources.entries,resources.entries);
    const cache=images.store(path.join(dir,'cache'));for(const blob of Object.values(domain.s.resourceBlobs))cache.put(Buffer.from(blob.data,'base64'));
    const rendered=images.render({...definition,cssFilename:''},cache);assert.match(rendered.html,/data:image\/png;base64/);assert.match(rendered.css,/data:image\/gif;base64/);assert.equal(submitted.html,answer.html);
    assert.throws(()=>images.render({html:html('<img src="missing.png">'),resources:map},cache),/missing.png/);
    assert.equal(images.references({html:html('<br><p>old</p>'),css:''}).length,0);
    domain.act('end');const record={...domain.s.classes[0],resourceBlobs:domain.s.resourceBlobs};
    const zip=require('./classroom-zip.cjs'),file=path.join(dir,'class.zip');await zip.exportClassroomZip({classroom:record,file});
    const read=await zip.readClassroomZip(file),restored=new Classroom(path.join(dir,'restored.json'),Date.now,{});restored.importHistory(read.classroom);
    assert.equal(Object.keys(restored.s.resourceBlobs).length,2);assert.equal(restored.s.resourceBlobs[local.sha256].data,gif.toString('base64'));
  }finally{clients.forEach(c=>c.close());await host.close();authority.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('relative references, CSS tokenizer, missing delimiter and ordinary optional HTML tags',()=>{
  assert.deepEqual(images.references({html:html('<img src="images/a.png" style="background:url(images/b.png)">'),css:'.x{background:url("images/a.png")}',cssFilename:'lesson.css'}),['images/a.png','images/b.png']);
  assert.throws(()=>images.references({html:html('<img src="../outside.png">')}),/项目内/);
  const {validateHtmlDocument:validate}=require('./preview.js');assert.equal(validate(html('<span>ok</span>')).ok,true);
  const invalid=validate(html('<span>bad</span\n'));assert.equal(invalid.ok,false);assert.match(invalid.message,/第 1 行.*缺少 >/);
  assert.equal(validate(html('<ul><li>one<li>two</ul><br><p>last')).ok,true);
  assert.equal(validate(html('<b><i>bad</b></i>')).ok,false);
});
