const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {Classroom}=require('./domain.cjs'),{Gateway}=require('./gateway.cjs'),{createClassroomAdmin}=require('./classroom-admin.cjs');
test('clean online student needs exact teacher authorization, password, current session; corrections stay audited',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-admin352-'));
 try{
 const c=new Classroom(path.join(dir,'classroom.json'));c.act('create',{title:'Isolated authorized test'});assert.deepEqual(c.current().windowPolicy,{global:true,onTop:true,overrides:{}});
 c.act('windowPolicy',{global:false,onTop:false});c.tick();assert.equal(c.current().windowPolicy.global,false);
 const gateway=new Gateway(c);const salt=crypto.randomBytes(32),N=16384,r=8,p=1;
 fs.writeFileSync(path.join(dir,'maintenance.json'),JSON.stringify({enabled:true,salt:salt.toString('base64'),hash:crypto.scryptSync('fixture-owner',salt,32,{N,r,p}).toString('base64'),N,r,p}));
 const admin=createClassroomAdmin({classroom:c,gateway,userData:dir});
 const {createClassroomAuthority}=await import('./integration/authority.mjs');const authority=createClassroomAuthority({classroom:c,gateway,options:{administrator:admin}});
 try{
 await authority.admitJoin({classroomId:c.current().id,admissionId:'admin-test'.padEnd(40,'x'),studentId:'352',name:'Test owner',socketId:'socket'});
 const identity=Object.keys(c.current().sessions)[0],record=authority.sessionFor(c.current().id,identity);
 assert.throws(()=>admin.authorize(record,'fixture-owner'),/not authorized/);
 fs.writeFileSync(path.join(dir,'administrator-authorizations.json'),JSON.stringify({classroomId:c.current().id,identities:[identity]}));
 assert.throws(()=>admin.authorize(record,'wrong'),/authentication failed/);assert.equal(admin.authorize(record,'fixture-owner').authorized,true);
 const view=admin.view(record);assert.equal(view.classes.length,1);assert.equal(view.classes[0].resume,undefined);assert.equal(view.classes[0].sessions[identity],true);
 const result=admin.correct(record,{action:'connection',payload:{studentId:identity,status:'disconnected',reason:'Isolated test correction'}});assert.equal(result.ok,true);assert.equal(c.current().maintenanceAudit.length,1);
 fs.writeFileSync(path.join(dir,'administrator-authorizations.json'),JSON.stringify({classroomId:c.current().id,identities:[]}));assert.throws(()=>admin.view(record),/not authorized/);
 }finally{authority.close();}
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
