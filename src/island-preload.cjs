const {contextBridge,ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('progress',{
  subscribe(fn) { ipcRenderer.on('progress:snapshot', (_event,state) => fn(state)); },
  action(op,value) { return ipcRenderer.invoke('progress:command',op,value); },
});
