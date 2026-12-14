import React,{useState} from 'react';
import {providerNames} from '../../src/flow.mjs';
import {roles,labels,modelProviders,cooperationModes,intents} from '../../src/writing/options.mjs';
import {ActionButton,Icon} from './ActionButton.jsx';
import {Candidates,Materials,Proof} from './Materials.jsx';

export function Routes({routes}) {
  return <div className="w-routes">{Object.entries(roles).map(([k,label])=><div key={k}>
    <Icon name={k==='writer'?'pen':k==='challenge'?'review':'book'}/>
    <span>{label}</span><strong>{routes[k].label}<small>{routes[k].endpoint}</small></strong>
  </div>)}</div>;
}

export function Scope({setup,config,project,research,open,lock,execute,selection,plan,back,setPlan,choose,materials,update,settings}) {
  const [mode,modeChange]=useState(setup.mode||config.mode);
  const [provider,select]=useState(project.provider==='local'?(project.inference?'loopback':'codex'):project.provider);
  const [intent,goal]=useState(setup.intent);
  const [instruction,input]=useState(setup.instruction||'');
  const [continuous,toggle]=useState(config.continuous);
  const [budget,limit]=useState({calls:config.calls,minutes:config.minutes,input:config.input,output:config.output});
  const [cross,allow]=useState(false);
  if (plan) return <div className="w-stack">
    <div className="w-row"><button data-back-plan onClick={()=>{allow(false);setPlan(null);}} className="w-inline"><Icon name="back"/>调整范围</button>
      <span className="w-badge">{cooperationModes[plan.mode]}</span></div>
    <h3>{intents[intent]}</h3>
    <blockquote>{plan.selection||'在此空段起草'}</blockquote>
    {plan.instruction && <p>{plan.instruction}</p>}
    <div className="w-caption"><b>本轮收件人</b></div><Routes routes={plan.routes}/>
    <p className="w-hint">{plan.mode==='local'?'仅在本机按规则检查，不调用模型。':plan.mode==='manual'?'请自行交接。每一步需回填，不会自动送达。':
      plan.mode==='model'?'同一个模型承担不同职责。两路首答隔离，不代表独立模型验证。':'各角色按指定服务接收相同的选区与材料，后续转交问题、摘要、来源编号和边界。'}</p>
    <div className="w-caption"><b>授权材料 · {plan.materials.length}</b><span>{plan.characters.toLocaleString()} / 24,000 字符</span></div>
    {plan.materials.map(m=><Proof key={m.id} item={m} onOpen={()=>open(materials[Number(m.id.slice(1))-1],m)}/>)}
    {!!plan.differences.length && <div className="w-arithmetic"><b>本机复算 · 同列相减</b>{plan.differences.map(x=>
      <p key={x.key}>{x.label}　{x.formula}</p>)}</div>}
    {plan.mode!=='local' && <>
      <p>本轮最多 {plan.budget.calls} 次调用，{plan.budget.minutes} 分钟。输入、输出估算上限分别为 {plan.budget.input} 和 {plan.budget.output} token。</p>
      {plan.prompts.map(x=><details key={x.step}><summary>预览{labels[x.step]}的提示</summary><pre>{x.text}</pre></details>)}
      <p className="w-hint">首轮彼此隔离。质询只转给核对者，答复回到质询方。写作角色读取两份判断、问题和答复。不会附加其他段落、会话、文件名或路径。</p>
    </>}
    {plan.mode==='cross' && <label className="w-check"><input type="checkbox" checked={cross} onChange={e=>allow(e.target.checked)}/>允许上述服务互转本轮摘要和摘录</label>}
    <button className="w-primary" data-authorize disabled={lock || (plan.mode==='cross'&&!cross)}
      onClick={()=>execute(()=>choose(cross))}><Icon name="check"/>{plan.mode==='local'?'确认范围并核对':plan.mode==='manual'?'生成交接请求':
        plan.continuous?'授权并开始协作':'确认首轮并执行'}</button>
  </div>;
  const local=intent==='link'||mode==='local';
  return <div className="w-stack">
    <div className="w-row"><button className="w-inline" onClick={back}><Icon name="back"/>返回</button><span className="w-badge">范围确认</span></div>
    <blockquote>{selection?.quote||'空白段落'}</blockquote>
    <label>写作目标<select value={intent} disabled={!selection?.quote} onChange={e=>goal(e.target.value)}>
      {Object.entries(intents).filter(([k])=>!selection?.quote?k==='draft':k!=='draft').map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
    {(intent==='comment'||(intent==='draft' && setup.commentId)) && <small>导师意见将随要求一并提供，可在此删减或改写。不会自动回复或关闭意见。</small>}
    <textarea rows={2} maxLength={1500} aria-label="本轮要求" placeholder="可补充具体要求，例如保留反例、限定比较范围"
      value={instruction} onChange={e=>input(e.target.value)}/>
    <div className="w-caption"><b>选择材料</b><span>{materials.length} / 10</span></div>
    <Materials {...{materials,update,project,research,open}} quote={selection?.quote} initial={setup.tab}/>
    <Candidates {...{materials,update,project}}/>
    <div className="w-caption"><b>协作方式</b><button className="w-inline" onClick={settings}>设置<Icon name="settings"/></button></div>
    <div className="w-two">
      <select aria-label="协作方式" value={intent==='link'?'local':mode} onChange={e=>modeChange(e.target.value)} disabled={intent==='link'}>
        {Object.entries(cooperationModes).map(([k,v])=><option key={k} value={k} disabled={k==='cross'&&!config.allowCross}>{v}</option>)}</select>
      {!local && mode==='model'?<select aria-label="本轮模型" value={provider} onChange={e=>select(e.target.value)}>
        {modelProviders.map(k=><option key={k} value={k}>{providerNames[k]}</option>)}</select>:<small>{local?'不调用模型':mode==='manual'?'由作者回填':'按角色设置'}</small>}
    </div>
    {local && <p className="w-hint">{intent==='link'?'保留原句，核对后关联出处。':'规则生成逐字摘录或数据陈述，语义与主张强度由作者复核。'}</p>}
    {!local && mode!=='manual' && <details><summary>预算 · {budget.calls} 次 / {budget.minutes} 分钟</summary>
      <div className="w-two">{[['calls','调用次数'],['minutes','分钟上限'],['input','输入估算'],['output','输出估算']].map(([k,title])=>
        <label key={k}>{title}<input type="number" value={budget[k]||''} onChange={e=>limit({...budget,[k]:Number(e.target.value)})}/></label>)}</div>
      <small>按 UTF-8 字节保守估算 token。CLI 等执行器无法预限制输出时，接收后核算，以服务商账单为准。</small></details>}
    {mode!=='manual' && <label className="w-check"><input type="checkbox" data-auto-round disabled={!config.allowAuto} checked={continuous && config.allowAuto}
      onChange={e=>toggle(e.target.checked)}/>本轮自动交接，至作者判断时停止</label>}
    <ActionButton kind="writing" className="w-primary" data-plan disabled={lock||!materials.length} label="预览授权范围"
      onClick={()=>execute(()=>setup.plan({intent,instruction,commentId:setup.commentId,materials,mode,provider,budget,continuous:continuous&&config.allowAuto&&mode!=='manual'}))}/>
  </div>;
}
