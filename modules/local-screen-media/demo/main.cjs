const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
let controller,quitting=false;
const roles=new Map();
app.whenReady().then(async()=>{
  const {LocalMediaController,installElectronAdapter}=await import('../src/electron-adapter.mjs');
  controller=new LocalMediaController({backend:process.env.UUUB_BACKEND});
  installElectronAdapter({ipcMain,controller,roleOf:sender=>roles.get(sender)});
  for(const role of ['teacher','student']){
    const w=new BrowserWindow({width:760,height:390,title:role==='teacher'?'UUU课堂 · 屏幕适配演示（教师）':'UUU课堂 · 屏幕适配演示（学生）',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
    const sender=w.webContents;roles.set(sender,role);w.setMenu(null);
    w.webContents.on('will-navigate',e=>e.preventDefault());w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    await w.loadFile(path.join(__dirname,'index.html'),{query:{role}});
    w.on('closed',()=>{roles.delete(sender);if(role==='teacher')void controller.stop().catch(()=>{});});
  }
  controller.on('state',state=>{for(const sender of roles.keys())if(!sender.isDestroyed())sender.send('uuu-b-media-state',state);});
}).catch(e=>{console.error(e.message);app.exit(1);});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',e=>{if(quitting)return;e.preventDefault();quitting=true;Promise.resolve(controller?.stop()).then(()=>app.exit(0),error=>{console.error(error.message);app.exit(1);});});
