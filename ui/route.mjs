import { stages, providerNames } from '../src/flow.mjs';
import { expertRoles } from '../src/expert-roles.mjs';
import { glyph } from './glyphs.mjs';

const phase = ['search','flask','plot','pen','review','box'];
const tasks = {
  topic:['问题与范围','原文筛选','近邻与反证'],
  method:['方法卡','冻结方案','数据与单位'],
  figure:['选列与量纲','作图与复算','敏感性检查'],
  writing:['论断与原句','图表职责','稿件版本'],
  review:['独立核对','导师意见','修订与复核'],
  archive:['Word 审阅','投稿与返修','研究包核验'],
};
const criteria = {
  topic:'能否说清与最近工作的差异，指出原句和反例？',
  method:'基线、单位、误差和可推翻条件能否复现？',
  figure:'图中读数是否对应正确的 CSV 行和数据版本？',
  writing:'每句主张是否有依据，图表是否完成各自的论证？',
  review:'关键反例是否处理，意见能否对应到具体修改？',
  archive:'审阅稿、数据和代码能否从清单按版本复算？',
};
const statuses={planned:'待核对',running:'运行中',queued:'排队中',done:'已返回',ready:'待授权',failed:'待重试',interrupted:'中断',partial:'部分返回'};
const reasons={
  topic:'先核对与最近工作的差异，再设计能推翻假设的最小实验。',
  method:'以冻结的对照和误差上限确定分析列和图表。',
  figure:'以可复算读数限定稿件中的适用条件，标明图表的论证职责。',
  writing:'对照原始数据和段落引用，独立检查最有争议的主张。',
  review:'先审阅 Word 和返修台账，再核验归档清单。',
  archive:'核对清单和复算入口，为后续复现实验保留输入版本。',
};

