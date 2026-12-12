import { expertRoles, addressedExperts } from '../src/expert-roles.mjs';
import { providerNames, stages } from '../src/flow.mjs';
import { glyph } from './glyphs.mjs';
import { messageBody } from './message-body.mjs';

const states={ready:'待授权',planned:'待授权',queued:'等待中',running:'处理中',done:'已返回',failed:'待重试',interrupted:'已暂停',partial:'部分返回'};
const decisions={adopt:'采用',defer:'待验证',reject:'拒绝'};
const checked=(form,key)=>Object.keys(form).filter(k=>k.startsWith(key+'-')).map(k=>k.slice(key.length+1));

export function experts(ctx) {
  const {ui,modal,escape:e,button,small,note,tag,none,field,fieldPair,check,formDialog,readDialog,read,save,row,drawerFrame,
    time,selectStage,show,navigate,render}=ctx;
  const find=id=>ctx.p.discussions.find(x=>x.id===id);
  const activeSession=stage=>ctx.p.sessions.find(s=>s.id===ui.agents[stage] && !s.archivedAt) ||
    ctx.p.sessions.findLast(s=>s.stage===stage && !s.archivedAt);
  const list=()=>ctx.p.discussions??[];
  function plan(options={}) {
    const p=ctx.p;
    const stage=options.stage||selectStage();
    const s=activeSession(stage);
    const addressed=addressedExperts(options.question ?? document.querySelector('#chat-input')?.value);
    const roles=options.roles || (addressed.roles.length?addressed.roles:['reader','skeptic']);
    const cards=p.evidence.filter(c=>c.excerpt&&!p.revisions?.some(x=>x.previous===c.id));
    const clips=(p.clips??[]).filter(c=>!['stale','withdrawn'].includes(ctx.data.research.clips[c.id]));
    const text=addressed.question;
    const choices=Object.entries(expertRoles).map(([role,r])=>
      '<label class="expert-option"><input type="checkbox" name="role-'+role+'"'+(roles.includes(role)?' checked':'')+'>'+
      glyph(r.icon)+'<b>'+r.name+'</b><small>'+e(r.intent)+'</small></label>').join('');
    return formDialog('安排专家讨论',field('question','本次要解决的问题',text||p.question||p.scope,{area:true,rows:2,required:true})+
      '<h3>指定专家</h3><div class="expert-options">'+choices+'</div>'+
      fieldPair(field('stage','主会话所在阶段',stage,{choices:stages.map(x=>[x.id,x.title])}),
        field('context','高亮发送范围','quote',{choices:[['quote','只发选中句'],['around','摘录与前后各 80 字']]}))+
      '<h3>本轮授权材料</h3>'+note('默认只发问题。正文原件按可读文字发送，合计上限 24,000 字。')+
      '<div class="material-select">'+
      clips.map(c=>check('clip-'+c.id,c.title+' · '+c.quote.slice(0,90),options.clipIds?.includes(c.id))).join('')+
      cards.map(c=>check('card-'+c.id,'原文卡 · '+c.title+' · '+c.locator,options.evidenceIds?.includes(c.id))+
        (c.attachment?check('full-'+c.id,'原件全文 · '+c.attachment.name,false):'')).join('')+
      (!cards.length&&!clips.length?note('还没有保留材料，可以先讨论研究设计。'):'')+'</div>'+
      '<details class="advanced"><summary>验收条件与预算 · 最多两位并行</summary>'+
      field('criterion','验收条件','给出可复核的判断、来源和条件，指出反例与下一步。',{area:true,rows:2})+
      fieldPair(field('minutes','每轮分钟上限','5',{type:'number'}),field('calls','累计模型调用上限','10',{type:'number'}))+'</details>',
      async f=>{
        const d=await save('plan',{...f,roles:checked(f,'role'),sessionId:f.stage===stage?s?.id:'',
          clipIds:checked(f,'clip'),evidenceIds:checked(f,'card'),originalIds:checked(f,'full')});
        await confirm(d);
        return false;
      },{wide:true,submit:'预览交接内容',text:providerNames[p.provider]+' · 只读本次选择的材料，授权前不调用模型。'});
  }
  async function confirm(d,branchId,question) {
    const local=d.provider==='local';
    const {digest,messages}=await read('prompts',{id:d.id,branchId,question});
    const brief=messages.map(m=>'<details><summary>'+e(m.name)+' · '+(local?'任务要求':'完整发送内容')+'</summary><pre>'+e(m.prompt)+'</pre></details>').join('');
    return formDialog(branchId?'确认分支追问':'确认本轮交接',
      '<h3>'+e(d.question)+'</h3>'+(question?'<blockquote>'+e(question)+'</blockquote>':'')+
      row(tag(d.model)+tag(messages.length+' 位专家')+tag(d.references.length+' 项材料')+tag(d.minutes+' 分钟上限'))+
      note(d.criterion)+d.references.map(r=>'<blockquote>'+e(r.id)+' · '+e(r.text.slice(0,360))+(r.text.length>360?'…':'')+'</blockquote>').join('')+
      note(local?'本机按规则核对读数并整理研究步骤，不会联网。':'本轮最多调用 '+messages.length+' 次，已累计 '+d.calls+' / '+d.maxCalls+' 次。'+(d.provider==='loopback'?'本次只请求已确认的本机端口。':'费用以服务商记录为准。'))+
      brief,async()=>{
        ui.chatStage=d.stage;
        if (d.sessionId) ui.agents[d.stage]=d.sessionId;
        navigate('conversation');
        show('experts',{id:d.id,branchId:branchId||d.branches[0].id});
        await save('runDiscussion',{id:d.id,approval:d.fingerprint,digest,branchId,question});
        if (!branchId) {
          const input=document.querySelector('#chat-input');
          if (input?.value.trim()===d.question) { input.value='';input.dispatchEvent(new Event('input')); }
        }
      },{wide:true,submit:local?'在本机执行':'授权本轮并执行',text:'每位专家只获得本次授权的材料和自己此前的回答。'});
  }
  function discuss(id,branchId) {
    const d=find(id);
    if (!d) throw new Error('该讨论已变化。');
    const b=d.branches.find(x=>x.id===branchId) || d.branches[0];
    modal.close();
    show('experts',{id,branchId:b.id});
    if (!ctx.data.job && b.messages.length && (!b.readAt || b.readAt<b.messages.at(-1).at)) {
      return save('readBranch',{id,branchId:b.id});
    }
  }
  function sourceLink(d,id) {
    const ref=d.references.find(x=>x.id===id);
    if (!ref) return '';
    return small(id+' · 核对来源',ref.clipId?'labJump':'labSource',ref.clipId||ref.originalId||ref.evidenceId,'link',false,ref.originalId?'original':'evidence');
  }
  function history() {
    const rows=list().slice().reverse().map(d=>'<article class="rail-card">'+row(tag(states[d.status])+tag(d.model)+tag(time(d.at)))+
      '<h3>'+e(d.question)+'</h3>'+note(d.branches.map(b=>b.name).join(' · '))+
      row(small('查看讨论','labDiscussion',d.id,'branch')+(!d.decision&&d.status!=='done'?
        small('预览并运行','labExecute',d.id,'play'):'')+(d.decision?tag(decisions[d.decision.status]):''))+'</article>').join('');
    return drawerFrame('branch','专家讨论',list().length,rows || none('尚无专家讨论','点击下方按钮，自选专家与本轮资料。'),
      button('安排新讨论','labPlan','primary'));
  }
  function sourceQuotes(d,m) {
    if (d.provider==='local') return '';
    const quotes=(m.quotes||[]).filter(q=>d.references.some(r=>r.id===q.id&&r.text.includes(q.quote)));
    return (quotes.length ? quotes.map(q=>'<aside class="source-quote"><b>'+e(q.id)+' · 授权材料原句</b><p>'+
      e(q.quote)+'</p></aside>').join('') : note('没有逐字匹配的摘录。核对材料后再使用。'))+
      '<div class="inference-label">'+glyph('bulb',14)+' 模型推导 · 待本人核对</div>';
  }
  function panel() {
    const d=find(ui.drawer.id);
    if (!d) return history();
    const b=d.branches.find(x=>x.id===ui.drawer.branchId) || d.branches[0];
    const chosen=b.messages.at(-1);
    const tabs=d.branches.map(x=>small(x.name,'labDiscussion',d.id,expertRoles[x.role].icon,x.id===b.id,x.id)).join('');
    const turns=b.messages.map((m,i)=>{
      const ref={kind:'branch',id:d.id,branchId:b.id,messageId:m.id};
      return (i?'<div class="branch-user">'+e(m.question)+'</div>':'')+
        '<article class="rail-card branch-reply"><header>'+glyph(expertRoles[b.role].icon,17)+'<b>'+e(b.name)+'</b><small>'+time(m.at)+'</small></header>'+
        sourceQuotes(d,m)+'<div class="message-body" data-source="'+e(JSON.stringify(ref))+'">'+messageBody(m.text)+'</div>'+
        row(m.refs.map(id=>sourceLink(d,id)).join(''))+
        '<footer>'+small('保留原句','labExpertSource',d.id,'mark',false,m.id)+small('转交复核','labForward',d.id,'branch',false,m.id)+'</footer></article>';
    }).join('');
    const controls=(!d.decision && !ctx.data.job?
      (chosen?button('追问','labFollow','ghost',d.id,'data-file="'+e(b.id)+'"'):'')+
      (d.status!=='done'?button(d.status==='planned'?'确认交接':'继续未完成项','labExecute','secondary',d.id):'')+
      (d.branches.some(x=>x.messages.length)?button('本人决定','labDecide','primary',d.id):''):'')+
      (d.decision?tag(decisions[d.decision.status])+' '+small('再开讨论','labRestart',d.id,'plus'):'');
    return drawerFrame('branch','专家分支',d.branches.length,
      row(small('全部讨论','labDiscussions','','back')+tag(d.model)+tag(states[b.status],b.status==='done'?'green':'amber'))+
      '<div class="pill-tabs branch-tabs">'+tabs+'</div><div class="branch-topic">'+e(d.question)+'</div>'+
      (turns||none(states[b.status],b.attempts.at(-1)?.error||expertRoles[b.role].intent))+
      (chosen&&b.attempts.at(-1)?.error?note(b.attempts.at(-1).error):'')+
      (chosen?row(small('转为查新方向','labBranchStudy',d.id,'bulb',false,b.id)+small('并排对照','labCompareBranches',d.id,'review')):'')+
      '<details><summary>交接与调用 · '+b.attempts.length+' 次</summary>'+note(d.actor+' → '+b.name)+note(d.criterion)+
      d.references.map(r=>sourceLink(d,r.id)).join('')+
      b.attempts.map(a=>'<p class="detail">'+e(a.id)+' · '+states[a.status]+'<br>'+time(a.receivedAt)+
        (a.finishedAt?' → '+time(a.finishedAt):'')+'</p>').join('')+
      note('模型调用 '+d.calls+' / '+d.maxCalls+' · '+d.minutes+' 分钟上限')+'</details>'+
      (d.decision?'<blockquote>'+e(d.decision.reason)+'</blockquote>':''),controls);
  }
  function compare(d,decide) {
    const body='<div class="branch-compare">'+d.branches.map(b=>'<article class="record"><h3>'+e(b.name)+'</h3>'+
      (b.messages.map(m=>'<section>'+(decide?check('turn-'+m.id,'纳入我的决定',false):'')+
        sourceQuotes(d,m)+'<div class="message-body">'+messageBody(m.text)+'</div>'+row(m.refs.map(id=>sourceLink(d,id)).join(''))+'</section>').join('') ||
        note(states[b.status]))+'</article>').join('')+'</div>';
    if (!decide) return readDialog('判断、反例与适用边界',body,true);
    return formDialog('本人决定',body+field('decision','如何处理','defer',{choices:Object.entries(decisions)})+
      (d.provider==='local'?'':check('summaryOnly','主会话只写我的判断，所选回答仍可在分支里回查。',true))+
      field('reason','我的判断、边界与下一步','',{area:true,required:true}),async form=>{
        await save('decide',{...form,id:d.id,messageIds:checked(form,'turn')});
        const updated=find(d.id);
        ui.chatStage=updated.stage;
        ui.agents[d.stage]=updated.sessionId;
        navigate('conversation');
      },{wide:true,submit:'记录到主会话',text:'勾选这次决定参考的回答。其他意见和反例仍保留在原分支里。'});
  }
  function sessions() {
    const p=ctx.p;
    const html=p.sessions.slice().reverse().map(s=>'<article class="record session-record" data-query="'+
      e((s.name+' '+s.messages.map(m=>m.request+' '+m.response).join(' ')).toLowerCase())+'"><h3>'+e(s.name)+'</h3>'+
      row(tag(ctx.stageOf(s.stage).title)+tag(s.messages.length+' 条记录')+tag(time(s.createdAt))+(s.archivedAt?tag('已归档'):'')+
        small('打开会话','labOpenSession',s.id,'chat')+small(s.archivedAt?'恢复':'归档','labSessionToggle',s.id,'box'))+
      '<p class="detail">'+e(s.messages.at(-1)?.request?.slice(0,100)||'尚未提问')+'</p></article>').join('');
    readDialog('查找历史会话',field('history','搜索会话、问题和回答')+(html||none('还没有历史会话')),true);
    modal.querySelector('input').oninput=event=>{
      const q=event.target.value.toLowerCase().trim();
      for(const item of modal.querySelectorAll('.session-record')) item.hidden=!item.dataset.query.includes(q);
    };
  }
  const actions={
    labPlan:()=>plan(),labDiscussion:discuss,labDiscussions:()=>show('discussions'),
    labRestart:id=>plan({question:find(id).question,roles:find(id).branches.map(b=>b.role)}),
    labExecute:id=>confirm(find(id)),labDecide:id=>compare(find(id),true),labCompareBranches:id=>compare(find(id),false),
    labFollow:(id,branchId)=>formDialog('继续追问',field('question','问 '+find(id).branches.find(b=>b.id===branchId).name,'',{area:true,required:true}),
      async f=>{await confirm(find(id),branchId,f.question);return false;},{submit:'核对上下文'}),
    labExpertSource:(id,messageId)=>ctx.clips.showSource({kind:'branch',id,branchId:ui.drawer.branchId,messageId}),
    labForward:async(id,messageId)=>{
      const ref={kind:'branch',id,branchId:ui.drawer.branchId,messageId};
      const src=await read('source',{ref});
      const c=await save('clip',{ref,quote:src.text.slice(0,8000),start:0,version:src.version,type:'idea'});
      return plan({roles:['skeptic'],question:'请复核这条判断，给出适用条件和最小判别实验。',clipIds:[c.id]});
    },
    labBranchStudy:(id,branchId)=>ctx.innovation.design({question:find(id).branches.find(b=>b.id===branchId).messages.at(-1).finding}),
    labSessionHistory:sessions,
    labSessionToggle:async id=>{
      const s=ctx.p.sessions.find(x=>x.id===id);
      await save('archiveSession',{id,archived:!s.archivedAt});
      if (ui.agents[s.stage]===id) delete ui.agents[s.stage];
      sessions();
    },
    labOpenSession:async id=>{
      const s=ctx.p.sessions.find(x=>x.id===id);
      if (s.archivedAt) await save('archiveSession',{id,archived:false});
      ui.chatStage=s.stage;ui.agents[s.stage]=id;modal.close();navigate('conversation');
    },
    labResume:kind=>{
      if (kind==='discussion') {
        const d=list().find(x=>['interrupted','partial'].includes(x.status));
        if (d) return confirm(d);
      }
      const d=ctx.p.investigations?.find(x=>['interrupted','partial'].includes(x.status));
      if(d) return ctx.innovation.confirm(d);
    },
  };
  return { plan,history,panel,actions };
}
