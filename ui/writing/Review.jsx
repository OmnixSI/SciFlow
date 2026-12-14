import React,{useState} from 'react';
import {roles,labels,steps,states,cooperationModes,finalStates} from '../../src/writing/options.mjs';
import {sectionNames} from '../../src/flow.mjs';
import {ActionButton,Icon} from './ActionButton.jsx';
import {Changes} from './Document.jsx';
import {Proof} from './Materials.jsx';
import {Routes} from './Scope.jsx';

const actor=role=>roles[role]||'作者';
const delivery={manual:'待手动回填',sent:'已登记 · 等待回执',accepted:'已返回',invalid:'回执无效',unknown:'送达未知',cancelled:'已取消'};
const prettyTime=value=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});

export function Thread({run:r,go,filter,source}) {
  const local=r.mode==='local';
  return <div className="w-thread">
    <div className="w-row"><b>{local?'规则核对记录':'协作记录'}</b><span>{r.done} / 4 回执</span></div>
    <div className="w-flow" aria-label="独立判断、质询、答复和改写">
      <svg viewBox="0 0 300 105" aria-hidden="true" preserveAspectRatio="none">
        <path d="M150 0 C150 14 75 4 75 32 V40 C75 66 147 47 150 75 M150 0 C150 14 225 4 225 32 V40 C225 66 153 47 150 75 M150 75V105"/>
      </svg>
      {steps.map((step,i)=>{
        const m=r.messages.find(x=>x.step===step);
        return <a key={step} href={'#receipt-'+step} className={'w-flow-node n'+i+(m?' done':'')}
          onClick={e=>{e.preventDefault();const parent=document.getElementById('receipt-'+step);if(parent){parent.open=true;parent.scrollIntoView({block:'nearest'});}}}>
          <Icon name={m?'check':i===3?'pen':'clock'} size={14}/>{labels[step]}</a>;
      })}
    </div>
    {steps.map(step=>{
      const m=r.messages.find(x=>x.step===step);
      if (!m || (filter && m.from!==filter)) return null;
      const q=r.messages.find(x=>x.messageId===m.replyTo);
      return <details key={step} id={'receipt-'+step} className="w-receipt">
        <summary><Icon name={step==='challenge'?'review':step==='patch'?'pen':'check'}/>
          <b>{local?labels[step]:actor(m.from)+' → '+actor(m.to)}</b><small>{prettyTime(m.at)}</small></summary>
        {m.question && <blockquote>{m.question}</blockquote>}
        {q && <div className="w-hint">回复「{q.question}」</div>}
        <p>{m.summary}</p>
        {m.caution && <p className="w-alert">{m.caution}</p>}
        {m.limits.map((text,i)=><p className="w-hint" key={i}>{text}</p>)}
        <div className="w-row">{m.refs.map(id=><button className="w-inline" key={id} onClick={()=>source(id)}>{id}</button>)}
          <button className="w-inline" onClick={go}>定位原句<Icon name="arrow"/></button></div>
        <small>{m.model} · 第 {m.attempt} 次 · #{m.sequence}</small>
      </details>;
    })}
    {!local && <p className="w-hint">回执表明已收到响应。以上判断仍需对照原文和数据。</p>}
  </div>;
}

export function Tasks({runs,inspect,focusRun}) {
  return <div className="w-stack">
    <div className="w-caption"><b>本项目协作</b><span>{runs.length} 条记录</span></div>
    {runs.length===0 && <p className="w-hint">选中一句，开始一次范围明确的核对。回执、提案与决定会保留在这里。</p>}
    {runs.map(r=><button className={'w-task'+(r.runId===focusRun?' chosen':'')} key={r.runId} onClick={()=>inspect(r.runId,true)}>
      <div className="w-row"><b>{sectionNames[r.section]}</b><span className="w-badge">{states[r.status]}</span></div>
      <p>{r.quote||'空段起草'}</p><small>{prettyTime(r.createdAt)} · {r.done} / 4 回执 · {r.calls} 次调用</small>
    </button>)}
  </div>;
}

