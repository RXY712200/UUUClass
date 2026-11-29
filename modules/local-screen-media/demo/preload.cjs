const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('mediaDemo',{
  state:()=>ipcRenderer.invoke('uuu-b-media-v1','state'),
  sources:()=>ipcRenderer.invoke('uuu-b-media-v1','sources'),
  start:sourceToken=>ipcRenderer.invoke('uuu-b-media-v1','start',{sourceToken}),
  stop:()=>ipcRenderer.invoke('uuu-b-media-v1','stop'),
  onState:callback=>ipcRenderer.on('uuu-b-media-state',(_event,state)=>callback(state)),
});
