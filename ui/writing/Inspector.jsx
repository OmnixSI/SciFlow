import React from 'react';
import {fields,sectionOf} from '../../src/writing/text.mjs';
import {sectionNames} from '../../src/flow.mjs';
import {roles,states,steps,labels} from '../../src/writing/options.mjs';
import {Icon,ActionButton} from './ActionButton.jsx';
import {Evidence,Review,RunSummary,Tasks,Thread} from './Review.jsx';
import {Scope} from './Scope.jsx';
import {Materials} from './Materials.jsx';
import {Changes} from './Document.jsx';

function Linked({project:p,section,open,refs,goLink,handle}) {
  const links=refs.filter(l=>l.section===section);
  const ids=sectionOf(p.draft,section)?.refs||[];
  const legacy=ids.filter(id=>!links.some(l=>p.clips.find(x=>x.id===l.clipId)?.ref?.id===id));
  return <div className="w-stack">
    <div className="w-caption"><b>{fields[section]} · 逐句依据</b><span>{links.length} 处</span></div>
    {links.map(l=>{
      const c=p.clips.find(x=>x.id===l.clipId);
      const live=l.state==='current';
      return <div className="w-proof" id={'cite-'+l.id} key={l.id}>
        <button className="w-quote-link" onClick={()=>goLink(l)}><span className="w-ref">{refs.indexOf(l)+1}</span>{l.quote}</button>
        <span>{c.title}</span><small>{c.locator} · {live?'当前版本':'需要重新核对'}</small>
        <div className="w-row">
          <button className="w-inline" onClick={()=>open({kind:'clip',id:l.clipId})}>查看原件</button>
          {!live && <button className="w-inline" onClick={()=>handle('labClipDetails',l.clipId)}>检查或解除关联</button>}
          <button className="w-inline" onClick={()=>handle(live?'labClipDetails':'labRelink',l.clipId)}>{live?'采用记录':'重新定位'}</button>
        </div>
      </div>;
    })}
    {!links.length && <p className="w-hint">本节尚未逐句关联。选中原句后，点击「关联」选择支持或限制这句话的材料。</p>}
    {!!legacy.length && <><div className="w-caption"><b>章节级来源</b><span>{legacy.length} 项</span></div>
      {legacy.map(id=>{
        const e=p.evidence.find(x=>x.id===id);
        const artifact=p.artifacts.find(x=>x.id===id);
        return <button key={id} className="w-legacy-ref" onClick={()=>e?open({kind:'card',id}):handle('inspect',id)}>
          <Icon name={e?'book':artifact?.stage==='figure'?'plot':'file'}/>
          <span>{e?.title||artifact?.body.title||id}<small>{e?.locator||'阶段成果 · '+id}</small></span><Icon name="right"/>
        </button>;
      })}
    </>}
  </div>;
}

function History({project:p,work,restore,lock,previous}) {
  return <div className="w-stack">
    <div className="w-caption"><b>版本记录</b><span>恢复将另存一版</span></div>
    {previous.map(item=><details key={item.baseDraftId}><summary>旧版暂存 · {item.savedAt?.slice(0,10)}</summary>
      {item.dirty.map(k=><div key={k}><b>{fields[k]}</b><pre>{item.values[k]}</pre></div>)}
      <small>原编辑窗口未提交的文字，可复制后与新版本合并。</small></details>)}
    {[p.draft,...[...p.draftHistory].reverse()].filter(Boolean).map((d,i)=>{
      const item=p.writingDecisions?.find(x=>x.newId===d.id);
      return <details key={d.id} className="w-history">
        <summary>第 {p.draftHistory.length+1-i} 版 · {i?new Date(d.at).toLocaleString('zh-CN'):'当前作者稿'}</summary>
        <b>{d.title}</b>
        {item && <small>{item.actor}　{item.reason||'本人修订'}</small>}
        {Object.keys(sectionNames).map(k=><div key={k}>
          <b>{fields[k]}</b><Changes before={work.values[k]} after={sectionOf(d,k)?.text||''}/></div>)}
        {i>0 && <button className="w-secondary" disabled={lock || work.dirty.length>0} onClick={()=>restore(d.id)}>恢复此版</button>}
      </details>;
    })}
    {work.dirty.length>0 && <p className="w-hint">先保存工作副本中的修改，再恢复历史稿。</p>}
  </div>;
}