function Delivery({run,onSend,lock}) {
  const [answers,set]=useState({});
  return <div className="w-stack">
    {run.manual.map(q=><div key={q.requestId} className="w-stack">
      <b>{labels[q.step]} · 手动回填</b>
      <small>送达未知 · 将提示复制到选定的客户端，再粘贴其 JSON 回复。</small>
      <details><summary>查看提示</summary><pre>{q.prompt}</pre></details>
      <button className="w-secondary" onClick={()=>navigator.clipboard.writeText(q.prompt)}>复制本步提示</button>
      <textarea rows={4} value={answers[q.requestId]||''} placeholder="粘贴此请求的 JSON 回执"
        aria-label={labels[q.step]+'回执'} onChange={e=>set({...answers,[q.requestId]:e.target.value})}/>
      <button disabled={lock} className="w-primary" onClick={()=>onSend(q,answers[q.requestId])}>校验并回填</button>
    </div>)}
  </div>;
}

export function RunSummary({run:r,go,lock,operate,renew,execute,manual}) {
  const running=['running','pausing'].includes(r.status);
  const terminal=finalStates.includes(r.status);
  const retry=r.status==='failed';
  return <div className="w-status">
    <div className="w-row"><b>{states[r.status]}</b><button onClick={go} className="w-inline"><Icon name="pin"/>{sectionNames[r.section]}原句</button></div>
    <small>{cooperationModes[r.mode]} · {r.done} / 4 回执 {r.mode!=='local'?' · '+r.calls+' / '+r.budget.calls+' 次调用':''}</small>
    <div className="w-meter">{steps.map(k=><span key={k} className={r.messages.some(m=>m.step===k)?'is-done':''}/>)}</div>
    {r.reason && <p className="w-hint">{r.reason}</p>}
    {r.issue && !terminal && <p className="w-alert">{r.issue}</p>}
    <div className="w-actions">
      {running && <button className="w-secondary" disabled={r.status==='pausing'||lock} onClick={()=>operate('pause')}>暂停</button>}
      {!r.issue && (['authorized','paused','interrupted'].includes(r.status)||retry) &&
        <button className="w-primary" disabled={lock} data-resume onClick={()=>operate('resume',{retry})}>{retry?'仅重试失败项':'继续下一步'}</button>}
      {!terminal && !['review','deferred'].includes(r.status) &&
        <button className="w-secondary" disabled={lock} onClick={()=>operate('cancel')}>结束</button>}
      {!running && r.status!=='accepted' && <button className="w-inline" onClick={renew}>调整范围重核<Icon name="right"/></button>}
    </div>
    {r.manual.length>0 && <Delivery run={r} lock={lock} onSend={(q,text)=>execute(()=>manual(q,text))}/>}
    <details>
      <summary>本轮分工与调用记录</summary>
      <Routes routes={r.routes}/>
      <p>{r.instruction}</p>
      {r.prompts.map(x=><details key={x.step}><summary>下步 · {labels[x.step]}</summary><pre>{x.prompt}</pre></details>)}
      {r.requests.map(req=><p className="w-hint" key={req.requestId}>{labels[req.step]} · {req.model} · {delivery[req.state]}{req.error?' · '+req.error:''}</p>)}
      <small>已登记输入 {r.input} · 收到输出 {r.output}（估算）</small>
    </details>
  </div>;
}

