import { pilotTools } from './pilot.mjs';
import { glyph } from './glyphs.mjs';
import { providerNames } from '../src/flow.mjs';

const rounds=[['近邻对照','对象、方法与指标'],['引文扩展','上下游工作与相邻术语'],['反向验证','反例、撤稿与替代解释']];
const runState={planned:'待确认',done:'本轮完成',partial:'覆盖不全',interrupted:'已暂停',running:'检索中'};
const variants=['已有','不同','未说明','未读到'];
const results=['高度重合','部分增量','本轮未见相同设计','资料不足'];
const choices=values=>values.map(v=>[v,v]);

export function innovation(ctx) {
  const { ui, modal, escape:e, button,small,note,tag,none,field,fieldPair,check,formDialog,readDialog,read,save,row,card,
    drawerFrame,show,time,navigate,render,option }=ctx;
  const all=()=>ctx.p.investigations??[];
  const study=id=>all().find(x=>x.id===(id||ui.study)) || all().at(-1);
  const analysis=d=>ctx.data.research.analyses[d.id];
  function design(seed={}) {
    const p=ctx.p;
    const question=seed.question || p.question || p.scope;
    const keyword=Array.isArray(seed.queries)?seed.queries.join('\n'):seed.queries;
    const thisYear=new Date().getFullYear();
    const f=formDialog('探索创新点',field('question','研究问题或感兴趣的方向',question,{area:true,rows:2,required:true})+
      fieldPair(field('comparison','最近方法或可复现基线',seed.comparison),field('endpoint','主要终点与可接受误差',seed.endpoint))+
      fieldPair(field('data','数据、独立样本量或参数域',seed.data||p.datasets.map(d=>d.name+' · '+d.count+' 行').join(' / ').slice(0,590)),
        field('rights','数据与使用范围',seed.rights||'unknown',{choices:[['unknown','尚未核实'],['available','已确认可用'],['missing','缺少授权']]}))+
      fieldPair(field('resources','设备、研究方法与已有技能',seed.resources),field('time','时间或经费预算',seed.time))+
      field('risks','伦理、失败风险及备用方案',seed.risks)+
      field('queries','三轮检索式，每行一轮（留空按研究问题生成，可复核后再查）',keyword,{area:true,rows:3})+
      check('online','查询公开索引 · OpenAlex、Crossref 和 Semantic Scholar',!!seed.online)+
      '<details><summary>检索范围与请求上限</summary>'+
      fieldPair(field('from','起始年份',seed.from||1990,{type:'number'}),field('to','结束年份',seed.to||thisYear,{type:'number'}))+
      fieldPair(field('limit','每来源条数，2 到 20',seed.limit||8,{type:'number'}),field('budget','累计联网请求，1 到 30',seed.budget||12,{type:'number'}))+
      field('minutes','每轮执行时间上限，1 到 30 分钟',seed.minutes||3,{type:'number'})+'</details>',
      async form=>{
        const d=await save('study',form);
        ui.study=d.id;
        navigate('innovation');
        show('search',{id:d.id});
      },{wide:true,submit:'建立计划',text:'有题从差异入手，无题可先填写领域和现实条件。建计划时不会调用外部服务。'});
    return f;
  }
  function confirm(d,key) {
    const online=d.online;
    const desc=online?'将向三家公开索引发送下列检索式、年份，以及公开查询返回的论文标识。不会上传本机文稿、批注或数据文件。':
      '只在本项目的题录和原文摘录中检索。不会发起外部请求。';
    return formDialog('核对查新范围',row(tag(online?'公开索引与本机':'仅本机')+tag(d.from+'–'+d.to)+tag('每源最多 '+d.limit+' 条'))+
      d.queries.map((q,i)=>'<div class="query-line"><b>0'+(i+1)+'　'+rounds[i][0]+'</b><p>'+e(q)+'</p></div>').join('')+
      note('每次执行最长 '+d.minutes+' 分钟。'+(online?'累计联网请求 '+d.calls+' / '+d.budget+' 次。':'')+'已完成的查询不会重复执行。')+
      (online?check('agree','我已核对发送内容并同意本次联网',false):''),
      async f=>{
        if(online && f.agree!=='on') throw new Error('请先核对检索式与访问范围。');
        ui.study=d.id;
        navigate('innovation');
        show('search',{id:d.id});
        await save('investigate',{id:d.id,key,approval:d.fingerprint});
      },{text:desc,submit:key?'重试该来源':online?'授权并查新':'执行本机查新'});
  }
  const pilot=pilotTools(ctx,study,model);
  async function model(id,judge,pilotDigest='') {
    if (ctx.p.provider==='local') {
      return formDialog('先选择研究模型',note('当前使用本机规则。可以继续本地检索、逐篇核对和梳理候选方向。连接后可让模型独立提出方向或分析可行性。'),
        ()=>ctx.handle('labModel'),{submit:'打开模型连接'});
    }
    const {payload,digest,provider,model}=await read('materials',{id,judge,pilotDigest});
    return formDialog(judge?'请 AI 分析差异与可行性':'与 AI 讨论候选方向',
      row(tag(providerNames[provider])+tag(model)+tag('一次调用'))+
      '<pre>'+e(payload)+'</pre>',()=>save(judge?'advice':'ideas',{id,digest,provider,model,pilotDigest,authorized:true}),
      {submit:'授权本次调用',wide:true,text:'本次发送以下研究条件'+(judge?'和最多 20 条对照记录':'')+(pilotDigest?'，包括下方参数试算表和公式':'')+'。模型建议单独保留，题目与核读结果由你决定。'});
  }
  function searchPanel() {
    const d=study(ui.drawer.id),a=analysis(d);
    const steps=rounds.map(([name,desc],i)=>{
      const log=d.log.filter(x=>x.round===i+1);
      const records=[...new Map(log.map(x=>[x.key,x])).values()];
      const failed=records.filter(x=>x.status!=='done');
      return '<article class="rail-card search-step"><header><span class="mini-index">0'+(i+1)+'</span><b>'+name+'</b>'+
        tag(!records.length?'待运行':failed.length?failed.length+' 项待查':records.length+' 项完成',failed.length?'amber':'')+'</header>'+
        note(desc)+'<p>'+e(d.queries[i])+'</p>'+
        (log.length?'<details><summary>检索回执 · '+log.length+'</summary>'+
          log.map(x=>'<div class="search-entry"><b>'+e(x.method)+'</b>'+note(time(x.at)+' · 第 '+x.attempt+' 次')+
            note(x.status==='done'?'命中 '+x.hits+'，新增 '+x.added+'，去重 '+x.duplicates:x.error || '未完成')+
            (x.status==='failed'&&a.failures.some(r=>r.key===x.key&&r.attempt===x.attempt)?
              small('重试','labSearch',d.id,'play',false,x.key):'')+'</div>').join('')+'</details>':'')+'</article>';
    }).join('');
    return drawerFrame('search','查新计划',3,row(tag(d.online?'公开索引与本机':'本机范围')+tag(d.from+'–'+d.to))+
      steps+note('优先按 DOI 合并，缺失时使用规范化标题。'+(d.online?'联网 '+d.calls+' / '+d.budget+' 次。':'只核对本机材料，尚未覆盖外部文献。'))+
      (a.noCitationSeed?note('本次没有可扩展的 OpenAlex 引文种子。'):''),
      button('调整计划','labCloneStudy','ghost',d.id)+(d.status!=='done'?button('核对并执行','labSearch','primary',d.id,ctx.data.job?'disabled':''):''));
  }
  function criteria() {
    const d=study(ui.drawer.id);
    const a=analysis(d);
    const answers=[d.rights==='available'?'使用权已确认':'',d.data,d.comparison,d.endpoint,d.resources,d.time,d.risks,
      a.checked+' 篇已核读 · '+a.pending+' 篇待核实'];
    return drawerFrame('review','可行性检查','',row(tag(a.decision)+tag(a.novelty))+
      a.criteria.map((item,i)=>'<article class="rail-card"><header>'+glyph(item.ok?'check':'clock',16)+'<b>'+
        e(item.title)+'</b>'+tag(item.ok?'已登记':'待补',item.ok?'green':'amber')+'</header>'+
        (answers[i]?'<p>'+e(answers[i])+'</p>':'')+(!item.ok?note(item.next):'')+'</article>').join('')+
      note('绿色表示已登记相关条件，实际充分性需结合数据和原文核对。'),button('补充条件并新建计划','labCloneStudy','secondary',d.id));
  }
  function matrix(d,a) {
    const table=d.records.length?'<div class="matrix-scroll"><table class="nearby"><thead><tr><th>来源与年份</th><th>研究对象</th><th>方法</th><th>指标</th><th>差异与核读</th></tr></thead><tbody>'+
      d.records.map((r,i)=>{
        const x=a.records[i],review=x.review;
        return '<tr><td>'+small(r.title,'labNeighbour',d.id,'',false,r.id)+
          '<small>'+e([r.year,r.origins.join(' / ')].filter(Boolean).join(' · '))+'</small></td>'+
          ['object','approach','metric'].map(k=>'<td>'+e(review?.[k]||'—')+'</td>').join('')+
          '<td>'+small(r.retracted?'撤稿提醒':review?.result || (x.stale?'重新核对':x.evidenceId?'核读原文':'待取全文'),
            'labNeighbour',d.id,'right',false,r.id)+'</td></tr>';
      }).join('')+'</tbody></table></div>':none(d.status==='planned'?'查新计划已就绪':d.status==='running'?'正在检索':'当前范围内没有可比较的记录',
        d.online?'可检查关键词或外部索引的请求回执。':'可先导入文献或新建联网计划，扩大核对范围。');
    return card('最近工作对照',table+
      row(small('查看检索计划','labScope',d.id,'search')+small('听取反方意见','labSkeptic',d.id,'review')+
        (d.status!=='done'?button(d.status==='planned'?'执行查新':'继续查新','labSearch','primary',d.id,ctx.data.job?'disabled':''):'')),
      tag(a.novelty,a.novelty==='资料不足'?'amber':'green'),'matrix-card');
  }
  function directions(d) {
    return card('可检验的候选方向','<div class="directions">'+d.directions.map((c,i)=>
      '<article><div class="mini-title" title="'+e(c.model||'')+'">'+glyph(['flag','flask','bulb','pen'][i]||'bulb',15)+e(providerNames[c.provider]||'本人提出')+(c.model?' · 待核对':'')+'</div>'+
      '<h3>'+e(c.title)+'</h3><p>'+e(c.gap)+'</p><b>最小验证</b><p>'+e(c.pilot)+'</p><b>可推翻条件</b><p>'+e(c.falsifier)+'</p>'+
      (c.keywords?note(c.keywords):'')+row(small('核对并选用','labDirection',d.id,'check',false,c.id)+
        small('据此查新','labNewQuery',d.id,'search',false,c.id)+small('保留','labIdeaSource',d.id,'mark',false,c.id))+'</article>').join('')+
      '</div>',row(small('手写方向','labAddDirection',d.id,'plus')+small('与 AI 讨论','labIdeas',d.id,'branch')),'direction-card');
  }
  function page() {
    const d=study();
    if(!d) return '<div class="research-intro"><div class="mini-title">'+glyph('bulb')+'创新研讨</div><h1>从问题到可检验的方向</h1>'+
      '<p>提一个问题，也可以从手上的数据、设备或时间出发。</p>'+
      row(button('探索创新点','labStudy','primary')+button('召集专家','labPlan','secondary'))+
      '<div class="directions">'+rounds.map(([name,desc],i)=>'<article><span class="mini-index">0'+(i+1)+'</span><h3>'+name+'</h3><p>'+desc+'</p></article>').join('')+'</div></div>';
    const a=analysis(d);
    const missing=a.criteria.filter(c=>!c.ok).slice(0,2).map(c=>c.next).join('。');
    const assessor=d.assessment;
    const top='<div class="surface-head">'+row(glyph('bulb')+'<b>创新研讨</b><span>/</span>'+
      '<select aria-label="切换查新计划" data-lab-change="study">'+all().map((s,i)=>option(s.id,'计划 '+(i+1)+' · '+time(s.at),d.id)).join('')+'</select>')+
      row(small('查新计划','labScope',d.id,'clock')+small('新计划','labStudy','','plus'))+'</div>';
    const assessment=assessor?card('AI 评阅意见 · 待核对','<p>'+e(assessor.advice)+'</p><blockquote>'+e(assessor.counter)+'</blockquote>'+
      note(assessor.next)+(d.pilots?.length ? note(assessor.pilotDigest ?
        '评阅依据包含试算第 '+(d.pilots.findIndex(trial=>trial.digest===assessor.pilotDigest)+1)+' 版。':'本次评阅没有附上试算表。'):'')+
      row(assessor.refs.map(k=>small(d.records.find(x=>x.id===k)?.title,'labNeighbour',d.id,'link',false,k)).join('')),
      tag(a.modelStale?'材料已变更':providerNames[assessor.provider],a.modelStale?'amber':'')):'';
    const summary='<div class="research-summary">'+
      '<article><div class="mini-title">'+glyph('plot')+'可行性</div><h3>'+e(a.decision)+'</h3><p>'+e(missing||'研究条件已登记，需本人核对证据边界。')+'</p>'+
      small('查看资源和边界','labCriteria',d.id,'right')+'</article>'+
      '<article><div class="mini-title">'+glyph('flask')+'最小验证</div><h3>'+e(d.endpoint || '确定可量化的主要终点')+'</h3><p>'+
      e(assessor&&!a.modelStale?assessor.next:d.directions[0]?.pilot)+'</p>'+row(small('参数试算','labTrial',d.id,'plot')+small('与方法专家讨论','labPilot',d.id,'branch'))+'</article></div>';
    return top+'<div class="research-pad"><div class="study-heading"><div><div class="mini-title">'+glyph('bulb')+
      e((d.online?'公开索引与本机':'本机范围')+' · '+runState[d.status])+'</div><h1>'+e(d.question)+'</h1>'+
      note('去重后 '+d.records.length+' 条 · 已核读 '+a.checked+' 篇 · 待核 '+a.pending+' 篇 · 未完成 '+a.failures.length+' 项')+
      '</div>'+button('AI 可行性建议','labAdvice','secondary',d.id,d.log.length?'':'disabled')+'</div>'+
      matrix(d,a)+summary+pilot.panel(d)+assessment+directions(d)+'</div>';
  }

  function review(id,recordId) {
    const d=study(id);
    const r=d.records.find(x=>x.id===recordId);
    const x=analysis(d).records.find(x=>x.id===recordId);
    const c=ctx.p.evidence.find(c=>c.id===x.evidenceId);
    const actions=row((r.doi?small('DOI 原文','openUrl','https://doi.org/'+r.doi,'open'):'')+
      (c?.attachment?small('划选原句','labSource',c.id,'book',false,'original'):'')+
      (!c&&!r.paperId&&!r.retracted?small('加入待精读','labImport',d.id,'book',false,r.id):'')+
      (!c?small('关联证据卡','labEvidence',id,'link',false,r.id):''));
    const top='<h3>'+e(r.title)+'</h3>'+note([r.year,r.venue,r.doi].filter(Boolean).join(' · '))+
      note(r.origins.join(' / ')+' · 第 '+r.rounds.join('、')+' 轮')+actions+
      (r.notices?.length?note('更正或撤稿记录 · '+r.notices.map(n=>n.type+' '+n.doi).join(' / ')):'');
    if(!c||r.retracted) return readDialog('核对近邻工作',top+note(r.retracted?'已标记撤稿，请核实通知，不能作为本次支持证据。':
      '只有题录，尚缺可定位的原文证据。先在选题阶段导入原文或登记摘录。'),true);
    const column=(k,label)=>field(k,label,x.review?.[k]||'未读到',{choices:choices(variants)});
    return formDialog('逐项比较原文',top+note(c.locator)+'<blockquote>'+e(c.excerpt)+'</blockquote>'+
      fieldPair(column('object','研究对象'),column('approach','比较方法'),column('metric','主要指标'))+
      field('result','本篇与候选设计的关系',x.review?.result||'资料不足',{choices:choices(results)})+
      field('reason','原文依据、剩余差异及范围',x.review?.reason,{required:true,area:true}),
      f=>save('compare',{...f,id,recordId}),{wide:true,submit:'记录核读判断'});
  }
  function ask(d,role,prompt) {
    return ctx.experts.plan({stage:'topic',roles:[role],question:d.question+'\n'+prompt,
      evidenceIds:analysis(d).records.filter(r=>r.review).slice(0,3).map(r=>r.evidenceId)});
  }
  const actions={
    ...pilot.actions,
    labStudy:()=>design(),labScope:id=>show('search',{id}),labCriteria:id=>show('criteria',{id}),
    labCloneStudy:id=>design(study(id)),labSearch:(id,key)=>confirm(study(id),key),labIdeas:id=>model(id,false),
    labAdvice:id=>model(id,true),labNeighbour:review,
    labSkeptic:id=>ask(study(id),'skeptic','指出最近工作可能已经覆盖的部分、替代解释与反例。'),
    labPilot:id=>ask(study(id),'method','提出最小判别实验。已有对照为 '+(study(id).comparison||'待定')+'，主要终点为 '+(study(id).endpoint||'待定')+'。'),
    labImport:async(id,recordId)=>{await save('neighbour',{id,recordId});modal.close();ctx.success('已加入本项目待精读清单。');},
    labEvidence:async(id,recordId)=>{
      const d=study(id),r=d.records.find(x=>x.id===recordId);
      let paperId=r.paperId||ctx.p.papers.find(x=>r.doi?x.doi===r.doi:x.title===r.title)?.id;
      if(!paperId) {
        await save('neighbour',{id,recordId});
        paperId=ctx.p.papers.find(x=>r.doi?x.doi===r.doi:x.title===r.title)?.id;
      }
      if (!paperId) throw new Error('先把文献加入待精读清单。');
      return ctx.handle('evidence',paperId);
    },
    labIdeaSource:(id,directionId)=>ctx.clips.showSource({kind:'idea',id,directionId}),
    labNewQuery:(id,directionId)=>{
      const d=study(id),c=d.directions.find(x=>x.id===directionId);
      return design({...d,question:c.title,queries:c.keywords||c.title});
    },
    labAddDirection:id=>formDialog('手写研究方向',
      field('title','研究问题','',{required:true})+field('gap','可能的增量','',{required:true,area:true,rows:2})+
      field('pilot','最便宜的验证办法','',{required:true,area:true,rows:2})+
      field('falsifier','可以推翻判断的结果','',{required:true,area:true,rows:2})+field('keywords','中英文关键词'),
      form=>save('addDirection',{...form,id})),
    labDirection:(id,directionId)=>{
      const c=study(id).directions.find(x=>x.id===directionId);
      return formDialog('核对后写回研究问题',
        field('question','确认后的研究问题',c.title,{required:true,area:true,rows:2})+note('可能的反例 · '+c.falsifier)+
        field('hypothesis','可以验证的命题','',{area:true,required:true,rows:2})+
        field('reason','选择理由与适用范围','',{area:true,required:true}),async form=>{
          await save('direction',{...form,id,directionId});navigate('topic');
        },{submit:'采用为研究问题',text:'选定后原有研究记录保留，原六阶段交接需要按新问题重新确认。'});
    },
  };
  function select(id) {
    ui.study=id;ui.drawer=null;render(false);
  }
  return {page,design,confirm,searchPanel,criteria,actions,select};
}
