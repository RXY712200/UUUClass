const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {HANDOFF_SCRIPT,buildHandoffConfig}=require('./update-handoff.cjs');
test('actual NSIS cleanup keeps data and other roles; upgrade keeps the active updater',{skip:process.platform!=='win32'},t=>{
  const makensis=process.env.UUU_NSIS_MAKENSIS;
  if(!makensis||!fs.existsSync(makensis))return t.skip('set UUU_NSIS_MAKENSIS to the existing NSIS compiler');
  const crypto=require('node:crypto');
  const dir=fs.mkdtempSync(path.join(process.env.UUU_NATIVE_TEST_ROOT||os.tmpdir(),'uuu-uninstall-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const upgrade of [true,false]){
    const name='uuuclass-uninstall-review-'+crypto.randomUUID(),data=path.join(dir,name),other=data+'-other-role';
    fs.mkdirSync(path.join(data,'temp'),{recursive:true});fs.mkdirSync(path.join(data,'logs'));fs.mkdirSync(other);t.after(()=>{fs.rmSync(data,{recursive:true,force:true});fs.rmSync(other,{recursive:true,force:true});});
    for(const file of ['saved-work.html','settings.json','temp/old-download.exe','logs/old.log'])fs.writeFileSync(path.join(data,file),'KEEP');fs.writeFileSync(path.join(other,'keep.txt'),'OTHER');
    const output=path.join(dir,upgrade?'upgrade.exe':'uninstall.exe'),script=path.join(dir,'fixture.nsi');
    // Execute the real macro in an owned filesystem fixture, never real roaming
    // profiles. Redirect only its APPDATA root, not its operations or conditions.
    const include=path.join(dir,'installer-fixture.nsh');fs.writeFileSync(include,fs.readFileSync(path.join(__dirname,'installer.nsh'),'utf8').replaceAll('$APPDATA',dir));
    fs.writeFileSync(script,`Unicode true\nRequestExecutionLevel user\nSilentInstall silent\n!include "LogicLib.nsh"\n!define APP_PACKAGE_NAME "${name}"\n!define isUpdated '${upgrade?1:0} == 1'\nOutFile "${output}"\n!include "${include}"\nSection\n!insertmacro customUnInstall\nSetErrorLevel 0\nSectionEnd\n`);
    const build=spawnSync(makensis,['/V2',script],{encoding:'utf8',windowsHide:true});assert.equal(build.status,0,build.stdout+build.stderr);
    const run=spawnSync(output,['/S'],{encoding:'utf8',windowsHide:true,timeout:10000,env:{...process.env,TEMP:dir,TMP:dir}});assert.equal(run.status,0,run.stdout+run.stderr);
    assert.equal(fs.existsSync(path.join(data,'temp')),upgrade);assert.equal(fs.existsSync(path.join(data,'logs')),upgrade);assert.equal(fs.readFileSync(path.join(data,'saved-work.html'),'utf8'),'KEEP');assert.equal(fs.readFileSync(path.join(data,'settings.json'),'utf8'),'KEEP');assert.equal(fs.readFileSync(path.join(other,'keep.txt'),'utf8'),'OTHER');
  }
});