export function Review({run:r,work,ready,decide,lock,viewEvidence,decision,note,updateNote}) {
  // Confirmations belong to the visible list of sources, never to a previous selection.
  const [adopted,adopt]=useState(false),[replace,confirm]=useState(false);
  const applicable=['review','deferred'].includes(r.status);
  if (!r.proposal) return null;
  const editing=applicable && !!note?.editing;
  const reason=note?.reason||'';
  const segments=note?.segments??r.proposal.ops.map(({text,refs})=>({text,refs}));
  const edit=editing=>{adopt(false);updateNote({editing,segments:undefined});};
  const set=segments=>{adopt(false);updateNote({segments});};
  const newRefs=r.materials.filter(x=>!x.adopted && (editing?segments.some(s=>s.refs.includes(x.id)):r.proposal.refs.includes(x.id)));
  const stop=r.issue || !ready || lock || (newRefs.length>0 && (!adopted || !reason.trim())) || (r.replaced.length>0&&!replace);
  const select=(action)=>decide(action,{reason,adopt:adopted,replaceLinks:replace,...(action==='edit'?{segments}:{})});
  return <div className="w-stack">
    <div className="w-caption"><b>{applicable?'建议修订':'本次提案'}</b><span className="w-diff-key"><del>删除</del> <ins>新增</ins></span></div>
    {r.issue && (applicable||r.status==='frozen') && <div className="w-conflict"><b>基准原句</b><p>{r.quote}</p><b>当前工作副本</b><p>{work.values[r.section]}</p><b>建议稿</b><p>{r.proposal.text}</p></div>}
    <Changes before={r.quote} after={editing?segments.map(x=>x.text).join(''):r.proposal.text}/>
    {!editing && r.quote===r.proposal.text && <small>原句保持不变，本次更新出处。</small>}
    {editing && <small>编辑内容在本项目页面内保留。切换项目或退出前，请完成判断或另存修改。</small>}
    {editing && segments.map((s,i)=><div key={i} className="w-op">
      <textarea data-op={i} aria-label={'编辑建议 '+(i+1)} rows={3} value={s.text} onChange={e=>set(segments.map((v,j)=>j===i?{...v,text:e.target.value}:v))}/>
      <div className="w-row">{r.materials.map(m=><label key={m.id} className="w-check"><input type="checkbox" checked={s.refs.includes(m.id)}
        onChange={e=>set(segments.map((v,j)=>j===i?{...v,refs:e.target.checked?[...v.refs,m.id]:v.refs.filter(id=>id!==m.id)}:v))}/>{m.id}</label>)}</div>
    </div>)}
    {applicable && <button className="w-inline" data-edit-proposal onClick={()=>edit(!editing)}><Icon name="pen"/>{editing?'取消改写':'编辑建议'}</button>}
    {r.materials.length>0 && <div className="w-refs">{r.materials.map(m=><button key={m.id} onClick={()=>viewEvidence(m.id)}>
      <span className="w-ref">{m.id}</span><span>{m.title}<small>{m.locator}</small></span><Icon name="right" size={14}/></button>)}</div>}
    {r.messages.find(m=>m.step==='challenge') && <div className="w-challenge"><b><Icon name="review"/>需留意的边界</b>
      <p>{r.messages.find(m=>m.step==='challenge').question}</p>
      <p>{r.messages.find(m=>m.step==='reply')?.summary}</p>
    </div>}
    {r.messages.some(m=>m.caution) && <div role="alert" className="w-alert">
      <b>回执中的判断需要复核</b>
      {[...new Set(r.messages.map(m=>m.caution).filter(Boolean))].map(x=><p key={x}>{x}</p>)}
    </div>}
    {decision && <small>{decision.actor} · {prettyTime(decision.at)}　{decision.reason}</small>}
    {applicable && <div className="w-stack w-decision">
      {!!newRefs.length && <label className="w-check"><input data-adopt type="checkbox" checked={adopted} onChange={e=>adopt(e.target.checked)}/>
        核对并采用新增依据 {newRefs.map(m=>m.id).join('、')}</label>}
      {!!r.replaced.length && <label className="w-check"><input type="checkbox" checked={replace} onChange={e=>confirm(e.target.checked)}/>
        以本轮依据替换选区的 {r.replaced.length} 处旧关联</label>}
      <textarea rows={2} value={reason} data-reason placeholder={newRefs.length?'填写采用理由，说明依据支持什么':'记录判断理由（可选）'} aria-label="判断理由" onChange={e=>updateNote({reason:e.target.value})}/>
      {work.dirty.length>0 && <small>新版本也将包括工作副本中的修改 · {work.dirty.map(k=>sectionNames[k]||k).join('、')}</small>}
      <button className="w-primary" data-accept disabled={!!stop} onClick={()=>select(editing?'edit':'accept')}>
        <Icon name="check"/>{editing?'改后接受':r.quote?'接受修订':'插入段落'}</button>
      <div className="w-two">
        <button className="w-secondary" disabled={lock || r.status==='deferred'} data-defer onClick={()=>select('defer')}>暂缓</button>
        <button className="w-secondary" disabled={lock} data-reject onClick={()=>select('reject')}>拒绝</button>
      </div>
    </div>}
  </div>;
}

export function Evidence({run,open}) {
  return <div className="w-stack">
    {run.materials.map((item,i)=><div id={'proof-'+item.id} key={item.id}>
      <Proof item={item} onOpen={()=>open(run.specs[i],item)}/></div>)}
    {run.differences.length>0 && <div className="w-arithmetic"><b>同列复算</b>
      {run.differences.map(v=><p key={v.key}>{v.label}　{v.formula}</p>)}</div>}
  </div>;
}
