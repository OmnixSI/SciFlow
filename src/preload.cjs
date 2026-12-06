const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sciflow', {
  action: (action, form) => ipcRenderer.invoke('sciflow:action', action, form),
  subscribe: listener => ipcRenderer.on('sciflow:state', (_event, state) => listener(state)),
});
