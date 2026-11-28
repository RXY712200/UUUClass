const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('classroom',{act:(op,a)=>ipcRenderer.invoke('command',op,a),student:()=>ipcRenderer.invoke('student')});
