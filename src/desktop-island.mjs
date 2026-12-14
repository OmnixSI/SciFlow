import { BrowserWindow, ipcMain, powerMonitor, screen } from 'electron';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { islandBounds, modes, progressSnapshot } from './progress.mjs';

const require = createRequire(import.meta.url);
const mac = process.platform === 'darwin';
const win11 = process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621;
const glassOS = mac && Number(os.release().split('.')[0]) >= 25;

export function applyMaterial(win, enabled, floating = false) {
  if (!enabled) return 'solid';
  try {
    if (glassOS) {
      try {
        let addon;
        try { addon = require('electron-liquid-glass').default; }
        catch {
          const { LiquidGlassNative } = require(path.join(process.resourcesPath,'liquid-glass.node'));
          addon = new LiquidGlassNative();
        }
        const glass = addon.addView(win.getNativeWindowHandle(),{cornerRadius:floating ? 26 : 14});
        if (glass >= 0) return 'glass';
      } catch { /* Use the supported vibrancy path on other macOS runtimes. */ }
    }
    if (mac) {
      win.setVibrancy(floating ? 'hud' : 'sidebar');
      return 'vibrancy';
    }
    if (win11) {
      const material = floating ? 'acrylic' : 'mica';
      win.setBackgroundMaterial(material);
      return material;
    }
  } catch { /* Solid controls remain readable without a system compositor. */ }
  return 'solid';
}

export const usesMaterial = () => mac || win11;
const midpoint = ({x,y,width}) => ({x:x + width/2,y:y+27});

export function createIsland({store,job,restore,cancel,refresh,icon,writing}) {
  let win, expanded=false, locked=false, material='solid', mode='tasks', moving=false, timer;
  let position=store.state.settings.islandPosition;
  function snapshot(mainMaterial) {
    const prefs = store.state.settings.display;
    const on=prefs?.transparent !== false;
    return progressSnapshot(store.active,job(),{ writing:writing?.summary(), detached:!!win, mode, material:on ? mainMaterial || material : 'solid',
      locked:locked || prefs?.private === true, motion:prefs?.motion });
  }
  function update() {
    if (win && !win.isDestroyed()) win.webContents.send('progress:snapshot', {...snapshot(),expanded});
  }
  function positionAt(point,align=true) {
    const area=screen.getDisplayNearestPoint({x:Math.round(point.x),y:Math.round(point.y)}).workArea;
    const bounds=islandBounds(area,point,expanded,align);
    if (win) {
      moving=true;
      win.setBounds(bounds);
      moving=false;
    }
    position=midpoint(bounds);
    return bounds;
  }
  function savePosition() {
    if (position) store.update(s=>{ s.settings.islandPosition=position; });
  }
  function moveEnd() {
    if (!win || win.isDestroyed() || moving) return;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if (!win || win.isDestroyed()) return;
      const next=midpoint(win.getBounds());
      if (next.x===position?.x && next.y===position?.y) return;
      positionAt(next);
      savePosition();
    },280);
  }
  function detach(drop) {
    const area = screen.getPrimaryDisplay().workArea;
    const fallback={x:area.x + area.width/2,y:area.y+40};
    const bounds=positionAt(drop ? screen.getCursorScreenPoint() :
      (Number.isFinite(position?.x) && Number.isFinite(position?.y) ? position : fallback));
    if (win) { win.showInactive(); return; }
    const current = new BrowserWindow({ ...bounds, title:'SciFlow · 进度', frame:false, transparent:true, show:false,
      alwaysOnTop:true, skipTaskbar:true, resizable:false, fullscreenable:false, minimizable:false, maximizable:false,
      hasShadow:false, icon, backgroundColor:'#00000000', roundedCorners:true, autoHideMenuBar:true,
      webPreferences:{ sandbox:true, contextIsolation:true, nodeIntegration:false,
        preload:fileURLToPath(new URL('./island-preload.cjs',import.meta.url)) } });
    win=current;
    current.setAlwaysOnTop(true,'floating');
    current.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true});
    current.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    current.webContents.on('will-navigate',event=>event.preventDefault());
    current.once('ready-to-show',()=>{
      if (win!==current || current.isDestroyed()) return;
      material=applyMaterial(current,store.state.settings.display?.transparent!==false,true);
      update();
      current.showInactive();
    });
    current.on('move',moveEnd);
    current.once('closed',()=>{
      if (win!==current) return;
      clearTimeout(timer);
      win=undefined;
      expanded=false;
      material='solid';
      refresh();
    });
    current.loadURL('sciflow://workspace/ui/island.html');
    savePosition();
  }
  function command(op,value) {
    switch (op) {
      case 'init': break;
      case 'expand':
        expanded=!expanded;
        if (win) positionAt(midpoint(win.getBounds()));
        update();
        break;
      case 'mode':
        if (modes.includes(value)) mode=value;
        refresh();
        break;
      case 'attach': win?.close(); break;
      case 'focus': restore(); break;
      case 'writing.focus': case 'writing.pause': case 'writing.resume':
        if (!snapshot().hidden) writing?.islandAction(op);
        break;
      case 'stop': if (job() && !snapshot().hidden) cancel(); break;
      default: throw new Error('进度岛不支持该操作。');
    }
    return {...snapshot(),expanded};
  }
  ipcMain.handle('progress:command',(event,op,value)=>{
    if (!win || win.isDestroyed() || event.sender!==win.webContents || event.senderFrame!==event.sender.mainFrame) return;
    return command(op,value);
  });
  powerMonitor.on('lock-screen',()=>{ locked=true; refresh(); });
  powerMonitor.on('unlock-screen',()=>{ locked=false; refresh(); });
  const reflow=()=>{ if (win && !win.isDestroyed()) positionAt(midpoint(win.getBounds())); };
  screen.on('display-removed',reflow);
  screen.on('display-metrics-changed',reflow);
  return { snapshot, update, close:()=>win?.close(), command(op,value) {
    if (op === 'detach') { detach(value===true); refresh(); return; }
    return command(op,value);
  } };
}