function Welcome({project,selection,begin,section,pending,inspect,issues,handle,openSources}) {
  const selected=selection?.quote?.trim();
  const active=!!selected||selection?.blank;
  const reviews=project.comments.filter(c=>!c.closedAt && c.section===section);
  return <div className="w-stack">
    <div className="w-welcome"><div className="w-stamp"><Icon name="pen" size={21}/></div>
      <h3>{selected?'核对选中的文字':selection?.blank?'从空段起草':'从一句话开始'}</h3>
      {selected?<blockquote>{selection.quote}</blockquote>:<p>{selection?.blank?'选好材料，起草结果将在空段旁显示。':
        '在正文中选一句话，指定可用材料。先看核对结果和修改差异，再决定是否入稿。'}</p>}
      {active && <ActionButton kind="writing" data-begin className="w-primary" label={selected?'核对这句话':'据此起草'}
        onClick={()=>begin(selected?'check':'draft')}/>}
    </div>
    {pending.length>0 && <button className="w-next" onClick={()=>inspect(pending[0].runId,true)}>
      <Icon name="clock"/>有 {pending.length} 条协作待处理<Icon name="arrow"/></button>}
    <div className="w-caption"><b>本轮路线</b><span>四步</span></div>
    <div className="w-guide">{steps.map((k,i)=><div key={k}><span>0{i+1}</span>{labels[k]}<small>{i<2?'并行首轮':i===2?'回到原问题':'等你确认'}</small></div>)}</div>
    <button className="w-secondary" onClick={()=>openSources(section)}><Icon name="book"/>查看{sectionNames[section]}依据</button>
    {!!reviews.length && <div className="w-stack"><div className="w-caption"><b>审阅意见</b></div>
      {reviews.map(r=><div className="w-proof" key={r.id}><p>{r.text}</p>
        <button className="w-inline" disabled={!active} onClick={()=>begin(selected?'comment':'draft',{instruction:r.text.slice(0,1500),commentId:r.id})}>根据意见修改选句</button></div>)}</div>}
    {project.draft && <button className="w-inline" onClick={()=>handle('navigate','review')}>查看内审 · {issues.length} 条提示<Icon name="right"/></button>}
  </div>;
}

export function Inspector(props) {
  const {tab,select,close,section,selection,setup,plan,begin,project,refs,
    run:r,lock,pending,runs,inspect,execute,operate,renew,go,handle,filter,manual,decide,
    open,openSources,work,ready,previous,materials,update,research,note,updateNote}=props;
  const source=id=>{
    select('sources');
    requestAnimationFrame(()=>document.getElementById('proof-'+id)?.scrollIntoView({block:'nearest'}));
  };
  const body=React.useRef(null);
  React.useLayoutEffect(()=>{ if (body.current) body.current.scrollTop=0; },[plan?.planId]);
  const tabs=[['team','协作'],['sources','依据'],['patch','改动'],['tasks','任务']];
  const decision=project.writingDecisions?.findLast(d=>d.runId && d.runId===r?.runId);
  return <aside className="w-inspector" aria-label="写作检查器">
    <div className="w-inspector-tabs">
      {tabs.map(([key,label])=><button key={key} aria-pressed={tab===key} data-pane={key}
        onClick={()=>select(key)}>{label}{key==='tasks'&&!!pending.length&&<i>{pending.length}</i>}</button>)}
      <button className="w-icon" title="收起检查器" aria-label="收起检查器" onClick={close}><Icon name="close"/></button>
    </div>
    <div ref={body} className="w-inspector-body" key={tab+'-'+(r?.runId||'')}>
      {tab==='scope'?<Scope {...props} setup={setup} key={setup.token}/>:
        tab==='tasks'?<Tasks runs={runs} inspect={inspect} focusRun={r?.runId}/>:
        tab==='history'?<History {...{work,project,lock,previous}} restore={restoreId=>decide('restore',{restoreId})}/>:
        <>
          {r && <RunSummary {...{lock,operate,renew,execute,manual}} run={r} go={()=>go(r)}/>}
          {tab==='sources' && <div className="w-stack">
            {r && <Evidence run={r} open={open}/>}
            <Linked {...props}/>
            <details><summary>找材料 · 拖入段落</summary>
              <Materials {...{materials,project,research,open}} quote={selection?.quote}
                update={items=>{update(items);if (selection?.quote||selection?.blank) begin(selection.blank?'draft':'check',{materials:items});}}/>
            </details>
          </div>}
          {tab==='patch' && r?.proposal?<Review {...{work,ready,decide,lock,decision,note,updateNote}} run={r}
            key={r.proposal.id} viewEvidence={source}/>:tab==='patch' && !r?<History {...{work,project,lock,previous}} restore={restoreId=>decide('restore',{restoreId})}/>:null}
          {r && tab==='team' && r.proposal && <ActionButton kind="writing" label="查看改动" className="w-primary"
            onClick={()=>select('patch')}>查看改动 · {states[r.status]}</ActionButton>}
          {r && (tab==='team'||(tab==='patch'&&!r.proposal)) && <>
            {filter && <div className="w-row">只看{roles[filter]}<button className="w-inline" onClick={()=>props.byRole('')}>显示全部</button></div>}
            <Thread run={r} go={()=>go(r)} source={source} filter={filter}/>
          </>}
          {tab==='team' && !r && <Welcome {...props}/>}
        </>}
    </div>
  </aside>;
}
