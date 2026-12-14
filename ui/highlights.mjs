import { currentCards, currentDatasets } from '../src/revisions.mjs';
import { sectionNames } from '../src/flow.mjs';
import { glyph } from './glyphs.mjs';

const labels={idea:'想法',evidence:'文献证据',result:'复算结果',counter:'反证',decision:'决定',todo:'待办'};
const states={saved:'已保留',verified:'本人核过',adopted:'已采用',withdrawn:'已撤回',stale:'待复核'};
const icons={idea:'bulb',evidence:'book',result:'plot',counter:'review',decision:'check',todo:'clock'};

export function highlights(ctx) {
  const { ui, modal, escape:e, button, small, row, tag, none, note, read, save, render, field, formDialog, readDialog,
    feedback, drawerFrame, time } = ctx;
  const get = id=>ctx.p.clips.find(c=>c.id===id);
  const status = c=>ctx.data.research.clips[c.id];
  const optionsFor = kind=>Object.entries(labels).filter(([k])=>
    k==='result'?['row','point'].includes(kind):k==='evidence'?['evidence','original'].includes(kind):true);
  function list() {
    const filter=ui.clipsFilter || 'all';
    const terms=[['all','全部'],['result','数据'],['evidence','原文'],['counter','反证'],['stale','待核']];
    const clips=[...(ctx.p.clips??[])].reverse();
    const items=clips.filter(c=>filter==='all'||c.type===filter||status(c)===filter);
    return drawerFrame('mark','保留夹',clips.length,
      '<div class="pill-tabs">'+terms.map(([key,t])=>small(t,'labFilterClips',key,'',filter===key)).join('')+'</div>'+
      (items.length?items.map(c=>{
        const st=status(c);
        const links=ctx.data.research.links.filter(x=>x.clipId===c.id);
        return '<article class="rail-card" data-kind="'+c.type+'"><header>'+glyph(icons[c.type],16)+
          '<b>'+labels[c.type]+'</b>'+tag(states[st],st==='stale'?'amber':st==='adopted'?'green':'')+'</header>'+
          '<h3>'+e(c.title)+'</h3><p class="quote-wrap">'+e(c.quote)+'</p><small title="'+e(c.locator)+'">'+
          e(c.page?'第 '+c.page+' 页':c.locator)+'</small>'+(c.claim?'<p class="clip-claim">'+e(c.claim)+'</p>':'')+
          (links.length?note('已关联 '+links.length+' 处稿段'):'')+
          '<footer>'+small('回到原件','labJump',c.id,'link')+small('查看与采用','labClipDetails',c.id,'right')+'</footer></article>';
      }).join(''):none('还没有这类高亮','划选对话、原文或稿件中的一句话，也可以从图中点或 CSV 行开始。'))+
      note('高亮留在本机。采用和关联稿段都需要你确认。'));
  }
  const textBlock = (source,selected) => {
    const text=source.text;
    const matches=selected && source.version===selected.version && text.slice(selected.start,selected.end)===selected.quote;
    return '<pre tabindex="0" class="canonical-source" data-source="'+e(JSON.stringify(source.ref))+'" data-version="'+e(source.version)+'">'+
      (matches?e(text.slice(0,selected.start))+'<mark data-jump>'+e(selected.quote)+'</mark>'+e(text.slice(selected.end)):e(text))+'</pre>';
  };
  async function showSource(ref,selected,relocate=false) {
    const src=await read('source',{ref});
    const location=selected?.page?' · 第 '+selected.page+' 页':'';
    const heading=tag(src.title)+tag(src.locator+location);
    const more=src.datasetId ? small('查看相邻数据','labTable',src.datasetId,'table',false,ref.row) : '';
    const btn=relocate ? button('确认新位置','labConfirmRelink','primary',selected.id) :
      button('保留选区','labSaveSelection','primary')+button('发给专家','labSaveExpert','secondary');
    const pdf=selected?.pdf;
    readDialog(relocate?'重新定位高亮':'核对原始材料',row(heading+more)+
      (relocate?'<blockquote>'+e(selected.quote)+'</blockquote>'+note('确认后保留旧快照，重新核对和采用才能更新正文。'):'')+
      (src.nextId?note('此份材料已有新版本，仍可核对历史原件。'):'')+
      note(src.datasetId?'可保留整行，或划选指定读数。':'划选原句后保留。公式与代码可直接选择源文本。')+
      textBlock(src,selected)+row(btn+
        (!relocate && !src.nextId && !src.excluded && ctx.data.settings.writing.enabled && src.datasetId?
          small('核对结果句',ref.kind==='point'?'writePoint':'writeRow',ref.id,'pen',false,ref.row):'')+
        (selected&&!relocate?small('采用记录','labClipDetails',selected.id,'mark'):''))
      +note('SHA-256　'+(src.digest||src.version))+
      (pdf?note('PDF 坐标 · '+pdf.boxes.length+' 个文本块，起点 ('+pdf.boxes[0].x.toFixed(1)+', '+pdf.boxes[0].y.toFixed(1)+')'):'')
      ,true);
    if (relocate) modal.querySelector('.canonical-source').dataset.relink=selected.id;
    requestAnimationFrame(()=>modal.querySelector('[data-jump]')?.scrollIntoView({block:'center'}));
  }
  function choice(element) {
    if (!element) return;
    const ref=JSON.parse(element.dataset.source);
    const sel=window.getSelection();
    const selection=sel.rangeCount && sel.getRangeAt(0);
    const exact=!!element.dataset.version;
    if (!selection || sel.isCollapsed || !element.contains(selection.commonAncestorContainer)) {
      if (exact && element.textContent.length<=8000) return {ref,quote:element.textContent,start:0,version:element.dataset.version};
      return;
    }
    const quote=selection.toString();
    const range=document.createRange();
    range.selectNodeContents(element);
    range.setEnd(selection.startContainer,selection.startOffset);
    return {ref,quote,version:element.dataset.version,...(exact?{start:range.toString().length}:{})};
  }
  let savedSelection;
  function removePopup() {
    document.querySelector('.selection-tools')?.remove();
  }
  function popup() {
    removePopup();
    const selection=window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) return;
    const range=selection.getRangeAt(0);
    const node=range.commonAncestorContainer;
    const host=(node.nodeType===1?node:node.parentElement)?.closest('[data-source]');
    if (!host || host.dataset.relink) return;
    const picked=choice(host);
    if (!picked) return;
    savedSelection=picked;
    const rect=range.getBoundingClientRect();
    const tools=document.createElement('div');
    tools.className='selection-tools';
    tools.setAttribute('role','toolbar');
    tools.setAttribute('aria-label','划选操作');
    tools.innerHTML=small('保留','labKeep','save','mark')+small('追问','labKeep','ask','chat')+
      small('发给专家','labKeep','expert','branch')+small('挂到论断','labKeep','adopt','link');
    tools.onpointerdown=event=>event.preventDefault();
    (modal.open?modal:document.body).append(tools);
    const bounds=tools.getBoundingClientRect();
    const left=Math.min(innerWidth-bounds.width-10,Math.max(10,rect.x+rect.width/2-bounds.width/2));
    tools.style.left=left+'px';
    tools.style.top=(rect.top>bounds.height+16?rect.top-bounds.height-8:Math.min(innerHeight-bounds.height-4,rect.bottom+8))+'px';
  }
  document.addEventListener('pointerup',event=>{
    if (!event.target.closest('.selection-tools')) popup();
  });
  document.addEventListener('keyup',event=>{ if (event.shiftKey) popup(); });
  document.addEventListener('pointerdown',event=>{
    if (!event.target.closest('.selection-tools')) removePopup();
  });
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && document.querySelector('.selection-tools')) { event.preventDefault(); removePopup(); }
  },true);
  document.addEventListener('scroll',removePopup,true);
  modal.addEventListener('close',removePopup);

  async function keep(pick,after) {
    removePopup();
    if (!pick?.quote?.trim()) throw new Error('请先选择一段文字。');
    const {ref,quote}=pick;
    if (!pick.version) {
      const source=await read('source',{ref});
      const start=source.text.indexOf(quote);
      if (start<0 || source.text.indexOf(quote,start+1)>=0) return showSource(ref);
      Object.assign(pick,{start,version:source.version});
    }
    const choices=optionsFor(ref.kind);
    const type=['row','point'].includes(ref.kind)?'result':['original','evidence'].includes(ref.kind)?'evidence':'idea';
    const claim=after==='adopt';
    const target=after==='ask'||after==='expert';
    return formDialog('保留选中内容','<blockquote class="quote-wrap">'+e(quote)+'</blockquote>'+
      field('type','摘录用途',type,{choices})+field('note','私人批注（可选）','',{area:true,rows:2})+
      (claim?field('claim','关联的具体论断','',{required:true})+field('reason','采用依据与适用边界','',{area:true,required:true}):''),
    async form=>{
      const c=await save('clip',{...pick,...form});
      if (claim) await save('reviewClip',{id:c.id,status:'adopted',reason:form.reason,claim:form.claim});
      if (target) {
        ctx.experts.plan({clipIds:[c.id],roles:after==='ask'?['method']:[],question:after==='ask'?'下面这条摘录成立的条件是什么？':''});
        return false;
      }
      ui.drawer={type:'clips'};
      ui.clipsFilter='all';
      render();
      feedback({type:'success',text:claim?'已记录论断和采用理由。':'已保留，可以从保留夹回到原件。'});
    },{submit:target?'保留并选专家':claim?'保留并采用':'放入保留夹',text:'原句、位置和版本随摘录保留。私人批注不会随专家任务发出。'});
  }
  function detail(c) {
    const st=status(c);
    const links=ctx.data.research.links.filter(x=>x.clipId===c.id);
    const history=c.decisions.map(x=>'<article class="record"><b>'+states[x.status]+' · '+e(x.actor)+'</b> '+time(x.at)+
      '<p>'+e(x.reason)+'</p></article>').join('');
    readDialog('高亮详情',row(tag(labels[c.type])+tag(states[st])+tag(c.actor)+tag(time(c.at)))+
      '<h3>'+e(c.title)+'</h3>'+note(c.locator)+'<blockquote class="quote-wrap">'+e(c.quote)+'</blockquote>'+
      (c.note?note('私有批注 · '+c.note):'')+(c.claim?'<p><b>关联论断</b>　'+e(c.claim)+'</p>':'')+
      row(button('回到原件','labJump','primary',c.id)+
        (st==='stale'?button('重新定位','labRelink','secondary',c.id):
          (st==='saved'?button('本人核过','labVerifyClip','ghost',c.id):'')+
          button('采用到论断','labAdoptClip','secondary',c.id)+
          (st!=='withdrawn' && ctx.data.settings.writing.enabled && ['row','point','original','evidence'].includes(c.ref.kind)?
            button('用于写作','writeClip','secondary',c.id):'')+
          (st==='adopted'&&ctx.p.draft?button('关联稿段','labLink','secondary',c.id):'')+
          (st!=='withdrawn'?button('发给专家','labSendClip','ghost',c.id):''))+
        (st!=='withdrawn'?button('撤回','labWithdraw','text',c.id):''))+
      links.map(x=>'<div class="soft">'+e(sectionNames[x.section])+'　'+e(x.quote)+small('解除关联','labUnlink',x.id)+'</div>').join('')+
      history+(c.history.length?'<details><summary>旧版定位 · '+c.history.length+'</summary>'+
        c.history.map((h,i)=>'<blockquote>'+e(h.quote)+'</blockquote>'+small('打开旧版','labOld',c.id,'link',false,i)).join('')+'</details>':'')+
      note('版本　'+c.version),true);
  }
  async function review(id,st) {
    const c=get(id);
    const impact=await read('impact',{id});
    const all='关联 '+impact.links.length+' 处稿段、'+impact.discussions.length+' 次专家讨论。';
    const list=impact.links.map(x=>'<blockquote>'+e(sectionNames[x.section])+'　'+e(x.quote)+'</blockquote>').join('');
    formDialog(st==='withdrawn'?'撤回前核对影响范围':'确认摘录用途',note(all)+list+
      (st==='adopted'?field('claim','关联论断或研究决定',c.claim,{required:true,area:true,rows:2}):'')+
      field('reason','本人取舍的依据与适用边界','',{area:true,required:true}),
      form=>save('reviewClip',{...form,id,status:st,impact:impact.checksum}),{submit:st==='withdrawn'?'确认撤回':'确认并记录'});
  }
  function link(c,section) {
    const d=ctx.p.draft;
    if (!d) throw new Error('先生成或保存稿件。');
    const part=d.sections.find(x=>x.key===section) || d.sections.find(x=>x.text);
    const choices=d.sections.map(x=>[x.key,sectionNames[x.key]]);
    const form=formDialog('为句子关联依据',note(c.title)+'<blockquote>'+e(c.quote)+'</blockquote>'+
      field('section','章节',part.key,{choices})+note('在下方选择支撑的原句。可为同一句关联多条依据。')+
      '<textarea class="passage-selection" rows="9" readonly aria-label="选取对应原句">'+e(part.text)+'</textarea>',
      f=>{
        const box=form.querySelector('textarea');
        return save('linkPassage',{clipId:c.id,draftId:d.id,section:f.section,start:box.selectionStart,
          quote:box.value.slice(box.selectionStart,box.selectionEnd)});
      },{wide:true,submit:'与选中句关联'});
    form.elements.section.onchange=()=>{ form.querySelector('textarea').value=d.sections.find(x=>x.key===form.elements.section.value).text; };
  }
  function relink(c) {
    let id=c.datasetId||c.ref.id;
    const revisions=ctx.p.revisions || [];
    for (let i=0;i<revisions.length;i++) id=revisions.find(x=>x.previous===id)?.next || id;
    if (c.datasetId) return formDialog('原始数据重定位',field('row','新版中的数据行号（不含表头）',c.ref.row,{required:true,type:'number'}),
      async form=>{await showSource({kind:'row',id,row:Number(form.row)},c,true);return false;},{submit:'打开核对'});
    return showSource({...c.ref,id},c,true);
  }
  function passageButtons(section) {
    const links=ctx.data.research.links.filter(l=>l.section===section);
    const choices=(ctx.p.clips??[]).filter(c=>status(c)==='adopted');
    return '<div class="citation-picks">'+links.map(l=>'<div class="statement-link"><span>'+e(l.quote)+'</span>'+
      small(l.state==='current'?'核对原件':'依据待核','labJump',l.clipId,'link')+small('修改关联','labClipDetails',l.clipId,'mark')+'</div>').join('')+
      (choices.length?small('关联已采用的摘录','labSelectLink',section,'plus'):'')+'</div>';
  }
  const actions={
    labFilterClips:id=>{ui.clipsFilter=id;render();},
    labJump:id=>showSource(get(id).ref,get(id)),labOld:(id,n)=>{ const c=get(id).history[Number(n)];return showSource(c.ref,c); },
    labSource:(id,kind)=>showSource({kind:kind||'evidence',id}),
    labWritingPoint:(id,row)=>showSource({kind:'point',id,row:Number(row)}),
    labSaveSelection:()=>keep(choice(modal.querySelector('.canonical-source')),'save'),
    labSaveExpert:()=>keep(choice(modal.querySelector('.canonical-source')),'expert'),
    labKeep:after=>keep(savedSelection,after),
    labClipDetails:id=>detail(get(id)),labVerifyClip:id=>review(id,'verified'),labWithdraw:id=>review(id,'withdrawn'),
    labAdoptClip:id=>review(id,'adopted'),labSendClip:id=>ctx.experts.plan({clipIds:[id]}),
    labLink:id=>link(get(id)),labRelink:id=>relink(get(id)),
    labSelectLink:section=>{
      const choices=(ctx.p.clips??[]).filter(c=>status(c)==='adopted').map(c=>[c.id,labels[c.type]+' · '+c.quote.slice(0,75)]);
      formDialog('选择已采用的依据',field('id','保留夹',choices[0][0],{choices}),form=>{
        link(get(form.id),section);return false;
      },{submit:'选择原句'});
    },
    labUnlink:async id=>{await save('unlinkPassage',{id});modal.close();},
    labConfirmRelink:async id=>{
      const pick=choice(modal.querySelector('.canonical-source'));
      if (!pick) throw new Error('请重新划选原句。');
      await save('relink',{...pick,id});modal.close();
    },
    labRevision:async id=>{
      const impact=await read('revisionImpact',{id});
      const collection=ctx.p.datasets.some(x=>x.id===id)?currentDatasets(ctx.p):currentCards(ctx.p);
      const choices=collection.filter(x=>!impact.materials.includes(x.id)&&!ctx.p.revisions?.some(r=>r.next===x.id)).map(x=>[x.id,(x.title||x.name)+' · '+x.id]);
      if (!choices.length) throw new Error('请先登记另一份同类型的新材料。');
      const needs=impact.stages.map(s=>ctx.stageOf(s).short);
      formDialog('标明新版本',note('旧版和已生成的产物会保留，更新前请检查引用范围。')+
        '<div class="row wrap">'+tag(impact.clips.length+' 条高亮')+tag(impact.figures.length+' 张图')+
        tag((impact.materials.length-1)+' 份派生数据')+tag(impact.discussions.length+' 次讨论')+'</div>'+
        note('影响稿段　'+(impact.sections.map(s=>sectionNames[s]).join('、')||'无'))+
        note(needs.length?'直接引用　'+needs.join('、')+'。从'+needs[0]+'开始复核后续交接。':'没有已采用的阶段直接使用这份材料。')+
        field('next','取代当前版本的材料','',{choices})+field('reason','修正内容与原因','',{required:true,area:true}),
        f=>save('revision',{id,impact:impact.checksum,...f}),{submit:'确认更新版本'});
    },
  };
  return { list,actions,showSource,passageButtons,reset(){removePopup();savedSelection=null;} };
}
