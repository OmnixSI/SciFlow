import { glyph } from './glyphs.mjs';
import { learning } from './learning.mjs';
import { reference } from './reference.mjs';
import { route } from './route.mjs';
import { library } from './library.mjs';
import { innovation } from './innovation.mjs';
import { experts } from './experts.mjs';
import { highlights } from './highlights.mjs';

export function workbench(ctx) {
  const { ui, modal, root, escape:e, tag, button, call, navigate, render, feedback } = ctx;
  const small = (title,op,id='',icon='',active=false,file='') =>
    '<button type="button" class="sf-tool'+(active?' active':'')+'" data-do="'+op+'" data-id="'+e(id)+'" data-file="'+
      e(file)+'" title="'+e(title)+'">'+(icon?glyph(icon,16):'')+'<span>'+e(title)+'</span></button>';
  const row = html=>'<div class="row wrap lab-row">'+html+'</div>';
  const note = text=>'<p class="detail">'+e(text)+'</p>';
  const drawerFrame=(icon,title,count,body,controls='') =>
    '<header class="drawer-head">'+glyph(icon,20)+'<h2>'+e(title)+'</h2>'+(count!==''?tag(count):'')+
    '<button type="button" data-do="labDrawer" class="sf-tool" aria-label="收起详情" title="收起详情">'+glyph('close')+'</button></header>'+
    '<div class="drawer-body">'+body+'</div>'+(controls?'<div class="drawer-actions">'+controls+'</div>':'');
  async function invoke(action,op,params={}) {
    const projectId=ctx.p?.id;
    const result=await call(action,{...params,projectId,op});
    if (ctx.p?.id!==projectId) throw new Error('项目已切换，请在原项目中继续。');
    return result;
  }
  Object.assign(ctx,{ small,row,note,drawerFrame,read:(op,f)=>invoke('researchRead',op,f),save:(op,f)=>invoke('research',op,f),
    show(type,props={}) { ui.drawer={type,...props};render(); },
    error:error=>feedback({type:'error',text:error.message}),
    success:text=>feedback({type:'success',text}),
    selectStage:()=>ui.view==='conversation'?ui.chatStage:ctx.stageOf(ui.view)?.id || 'topic',
  });
  const clips=ctx.clips=highlights(ctx);
  const expert=ctx.experts=experts(ctx);
  const ideas=ctx.innovation=innovation(ctx);
  const assets=ctx.assets=library(ctx);
  const roadmap=route(ctx);
  const sample=reference(ctx);
  const lessons=learning(ctx);
  const pages={reference:sample.page,learning:lessons.page,route:roadmap.page,innovation:ideas.page,library:assets.page};
  const drawers={clips:clips.list,experts:expert.panel,discussions:expert.history,search:ideas.searchPanel,criteria:ideas.criteria,file:assets.info,node:roadmap.node};
  const actions={ ...sample.actions,...clips.actions,...expert.actions,...ideas.actions,...assets.actions,...roadmap.actions,...lessons.actions };
  document.addEventListener('click',event=>{
    for(const details of root.querySelectorAll('details.sf-menu[open]')) {
      if (!details.querySelector('summary').contains(event.target)) details.open=false;
    }
  });
  document.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || modal.open) return;
    const menu=root.querySelector('details.sf-menu[open]');
    if (menu) { menu.open=false;menu.querySelector('summary').focus();event.preventDefault(); }
  },true);
  root.addEventListener('change',event=>{
    if (event.target.dataset.labChange==='fileQuery') assets.query(event.target.value);
    if (event.target.dataset.labChange==='study') ideas.select(event.target.value);
  });
  function attach() {
    if (!ctx.p) return;
    assets.attach();
    roadmap.attach();
    sample.attach();
  }
  function reset() {
    clips.reset();
    for (const key of ['drawer','study','clipsFilter','branchId','fileGroup','fileId','routeNode','fileQuery','refGroup','refFamily','routeLock','fileFrom']) delete ui[key];
  }
  return {
    reset, attach,connectPlot:assets.connectPlot,
    page:view=>pages[view]?.(),
    drawer:()=>drawers[ui.drawer?.type]?.() || '',
    stageTools:lessons.stageTools, passageButtons:clips.passageButtons,
    async handle(name,id,file) {
      if (!Object.hasOwn(actions,name)) throw new Error('无法执行此项研究操作。');
      try { return await actions[name](id,file); }
      catch(error) {
        if (!modal.open) throw error;
        const box=modal.querySelector('.dialog-content');
        let area=box.querySelector('.lab-error');
        if (!area) { area=document.createElement('p');area.className='lab-error';area.setAttribute('role','alert');box.prepend(area); }
        area.textContent=error.message;
        area.scrollIntoView({block:'nearest'});
      }
    },
  };
}
