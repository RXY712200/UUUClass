// Executes the ACTUAL staged main/preload with an explicit Electron API fixture.
// No Electron GUI/native runtime or media SDK is impersonated as verified.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events'),Module=require('node:module');
const application=process.argv[2],role=process.argv[3],data=process.argv[4];process.chdir(application);
process.argv=[process.execPath,path.join(application,'main.cjs'),...((process.env.UUUCLASS_STAGE_TRANSPORT==='1')?[]:['--no-transport']),...(role==='student'?['--role=student']:[])];
const handlers=new Map(),listeners=new Map(),windows=[],intervals=[],preloads=[];
let activeWindow,dialogMode='cancel',prevented=false;
const app=new EventEmitter();Object.assign(app,{requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),getPath:()=>data,getVersion:()=> '0.1.0',quit:()=>{}});
class Window extends EventEmitter{
 constructor(){super();windows.push(this);this.webContents=new EventEmitter();Object.assign(this.webContents,{id:windows.length,mainFrame:{},send:()=>{},setWindowOpenHandler:()=>{}});}
 static getAllWindows(){return windows;}static fromWebContents(w){return windows.find(x=>x.webContents===w);}
 setMenu(){}setFullScreen(v){this.fullscreen=v;}setAlwaysOnTop(v){this.top=v;}isDestroyed(){return false;}
 loadFile(file){assert.ok(fs.existsSync(file));const html=fs.readFileSync(file,'utf8');for(const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)){const code=fs.readFileSync(m[1],'utf8');new vm.Script(code,{filename:m[1]});}}
 loadURL(){}close(){this.closed=true;}
}
const ipcMain={handle:(channel,fn)=>{assert.ok(!handlers.has(channel),'duplicate handler '+channel);handlers.set(channel,fn);},on:(channel,fn)=>listeners.set(channel,fn)};
const electron={app,BrowserWindow:Window,ipcMain,Menu:{buildFromTemplate:items=>items,setApplicationMenu:()=>{}},powerMonitor:{getSystemIdleTime:()=>0},shell:{openPath:async()=>{}},nativeImage:{},session:{fromPartition:()=>({webRequest:{onBeforeRequest:()=>{}}})},dialog:{showSaveDialog:async()=>({canceled:true}),showOpenDialog:async()=>({canceled:true,filePaths:[]}),showMessageBox:async()=>dialogMode==='pending'?new Promise(()=>{}):{response:2}},contextBridge:{exposeInMainWorld:(name,api)=>preloads.push(api)}};
electron.ipcRenderer={invoke:async(channel,...args)=>handlers.get(channel)({sender:activeWindow.webContents,senderFrame:activeWindow.webContents.mainFrame},...args),on:()=>{},send:(channel,...args)=>listeners.get(channel)?.({sender:activeWindow.webContents,senderFrame:activeWindow.webContents.mainFrame},...args)};
const load=Module._load;Module._load=function(name,...args){return name==='electron'?electron:load.call(this,name,...args);};
global.setInterval=(callback,ms)=>{intervals.push({callback,ms});return {unref(){}};};global.clearInterval=()=>{};
require(path.join(application,'main.cjs'));
(async()=>{
 const end=Date.now()+5000;while(!windows.length&&Date.now()<end)await new Promise(r=>setTimeout(r,10));assert.ok(windows.length,'staged main reached role window');
 require(path.join(application,'preload.cjs'));const api=preloads[0];activeWindow=windows[0];
 for(const channel of ['command','app-version','local-open','local-save','local-save-as','local-discard','retrieve-material','apply-window-policy','media-control'])assert.ok(handlers.has(channel),channel);
 if(role==='teacher')for(const channel of ['server-profiles-status','server-profiles-save','server-profiles-select','server-profiles-delete','server-profiles-check','server-profiles-export','server-profiles-import'])assert.ok(handlers.has(channel),channel);
 for(const key of ['media','appVersion','openLocalSource','saveLocalSource','readLocalImage','retrieveMaterial','applyWindowPolicy','serverProfilesStatus','saveServerProfile','selectServerProfile','deleteServerProfile','checkServerProfile','exportServerProfiles','importServerProfiles'])assert.equal(typeof api[key],'function',key);
 assert.equal(await api.appVersion(),'0.1.0');assert.equal(typeof globalThis.__uuuclassCanUpdate,'function');assert.equal(typeof globalThis.__uuuclassReserveUpdate,'function');const profileStatus=(role==='teacher')?await api.serverProfilesStatus():{selectedId:'',readiness:{ready:false}};
 if(role==='teacher'){
   const teacher=activeWindow;const created=await api.act('create',{title:'D1 staged closure'});assert.equal(created.classes.at(-1).teacherVersion,'0.1.0');
   assert.equal((await api.media('state')).state,'stopped');await assert.rejects(api.media('start',{sourceToken:'missing'}),/not provisioned/);
   await api.student();activeWindow=windows[1];assert.ok(activeWindow);
   const joined=await api.act('join',{id:'001',name:'Synthetic',token:'synthetic-token'});assert.ok(joined.identity);
   const saved=await api.saveLocalSource({filePath:path.join(data,'local-work.html'),html:'<!doctype html><h1>Local</h1>',cssMode:'external',cssFilename:'lesson.css',css:'h1{color:red}'});
   assert.match(fs.readFileSync(saved.path,'utf8'),/Local/);assert.equal(fs.readFileSync(saved.cssPath,'utf8'),'h1{color:red}');
   await assert.rejects(api.media('start',{sourceToken:'x'}),/Teacher/);
   await api.applyWindowPolicy({active:true,onTop:true});assert.equal(activeWindow.fullscreen,true);
   await api.applyWindowPolicy({active:false,onTop:false});assert.equal(activeWindow.fullscreen,false);
   activeWindow=teacher;await assert.rejects(api.saveLocalSource({filePath:path.join(data,'wrong.html')}),/Student/);
   for(const item of intervals)item.callback();
   const close=teacher.listeners('close')[0];await close({preventDefault(){prevented=true;}});assert.ok(prevented);assert.ok(!teacher.closed,'cancelled statistics close keeps class/window');
   const live=await api.act('state');assert.ok(!live.classes.at(-1).ended);
   dialogMode='pending';const stop=await Promise.race([api.act('end'),new Promise((_,reject)=>setTimeout(()=>reject(Error('End blocked by statistics dialog')),1000))]);assert.ok(stop.classes.at(-1).ended);
 }else{
   assert.equal((await api.media('state')).mode,'no-room');await assert.rejects(api.media('start',{}),/Teacher/);
   assert.equal(await api.readLocalImage(),null);
 }
 console.log(JSON.stringify({ok:true,role,actualStagedMain:true,updateHooks:true,profileSelectedId:profileStatus.selectedId,profileReady:profileStatus.readiness.ready,actualPreload:true,dynamicImportClosure:true,electronAPI:'fixture-not-GUI',handlers:[...handlers.keys()],rendererScriptsParsed:true,intervals:intervals.length}));process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