export function route(ctx) {
  const {root,modal,ui,escape:e,button,small,row,note,tag,card,field,formDialog,readDialog,drawerFrame,read,save,show,
    navigate,stageOf,output,accepted,time}=ctx;
  const current=()=>stageOf(ui.routeNode)||stages.find(s=>!ctx.p.selected[s.id])||stages.at(-1);
  const rowFor=stage=>(ctx.p.discussions??[]).findLast(d=>d.stage===stage);
  function contentStatus(stage) {
    const p=ctx.p;
    const metric=n=>n?n+' 项':'待准备';
    const reports={
      topic:[p.question?'已有问题':'待讨论',metric(p.evidence.length),metric(p.investigations?.length)],
      method:[metric(p.methods.length),p.protocol?'已冻结':'待冻结',metric(p.datasets.length)],
      figure:[p.plot?'已选列':'待选择',p.selected.figure?'已出图':'待运行',accepted('figure')?.body.figure?.comparison?'已计算':'按需检验'],
      writing:[metric(ctx.data.research.links.length),metric(p.exhibits?.length),p.draft?p.draft.stale?'待复核':'已有稿件':'待写作'],
      review:[p.selected.review?'已有回执':'待核对',metric(p.comments.length),p.comments.filter(x=>x.closedAt).length+' / '+p.comments.length+' 条关闭'],
      archive:[p.draft?'可查稿件':'待写作',p.submission.status,p.selected.archive?'可核验':'待准备'],
    };
    return reports[stage];
  }
  function page() {
    const stage=current(), p=ctx.p, a=accepted(stage.id), d=rowFor(stage.id);
    const active=ui.drawer?.type==='node'?ui.drawer.id:stage.id;
    const next=ctx.data.research.next;
    const head='<div class="surface-head">'+row(glyph('route')+'<b>项目路线</b><span>/</span>'+e(p.name))+
      row('<span data-action-slot="route"></span>'+small('交接历史','navigate','overview','clock')+small('研究状态','labState','','file'))+'</div>';
    const lanes=stages.map((s,i)=>{
      const checked=p.handoffs?.find(h=>h.artifactId===p.selected[s.id]);
      const status=checked?'已复核':p.selected[s.id]?'已采用':ctx.data.job?.stage===s.id?'运行中':ctx.data.waits[s.id]?'待准备':'可执行';
      return '<button type="button" class="route-box lane'+(s.id===active?' active':'')+'" data-do="labNode" data-id="'+s.id+'">'+
        '<small>0'+(i+1)+'　'+s.code.split(' · ')[0]+'</small>'+glyph(phase[i],19)+'<b>'+s.title+'</b>'+
        '<span class="lane-state'+(p.selected[s.id]?' lane-done':'')+'">'+status+'</span></button>';
    }).join('');
    const node=(label,detail,icon,op,id,file='',state='')=>
      '<button type="button" class="route-box" data-do="'+op+'" data-id="'+e(id)+'" data-file="'+e(file)+'" data-state="'+e(state)+'">'+
      glyph(icon,18)+'<b>'+e(label)+'</b><small>'+e(detail)+'</small></button>';
    const branches=d ? d.branches.map(b=>({label:b.name,detail:statuses[b.status]+(b.attempts.length?' · '+b.attempts.length+' 次':''),
      state:b.status,icon:expertRoles[b.role].icon,id:b.id})) :
      tasks[stage.id].map((label,i)=>({label,detail:contentStatus(stage.id)[i],icon:['file','review','plot'][i],id:stage.id+'-'+i}));
    const question=d?.question || p.question || p.scope || p.name;
    const waiting=ctx.data.waits[stage.id];
    const nextAction=a?stages[stages.indexOf(stage)+1]?.id||stage.id:stage.id;
    return head+'<div class="research-pad route-page"><div class="study-heading"><div><div class="mini-title">'+glyph('branch')+
      '研究路线 · '+Object.keys(p.selected).length+' / 6 阶段</div><h1>'+e(p.question||p.name)+'</h1>'+
      note((p.contributions[0]?'最近决定 · '+p.contributions[0].text:'下一步 · '+next.text).slice(0,175))+
      '</div>'+button('下一步','navigate','primary',next.view)+'</div>'+
      '<div class="lane-wrap"><div class="lane-grid">'+lanes+'</div></div>'+
      card(d?'专家讨论':'本阶段任务','<div class="route-question">'+e(question)+'</div>'+
        '<div class="branch-map"><div class="route-anchor">'+
          node(d?'提出问题':'上游输入',d?d.references.length+' 项授权材料':a?a.inputs.length+' 项交接':'检查前置条件','chat','labNode',stage.id)+
        '</div><div class="route-forks">'+branches.map(b=>'<div class="branch-wire" data-key="'+e(b.id)+'" data-state="'+e(b.state)+'">'+
          node(b.label,b.detail,b.icon,d?'labDiscussion':'labNode',d?.id||stage.id,d?b.id:'',b.state)+'</div>').join('')+
        '</div><div class="route-anchor">'+node(d?'研究者决定':'阶段交接',
          d?d.decision?'已记录':'待确认':a?'已采用':'待接收','mark',d&&!d.decision&&d.receiptId?'labDecide':'labNode',
          d&&!d.decision&&d.receiptId?d.id:stage.id)+'</div></div>'+
        '<div class="route-note">'+glyph('link',17)+note(d?'聚焦分支查看来往记录，Esc 解除高亮。':waiting||criteria[stage.id])+'</div>',
        row(small('派给专家','labStagePlan',stage.id,'branch')+tag(d?statuses[d.status]:a?'已有交接':'待核对')),'branch-card')+
      '<div class="next-strip">'+glyph('bulb',20)+'<div><b>'+e(stage.title)+' · 后续建议</b>'+note(a?reasons[stage.id]:waiting||criteria[stage.id])+
      '</div>'+button('进入'+stageOf(nextAction).short,'navigate','secondary',nextAction)+'</div></div>';
  }
  function node() {
    const {id,artifactId}=ui.drawer;
    const s=stageOf(id),a=artifactId?output(artifactId):accepted(id);
    const skill=ctx.data.skills.find(x=>x.stage===id&&x.active);
    const p=ctx.p,wait=ctx.data.waits[id];
    const h=p.handoffs?.findLast(x=>x.artifactId===a?.id);
    const session=a && p.sessions.find(x=>x.id===a.sessionId);
    const message=session?.messages.find(x=>x.artifactId===a.id);
    const content=(n,title,body)=>'<article class="rail-card"><small>0'+n+'　'+title+'</small>'+body+'</article>';
    return drawerFrame('route','节点详情','',
      note('0'+(stages.indexOf(s)+1)+'　/　'+s.title)+
      content(1,'负责人 · '+e(p.actor),'<h3>'+s.title+'</h3>'+row(tag(a?p.selected[id]===a.id?'当前采用':'历史版本':wait?'待准备':'可执行'))+
        note(s.text))+
      content(2,'关联产物',a?'<h3>'+e(a.body.title)+'</h3>'+note(a.body.summary.slice(0,300))+
        '<details><summary>SHA-256　<code>'+e(a.checksum.slice(0,12))+'…</code></summary><code>'+e(a.checksum)+'</code></details>'+row(small('查看产物','labViewProduct',a.id,'folder')+
          a.inputs.map(x=>small('上游 · '+stageOf(x.stage).short,'labOrigin',x.id,'link')).join('')):note(wait||'等待生成成果。'))+
      content(3,'任务与工具',note(message?.request||s.text)+
        (a?tag(providerNames[a.provider]||a.provider):'')+
        (skill?row(small('查看 '+skill.name,'skillSource',skill.id,'file')):'')+
        (a?.module?.revision?note('执行版本 · '+a.module.revision.slice(0,12)):'')+
        note('可用本人操作替代模型。阶段工具仅在任务执行时读取对应材料。'))+
      content(4,'验收与放行',note(criteria[id])+(h?'<blockquote>'+e(h.reason)+'</blockquote>'+note(h.actor+' · '+time(h.at)+' · '+h.checks.join('、')):'')+
        (p.selected[id]&&a?.id===p.selected[id]?button('本人复核','labHandoff','primary',id):
          note(wait||'需先接受当前产物。'))),
      button('阶段工具','navigate','ghost',id)+button('安排讨论','labStagePlan','secondary',id));
  }
  function attach() {
    const map=root.querySelector('.branch-map');
    if(!map||map.dataset.bound) return;
    map.dataset.bound='1';
    const wires=Array.from(map.querySelectorAll('.branch-wire'));
    function focus(element) {
      map.classList.toggle('is-tracing',!!element);
      for(const w of wires) w.classList.toggle('trace',w===element);
    }
    if (!wires.some(w=>w.dataset.key===ui.routeLock)) delete ui.routeLock;
    for(const wire of wires) {
      const clear=()=>{if (!ui.routeLock) focus(null);};
      const trace=()=>{if(!ui.routeLock)focus(wire);};
      wire.addEventListener('mouseenter',trace);
      wire.addEventListener('focusin',trace);
      wire.addEventListener('mouseleave',clear);
      wire.addEventListener('focusout',clear);
      wire.onclick=()=>{ui.routeLock=wire.dataset.key;focus(wire);};
      if(ui.routeLock===wire.dataset.key) focus(wire);
    }
  }
  document.addEventListener('keydown',event=>{
    if (!modal.open && event.key==='Escape' && ui.routeLock) {
      delete ui.routeLock;
      root.querySelector('.branch-map')?.classList.remove('is-tracing');
      root.querySelector('.branch-wire.trace')?.classList.remove('trace');
    }
  });
  const actions={
    labNode:id=>{ui.routeNode=id;ui.routeLock=null;show('node',{id});},
    labStagePlan:id=>ctx.experts.plan({stage:id}),
    labHandoff:id=>{
      const a=accepted(id);
      return formDialog('复核交接与来源',row(tag(stageOf(id).title)+tag(a.id))+
        note(a.body.summary)+note(criteria[id])+field('reason','本人核过的材料、取舍与放行依据','',{required:true,area:true}),
        async f=>{
          const entry=await save('verify',{id:a.id,stage:id,...f});
          ctx.success('复核记录已保存 · '+entry.checks.length+' 项检查通过。');
        },{submit:'校验并签收'});
    },
    labViewProduct:id=>{ui.fileId=id;ui.fileFrom=1;ui.fileQuery='';ui.fileGroup='all';navigate('library');},
    labState:async()=>readDialog('研究状态 · STATE.md','<pre>'+e(await read('state'))+'</pre>',true),
  };
  return {page,node,attach,actions};
}
