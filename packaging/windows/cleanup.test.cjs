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
test('actual Windows helper restores provisioned runtime, keeps new package files, cleans its download and attempt',{skip:process.platform!=='win32'},t=>{
  if(spawnSync('gcc',['--version'],{windowsHide:true}).error)return t.skip('native fixture compiler unavailable');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-cleanup-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const install=path.join(dir,'installed role'),data=path.join(dir,'role-data'),runtime=path.join(install,'resources','media-runtime');
  fs.mkdirSync(path.join(runtime,'sdk'),{recursive:true});fs.mkdirSync(data);fs.writeFileSync(path.join(runtime,'sdk','operator-only.dll'),'operator');fs.writeFileSync(path.join(runtime,'generic.txt'),'old');fs.writeFileSync(path.join(runtime,'obsolete.txt'),'retired');fs.writeFileSync(path.join(install,'resources','version.txt'),'0.2.0');fs.writeFileSync(path.join(data,'saved-work.html'),'KEEP');
  const source=path.join(dir,'native.c'),app=path.join(install,'app.exe');
  fs.writeFileSync(source,'#include <windows.h>\n#include <wchar.h>\n#include <stdio.h>\nint main(void){WCHAR *p=wcsstr(GetCommandLineW(),L"/D=");if(p){WCHAR file[4096];swprintf(file,4096,L"%ls\\\\resources\\\\media-runtime\\\\sdk\\\\operator-only.dll",p+3);DeleteFileW(file);swprintf(file,4096,L"%ls\\\\resources\\\\media-runtime\\\\obsolete.txt",p+3);DeleteFileW(file);swprintf(file,4096,L"%ls\\\\resources\\\\media-runtime\\\\generic.txt",p+3);FILE *f=_wfopen(file,L"w");if(f){fputs("new",f);fclose(f);}}return 0;}');
  const compile=spawnSync('gcc',[source,'-o',app,'-static','-s'],{encoding:'utf8',windowsHide:true});assert.equal(compile.status,0,compile.stderr);
  const artifact=path.join(dir,'uuuclass-update-1234abcd.exe');fs.copyFileSync(app,artifact);
  const attempt=fs.mkdtempSync(path.join(dir,'uuuclass-handoff-'));const config=buildHandoffConfig({attemptDir:attempt,attemptId:'fixture',installerPath:artifact,installDir:install,expectedVersion:'0.2.0',appExe:app,userDataDir:data,parentPid:2147483000,extraArgs:[],logFile:path.join(data,'logs','update-install.log')});
  fs.writeFileSync(path.join(attempt,'config.json'),JSON.stringify(config));fs.writeFileSync(path.join(attempt,'handoff.ps1'),HANDOFF_SCRIPT);fs.writeFileSync(config.goFile,'go');
  const run=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(attempt,'handoff.ps1'),'-ConfigPath',path.join(attempt,'config.json')],{encoding:'utf8',windowsHide:true,timeout:60000});
  assert.ifError(run.error);
  assert.equal(run.status,0,run.stdout+run.stderr);assert.equal(fs.readFileSync(path.join(runtime,'sdk','operator-only.dll'),'utf8'),'operator');assert.equal(fs.readFileSync(path.join(runtime,'generic.txt'),'utf8'),'new');assert.equal(fs.readFileSync(path.join(data,'saved-work.html'),'utf8'),'KEEP');assert.equal(fs.existsSync(path.join(runtime,'obsolete.txt')),false);assert.equal(fs.existsSync(artifact),false);assert.equal(fs.existsSync(attempt),false);assert.ok(fs.existsSync(config.logFile));
});
