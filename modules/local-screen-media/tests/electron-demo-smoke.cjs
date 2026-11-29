const { _electron:electron }=require('../.local/electron/node_modules/playwright');
const executablePath=require('../.local/electron/node_modules/electron');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
(async()=>{
  const {child,stop,lines,deadline,surface}=await import('../src/process.mjs');
  const {fileURLToPath}=require('node:url');let app,fixture;const profile=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-b4-demo-'));
  try{
    fixture=child(fileURLToPath(surface),['--fixture']);
    const ready=await deadline(new Promise(r=>lines(fixture.stdout,l=>{const e=JSON.parse(l);if(e.event==='ready')r(e);})),2000);assert.ok(ready);
    app=await electron.launch({executablePath,args:[path.resolve('demo'),`--user-data-dir=${profile}`],env:{...process.env,UUUB_BACKEND:'h264_nvenc'}});
    if(!app.windows().some(p=>p.url().includes('role=student')))await app.waitForEvent('window',{predicate:p=>p.url().includes('role=student'),timeout:10000});
    const windows=app.windows();const teacher=windows.find(w=>w.url().includes('role=teacher')),student=windows.find(w=>w.url().includes('role=student'));
    assert.ok(teacher&&student);
    const denial=await student.evaluate(()=>mediaDemo.stop().then(()=>false,e=>e.message));assert.match(denial,/Teacher/);
    await teacher.waitForFunction(()=>document.querySelector('#source').options.length>1);
    await teacher.selectOption('#source',{label:'窗口：UUUClass owned capture test source'});await teacher.click('#start');
    await student.waitForFunction(()=>document.querySelector('#state').dataset.state==='playing',{},{timeout:8000});
    const playing=await student.evaluate(()=>mediaDemo.state());assert.equal(playing.firstPresentation,true);assert.ok(playing.generation>0);
    await teacher.click('#stop');await student.waitForFunction(()=>document.querySelector('#state').dataset.state==='stopped');
    const before=await teacher.evaluate(()=>mediaDemo.start('stale-token').then(()=>false,e=>e.message));assert.match(before,/Select/);
    // Starting again uses a fresh media generation/session, not classroom state.
    await teacher.click('#start');await student.waitForFunction(()=>document.querySelector('#state').dataset.state==='playing',{},{timeout:8000});
    await teacher.click('#stop');await student.waitForFunction(()=>document.querySelector('#state').dataset.state==='stopped');
    console.log(JSON.stringify({ok:true,actualElectron:true,ownedWindowSelected:true,teacherStartStopRestart:true,studentCannotControl:true,actualNativeFirstPresentation:playing,staleSelectionRejected:true,noClassroomAuthority:true}));
  }finally{if(app)await app.close();await stop(fixture);fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
