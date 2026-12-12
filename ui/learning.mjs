import { sectionNames } from '../src/flow.mjs';
import { glyph } from './glyphs.mjs';

const lessons = {
  topic:['对照原文','book','已有证据支持的是哪一句？你的判断与最近工作有什么差别？'],
  method:['预判实验','flask','哪组条件适合作为独立验证？什么结果会推翻当前推断？'],
  archive:['独立核算','plot','不看答案复算一组关键读数。它能支持多大的主张？'],
};
const prompts={
  topic:'根据证据判断缺口，提出两个可以用现有条件区分的解释。',
  method:'根据当前实验协议和对照，找出成本最低的判别实验。',
  figure:'列出本文关键读数和来源行，逐项核对分母、单位与误差。',
  writing:'哪些句子直接由证据支持？列出需要降低论断强度的位置。',
  review:'独立审查当前稿件，说明最可能推翻结论的情况。',
  archive:'检查稿件、讲稿与复算材料的一致性，列出复现顺序。',
};
export function learning(ctx) {
  const {ui,modal,escape:e,small,row,card,button,none,tag,note,time,formDialog,readDialog,field,check,
    save,output,navigate,render,stageOf}=ctx;
  const summary=()=>ctx.data.research.learning;
  function page() {
    const p=ctx.p, {checks}=summary();
    const ready=Object.values(checks).filter(Boolean).length;
    const evidence=p.evidence.find(c=>c.locator && c.excerpt && !p.revisions?.some(r=>r.previous===c.id));
    const text='按当前研究版本完成 '+ready+' / 3 项判断。项目变更后，受影响的答案会保留为历史记录。';
    const cards=Object.entries(lessons).map(([id,[title,icon,question]],i)=>{
      const earlier=p.lessons?.some(x=>x.stage===id);
      const pending=!checks[id]&&earlier;
      return '<article><div class="mini-title">'+glyph(icon)+'0'+(i+1)+' · '+title+'</div><h3>'+e(question)+'</h3>'+
        row(tag(checks[id]?'已完成':pending?'版本已变更':'待本人作答',checks[id]?'green':'amber'))+
        row(button(checks[id]?'再答一次':'本人作答','labLesson','secondary',id)+small(stageOf(id).short,'navigate',id,'arrow'))+'</article>';
    }).join('');
    const history=(p.lessons??[]).slice().reverse().map(x=>
      '<article class="record">'+row(tag(lessons[x.stage][0])+tag(checks[x.stage]===x.id?'当前':'历史')+tag(x.actor)+tag(time(x.at)))+
      '<h3>'+e(x.reasoning)+'</h3><p>'+e(x.boundary)+'</p>'+
      (x.quote?'<blockquote>'+e(x.quote)+'</blockquote>'+small('核对原句','labSource',x.evidenceId,'book'):'')+
      (x.holdout?note(x.visibility+' · '+x.holdout):'')+
      (x.calculation?note('本人复算 · '+x.calculation.answer+' '+x.calculation.unit):'')+
      (x.feedback||[]).map(f=>'<blockquote>'+e(f.text)+'　'+time(f.at)+'</blockquote>').join('')+
      small('补充反馈','labFeedback',x.id,'pen')+'</article>').join('');
    const adopted=(p.clips??[]).filter(c=>ctx.data.research.clips[c.id]==='adopted').length;
    return '<div class="surface-head">'+row(glyph('book')+'<b>我的学习</b><span>/</span>'+e(p.name))+
      row(tag(p.learning?'推进前需本人判断':'自愿练习')+small('学习设置','labLearning','','settings'))+'</div>'+
      '<div class="research-pad"><div><div class="mini-title">'+glyph('person')+e(p.actor)+'</div><h1>亲自复核三个关键判断</h1>'+note(text)+'</div>'+
      '<div class="directions lesson-cards">'+cards+'</div>'+
      card('当前建议',evidence?'<h3>'+e(evidence.title)+'</h3><blockquote>'+e(evidence.excerpt.slice(0,360))+'</blockquote>'+
        row(small('核读原文','labSource',evidence.id,'link',false,evidence.attachment?'original':'evidence')+small('查看研究路线','navigate','route','route')):
        note('先为研究问题登记一份有出处的原文，再完成自测。')+button('登记原文','evidence','secondary'))+
      card('我的研究记录',row(tag('本人判断 '+ready+' / 3')+tag('采用高亮 '+adopted+' / '+(p.clips?.length||0))+
        tag('已处理意见 '+p.comments.filter(c=>c.closedAt).length+' / '+p.comments.length))+
        (history||none('还没有学习记录','原文、试验与复核过程都可由本人或导师回看。'))+
        '<details><summary>研究参与记录 · '+p.contributions.length+'</summary>'+
        p.contributions.map(x=>'<p class="preserve">'+time(x.at)+' · '+e(x.actor)+'　'+e(x.text)+'</p>').join('')+'</details>',
        small('记录贡献','contribution','','plus'))+'</div>';
  }
  function lesson(stage) {
    const p=ctx.p;
    const items=p.evidence.filter(c=>!p.revisions?.some(r=>r.previous===c.id)&&c.locator&&c.excerpt);
    const q=summary().exercise;
    let work;
    if (stage==='topic') {
      if(!items.length) throw new Error('先在选题阶段登记一份有出处的原文。');
      work=field('evidenceId','原文卡',items[0].id,{choices:items.map(x=>[x.id,x.title])})+
        '<blockquote id="lesson-quote"></blockquote>'+field('quote','请摘录与判断直接相关的短句','',{required:true});
    }
    if (stage==='method') {
      if(!p.protocol) throw new Error('请先在方法阶段冻结一版验证方案。');
      work=tag(p.protocol.kind)+'<blockquote>'+e(p.protocol.plan)+'</blockquote>'+field('holdout','未参与发现的验证条件，或已有数据的使用边界','',{required:true});
    }
    if (stage==='archive') {
      if(!q||!p.selected.review) throw new Error('请先生成当前图件并完成内审。');
      work=note(q.column+' · '+q.unit)+'<blockquote>数据行 '+q.rowA+'　'+q.first+'<br>数据行 '+q.rowB+'　'+q.second+'</blockquote>'+
        field('answer','第二个读数减第一个读数，至少保留五位有效数字','',{required:true});
    }
    const f=formDialog(lessons[stage][0],work+field('reasoning','你的判断和依据','',{area:true,rows:3,required:true})+
      field('boundary','适用边界或可能推翻判断的条件','',{area:true,rows:2,required:true}),
      data=>save('lesson',{...data,stage}),{submit:'核验并保存',wide:true,text:lessons[stage][2]});
    if (stage==='topic') {
      const refresh=()=>{
        const c=items.find(item=>item.id===f.elements.evidenceId.value);
        f.querySelector('#lesson-quote').textContent=c.locator+'　'+c.excerpt;
      };
      f.elements.evidenceId.onchange=refresh;
      refresh();
    }
  }
  function checkComment(id) {
    const p=ctx.p, c=p.comments.find(x=>x.id===id);
    const before=[...p.draftHistory,p.draft].find(x=>x.id===c.draftId);
    const section=d=>d?.sections.find(s=>s.key===c.section)?.text;
    const part=(title,d)=>'<article class="record"><h3>'+title+'</h3>'+note(d?.id||'无记录')+'<p class="preserve">'+e(section(d))+'</p></article>';
    return formDialog(sectionNames[c.section]+' · 返修对照','<blockquote>'+e(c.text)+'</blockquote>'+
      '<div class="branch-compare">'+part('收到意见时',before)+part('当前稿件',p.draft)+'</div>'+
      note(section(before)===section(p.draft)?'本段文字未变。若选择不改，请说明依据。':'本段文字已修改，核对新旧版本。')+
      '<p class="preserve">'+e(c.response)+'</p>'+
      (c.history?.length?'<details><summary>历史答复与复核</summary>'+c.history.map(h=>note(time(h.at)+' · '+(h.reason||h.response))).join('')+'</details>':'')+
      field('reason',c.closedAt?'需要重新处理的原因':'复核依据与取舍','',{area:true,required:true}),
      form=>save('checkResponse',{...form,id,draftId:p.draft.id,close:!c.closedAt}),
      {wide:true,submit:c.closedAt?'重新打开意见':'复核关闭意见'});
  }
  function exhibit(id) {
    const a=output(id);
    const fig=a.body.figure;
    const x=ctx.p.exhibits?.find(x=>x.artifactId===id);
    return formDialog('稿件图表与职责',row(tag(fig.x+' × '+fig.y)+tag(a.id))+
      field('caption','图题（编号按文中顺序生成）',x?.caption||fig.y+' 随 '+fig.x+' 的变化')+
      field('purpose','检验的主张、对照或需排除的解释',x?.purpose,{required:true,area:true})+
      check('checked','已核对阶段输入、数据版本和比较口径',!!x),
      form=>save('exhibit',{...form,id}),{submit:'固定到稿件',text:'主图与附图共用一套 Word 和汇报稿，逐图保留数据和复绘脚本。'});
  }
  function stageTools(stage) {
    const p=ctx.p;
    const decision=p.learning&&lessons[stage]?small(lessons[stage][0],'labLesson',stage,'book'):'';
    const verify=p.selected[stage]?small('本人复核','labHandoff',stage,'check'):'';
    let tools='';
    if(stage==='method' && p.protocol) tools=small('查看协议版本','labProtocols','','file');
    if(stage==='topic') tools=small('查新与可行性','navigate','innovation','bulb');
    if(['figure','writing'].includes(stage)) tools=small('稿件图表','labExhibits','','plot');
    return '<div class="stage-tools">'+small('研讨','navigate','conversation','chat')+small('派给专家','labStagePlan',stage,'branch')+
      tools+decision+verify+small('查看路线','labShowStage',stage,'route')+'</div>';
  }
  const actions={
    labLesson:lesson,labCheckComment:checkComment,labExhibit:exhibit,
    labLearning:()=>formDialog('本人判断检查',check('on','在选题、方法与归档的关键节点暂停，等待本人判断',!!ctx.p.learning),
      f=>save('learning',{enabled:f.on==='on'}),{text:'关闭后保留历史记录，仍可自愿练习。'}),
    labFeedback:id=>formDialog('本人或导师反馈',field('text','需要补充的依据或修订','',{area:true,required:true}),f=>save('feedback',{...f,id})),
    labShowStage:id=>{ui.routeNode=id;navigate('route');ctx.show('node',{id});},
    labProtocols:()=>{
      const p=ctx.p;
      const fields={purpose:'实验职责',plan:'验证方案',holdout:'留出条件',tolerance:'误差上限',dictionary:'数据字典',deviation:'探索后调整'};
      readDialog('验证方案历史',[p.protocol,...(p.protocolHistory||[]).slice().reverse()].map(x=>
        '<article class="record">'+row(tag(x.id)+tag(x.kind)+tag(time(x.at)))+
        Object.entries(fields).map(([k,label])=>x[k]?'<h3>'+label+'</h3><p class="preserve">'+e(x[k])+'</p>':'').join('')+
        note('可见数据 · '+(x.visibleData?.length??0)+' 份')+'</article>').join(''),true);
    },
    labExhibits:()=>{
      const figs=ctx.p.artifacts.filter(a=>a.body.figure);
      readDialog('图表与论证职责',figs.length?figs.slice().reverse().map(a=>{
        const fig=a.body.figure;
        const x=ctx.p.exhibits?.find(x=>x.artifactId===a.id);
        return '<article class="record">'+row(tag(a.id)+tag(ctx.p.selected.figure===a.id?'当前主图':x?'固定附图':'可选图件')+
          tag(time(a.at)))+'<h3>'+e(x?.caption||fig.x+' × '+fig.y)+'</h3>'+note(x?.purpose||a.body.summary)+
          row(small('原始数据','labTable',fig.dataId,'table')+small(x?'编辑图题与职责':'固定到稿件','labExhibit',a.id,'pen')+
            (x?small('取消固定','labUnpin',a.id,'close'):''))+'</article>';
      }).join(''):none('尚无数据图','在分析阶段选择坐标列并生成图件。'),true);
    },
    labUnpin:async id=>{await save('exhibit',{id,remove:true});actions.labExhibits();},
    labModel:()=>{modal.close();navigate('settings');ui.settingsTab='models';render();},
    labMaterials:()=>{
      const stage=ctx.selectStage();
      readDialog('研究材料与工具','<div class="tool-sheet">'+
        small('登记原文证据','evidence','','book')+small('导入 CSV','importCsv','','table')+small('选择成果文件','labAddFile','','folder')+
        small('保留夹','labFromMenu','clips','mark')+small('阶段工具','labFromMenu',stage,'flask')+small('新建会话','newAgent',stage,'plus')+
        small('查看研究状态','labState','','file')+small('开始讨论','labPlan','','branch')+small('填入本阶段问题','labInsert',stage,'pen')+'</div>');
    },
    labInsert:stage=>{
      modal.close();
      const input=document.querySelector('#chat-input');
      input.value=(input.value?input.value+'\n':'')+prompts[stage];
      input.dispatchEvent(new Event('input'));input.focus();
    },
    labFromMenu:id=>{modal.close(); if(id==='clips') return ctx.show('clips');navigate(id);},
  };
  return {page,actions,stageTools};
}
