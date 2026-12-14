import { tickIsland } from './island-widget.mjs';
import { resetAppearance } from './appearance.mjs';
import { resolveAppearance } from '../src/appearance.mjs';

export function workspaceShell(ctx) {
  const { ui, root, modal, render, navigate, call, feedback } = ctx;
  ui.folded = localStorage.getItem('sf.fold') === 'true' ||
    (localStorage.getItem('sf.fold') === null && innerWidth < 970);
  matchMedia('(max-width:969px)').addEventListener('change',event=>{
    if (localStorage.getItem('sf.fold')===null) { ui.folded=event.matches; if (ctx.data) render(); }
  });
  ui.islandOpen = false;
  const fail = error=>feedback({type:'error',text:error.message});
  const select = op=>root.querySelector('[data-island="'+op+'"]');
  const island = (op,value)=>call('island',{op,value}).catch(fail);
  let dragged=false;
  function expand(value) {
    ui.islandOpen=value;
    render();
    select('expand')?.focus({preventScroll:true});
  }
  function dismiss() {
    if (ui.islandOpen) {
      expand(false);
      return true;
    }
    if (ui.drawer) {
      ui.drawer=null;
      render();
      root.querySelector('[data-do=labDrawer]')?.focus({preventScroll:true});
      return true;
    }
    return false;
  }
  document.addEventListener('keydown', event=>{
    if (modal.open) return;
    if (event.key==='Escape' && !event.defaultPrevented && dismiss()) event.preventDefault();
    if ((event.ctrlKey||event.metaKey) && event.shiftKey && event.code==='KeyI') {
      event.preventDefault();
      island(ctx.data.island.detached?'attach':'detach');
    }
  });
  root.addEventListener('pointerdown',event=>{
    const head = event.target.closest('.title-island');
    if (!head) {
      if (ui.islandOpen) {
        ui.islandOpen=false;
        // Collapse just this popover. Replacing the page here would swallow the next click.
        select('expand')?.setAttribute('aria-expanded','false');
        root.querySelector('.island-shell')?.classList.remove('is-expanded');
        root.querySelector('.island-details')?.remove();
      }
      return;
    }
    if (event.button || !event.target.closest('.island-main')) return;
    dragged=false;
    const {clientX:x,clientY:y,pointerId}=event;
    const button=event.target.closest('button');
    button.setPointerCapture(pointerId);
    function move(e) {
      if (e.pointerId!==pointerId) return;
      const dx=e.clientX-x, dy=e.clientY-y;
      if (Math.hypot(dx,dy)>9) dragged=true;
      if (dragged) {
        head.classList.add('drag-out');
        head.style.translate=dx+'px '+dy+'px';
      }
    }
    function end(e) {
      if (e.pointerId!==pointerId) return;
      head.style.translate='';
      head.classList.remove('drag-out');
      button.removeEventListener('pointermove',move);
      button.removeEventListener('pointerup',end);
      button.removeEventListener('pointercancel',end);
      if (dragged && e.type==='pointerup' && Math.hypot(e.clientX-x,e.clientY-y)>56) {
        ui.islandOpen=false;
        island('detach',true);
      }
    }
    button.addEventListener('pointermove',move);
    button.addEventListener('pointerup',end);
    button.addEventListener('pointercancel',end);
  });
  root.addEventListener('click',event=>{
    const b=event.target.closest('[data-island]');
    if (!b) return;
    const {island:op,value}=b.dataset;
    if (op==='expand') {
      if (!dragged || !event.detail) expand(!ui.islandOpen);
      dragged=false;
      return;
    }
    if (op!=='mode') ui.islandOpen=false;
    if (op==='route') return navigate('route');
    if (op==='new') return ctx.handle('new');
    if (op==='resume') return ctx.handle('labResume',value).catch(fail);
    island(op,value);
  });
  setInterval(()=>tickIsland(root),1000);
  function paintDisplay() {
    const {settings,island}=ctx.data;
    if (ui.view!=='settings'||ui.settingsTab!=='appearance') ui.displayDraft=null;
    const prefs=ui.displayDraft || settings.display;
    const ds=document.documentElement.dataset;
    ds.transparent=prefs.transparent?'on':'off';
    ds.material=prefs.transparent && island?.material && island.material!=='实色'?'on':'off';
    ds.motion=prefs.motion?'on':'off';
    ds.feedback=prefs.feedback||'system';
  }
  root.addEventListener('change',event=>{
    const key=event.target.dataset.display;
    if (!key) return;
    const value=event.target.type==='checkbox'?event.target.checked:key==='feedback'?event.target.value:Number(event.target.value);
    ui.displayDraft={...(ui.displayDraft || ctx.data.settings.display),[key]:value};
    paintDisplay();
  });
  return {
    paintDisplay,
    async handle(name) {
      if (name==='labFold') {
        if (ui.view==='manuscript') {ui.writerFolded=ui.writerFolded===false;return render();}
        ui.folded=!ui.folded;
        localStorage.setItem('sf.fold',String(ui.folded));
        return render();
      }
      if (name==='labScheme') {
        const a=ctx.data.settings.appearance;
        const scheme=resolveAppearance(a).scheme;
        localStorage.setItem('sf.theme.'+scheme,JSON.stringify(a));
        const opposite=scheme==='dark'?'light':'dark';
        const stored=JSON.parse(localStorage.getItem('sf.theme.'+opposite) || 'null');
        const next=stored || {mode:scheme==='dark'?'warm':'t3/vesper/dark',accent:null,texture:a.texture};
        await call('saveAppearance',next);
        resetAppearance(next);
        return render();
      }
      if (name==='labDrawer' || name==='labClips') {
        ui.drawer=ui.drawer && (name==='labDrawer'||ui.drawer.type==='clips')?null:{type:'clips'};
        render();
      }
    },
  };
}
