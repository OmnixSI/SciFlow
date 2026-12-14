const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Also provide page zoom on platforms with no native View menu. Expose no
// webFrame methods to the renderer and leave OS/IME shortcuts alone.
const zoomSteps=[0.75,0.9,1,1.1,1.25,1.5,1.75,2];
window.addEventListener('keydown',event=>{
  if (!event.isTrusted || event.isComposing || event.altKey ||
      !(process.platform==='darwin'?event.metaKey:event.ctrlKey)) return;
  const {key}=event;
  if (!['=','+','-','0'].includes(key)) return;
  event.preventDefault();
  const current=webFrame.getZoomFactor();
  const increase=key==='=' || key==='+';
  const next=increase ? zoomSteps.find(n=>n>current+.01) : zoomSteps.findLast(n=>n<current-.01);
  webFrame.setZoomFactor(key==='0'?1:next??(increase?2:.75));
},true);

contextBridge.exposeInMainWorld('sciflow', {
  action: (action, form) => ipcRenderer.invoke('sciflow:action', action, form),
  writing: form => ipcRenderer.invoke('sciflow:action','writing',form),
  onWriting: listener => {
    const receive = (_event, value) => listener(value);
    ipcRenderer.on('writing:event', receive);
    return () => ipcRenderer.removeListener('writing:event', receive);
  },
  flushWriting: form => ipcRenderer.sendSync('writing:flush',form),
  subscribe: listener => ipcRenderer.on('sciflow:state', (_event, state) => listener(state)),
});
