import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {sectionNames} from '../../src/flow.mjs';
import {fields,fieldText,inputChanges,locateQuote,paragraphRanges} from '../../src/writing/text.mjs';
import {finalStates,roles,states} from '../../src/writing/options.mjs';
import {Icon,ActionButton} from './ActionButton.jsx';
import {Document} from './Document.jsx';
import {dataType} from './Materials.jsx';
import {Inspector} from './Inspector.jsx';
import {useWorking,version,writing} from './useWorking.jsx';

const fresh=()=>crypto.randomUUID();
const stamp=run=>({runId:run.runId,generation:run.generation});
const syncText={saved:'已暂存',error:'暂存失败',loading:'正在读取',dirty:'待暂存',saving:'暂存中'};
const stopEvent=e=>e.preventDefault();

function Outline({project:p,refs,work,section,close,jump,inspect,pending,run,byRole,mode}) {
  const data=run?.materials?.some(m=>!!m.data);
  return <aside className="w-outline" aria-label="论文大纲">
    <div className="w-project"><Icon name="folder" size={19}/><span title={p.name}>{p.name}</span>
      <button className="w-icon" aria-label="收起大纲" onClick={close}><Icon name="fold"/></button></div>
    <div className="w-caption"><b>稿件大纲</b><span>{mode==='preview'?'净稿':'工作副本'}</span></div>
    {Object.entries({...sectionNames,conclusion:'结论'}).map(([k,label],i)=>{
      const items=pending.filter(r=>r.section===k);
      const citations=refs.filter(l=>l.section===k);
      const issue=citations.some(l=>l.state!=='current');
      return <div key={k} className="w-outline-item">
        <button aria-current={section===k?'location':undefined} onClick={()=>jump(k)} data-outline={k}>
          <span>0{i+1}</span><b>{label}</b>
          {issue?<strong className="w-pending" title="引用需要复核">!</strong>:items.length?<i>{items.length}</i>:
            !work.values[k].trim()?<small>待写</small>:citations.length?<Icon name="link" size={14}/>:null}
        </button>
        {section===k && items.slice(0,3).map(r=><button key={r.runId} className="w-child" onClick={()=>inspect(r.runId,true)}>
          <Icon name="branch" size={13}/><span title={r.quote}>{r.quote||'空段起草'}</span><small>{states[r.status]}</small>
        </button>)}
      </div>;
    })}
    <div className="w-outline-rule"/>
    <div className="w-caption"><b>{run?.mode==='local'?'核对步骤':'本轮角色'}</b><span>{run?.mode==='local'?'规则':'按职责'}</span></div>
    {Object.entries(roles).map(([role,name])=><button key={role} className={'w-person '+(role==='writer'?'author':role)} onClick={()=>byRole(role)}>
      <span><Icon name={role==='writer'?'pen':role==='check'?'book':'review'}/></span>
      <div><b>{role==='check'?(data?'数值复核':'原文核对'):name}</b>
        <small>{run?.routes?.[role]?.label || (role==='check'?'摘录与数据':role==='challenge'?'反例与边界':'组织修改')}</small>
      </div>{run?.messages.some(m=>m.from===role)?<Icon name="check" size={14}/>:<Icon name="right" size={13}/>}
    </button>)}
    <div className="w-tail"><button className="w-inline" data-do="navigate" data-id="writing"><Icon name="layers"/>阶段工具</button>
      <button className="w-inline" data-do="navigate" data-id="review"><Icon name="review"/>内审</button></div>
  </aside>;
}

export function Workspace({project:p,ctx,settings,visible,job,target,research}) {
  const projectId=p.id;
  const [notice,say]=useState(null),[rebind,confirmInputs]=useState(null);
  const report=useCallback(e=>say({error:true,text:e.message||'协作暂时不可用。'}),[]);
  const working=useWorking({project:p,visible,ctx,report});
  const {sheet,change,sync,canSubmit,external,load,flush}=working;
  const work=sheet?.work;
  const [context,setContext]=useState(null),[dismissed,dismiss]=useState(false);
  const [selection,setSelection]=useState(null), [section,setSection]=useState('introduction');
  const [tab,pane]=useState('team'),[setup,configure]=useState(null),[plan,setPlan]=useState(null);
  const [materials,rows]=useState([]),[filter,by]=useState('');
  const [committing,holdInput]=useState(false);
  // Returned proposals live in the journal. Keep unsubmitted author edits
  // private to this project view while the author visits a source or task.
  const [notes,setNotes]=useState(()=>new Map());
  const [runs,list]=useState([]),[run,show]=useState(null),[busy,waiting]=useState(false);
  const [mode,setMode]=useState('markup'),[focus,focusMode]=useState(settings.display.focus);
  const [inspector,toggle]=useState(null),[outline,toc]=useState(null);
  const [small,compact]=useState(false),[tiny,mini]=useState(false);
  const outer=useRef(null), view=useRef(null),editors=useRef({}), sent=useRef(null),current=useRef(null);
  const picked=useRef(null),serial=useRef(0),lastTarget=useRef(null),pendingAction=useRef(false);
  const register=useCallback((key,api)=>{editors.current[key]=api;},[]);
  const refs=research.links;
  const pending=runs.filter(r=>!finalStates.includes(r.status));
  const locked=busy || !!job;
  const ask=(op,args={})=>writing(op,{...args,projectId});
  const proposalId=run?.proposal?.id;
  const note=notes.get(proposalId);
  const updateNote=changes=>setNotes(previous=>{
    const next=new Map(previous);
    if (changes) next.set(proposalId,{...previous.get(proposalId),...changes});
    else next.delete(proposalId);
    return next;
  });
  useEffect(()=>{focusMode(settings.display.focus);},[settings.display.focus]);
  useEffect(()=>{if (sheet) list(sheet.runs);},[sheet?.runs]);
  useLayoutEffect(()=>{
    const box=outer.current;
    if (!visible || !box) return;
    const observe=new ResizeObserver(([entry])=>{
      const width=entry.contentRect.width;
      if (width) {compact(width<1060);mini(width<800);}
    });
    observe.observe(box);
    return ()=>observe.disconnect();
  },[visible,!!work]);
  const showOutline=outline??(!small && !focus);
  const showInspector=inspector??(!tiny && !focus);
  const openInspector=()=>{toggle(true);if (small) toc(null);};
  const clearRun=()=>{serial.current++;picked.current=null;show(null);by('');};
  const select=next=>{
    pane(next);
    if (next!=='scope') {configure(null);setPlan(null);}
    openInspector();
  };
  const handleSelect=range=>{
    if (current.current?.jumping) return;
    setSection(range.section);
    setSelection(range);
    if (range.quote && range.quote!==run?.quote && !['running','pausing'].includes(run?.status)) clearRun();
    if (range.quote && tab==='scope' && range.quote!==setup?.selection.quote) {pane('team');configure(null);setPlan(null);}
  };
  const execute=async fn=>{
    if (pendingAction.current) return;
    pendingAction.current=true;
    waiting(true);
    say(null);
    try {return await fn();}
    catch (error) {report(error);}
    finally {pendingAction.current=false;waiting(false);}
  };
  const jump=(key,range,focusEditor=false)=>{
    const section=view.current?.querySelector('[data-section="'+key+'"]');
    if (!section) return;
    if (small) toc(null);
    setSection(key);
    if (range) {
      const valid=work.values[key].slice(range.start,range.end)===range.quote;
      if (valid) {
        current.current.jumping=true;
        editors.current[key]?.select(range.start,range.end,focusEditor);
        current.current.jumping=false;
        setSelection({section:key,start:range.start,end:range.end,quote:range.quote,blank:!range.quote});
      } else setSelection(null);
    } else setSelection(null);
    if (range && section.offsetHeight>view.current.clientHeight*.65) return;
    section.scrollIntoView({block:'center'});
  };
  const go=task=>jump(task.section,task.location||task);
  const goLink=l=>{
    const start=locateQuote(fieldText(p.draft,l.section),work.values[l.section],l);
    if (start<0) {say({error:true,text:'原句已改变。原始关联仍保留，请重新定位。'});jump(l.section);return;}
    jump(l.section,{start,end:start+l.quote.length,quote:l.quote});
  };
  const openSources=k=>{
    if (section!==k) jump(k);
    clearRun();select('sources');
  };
  const onCite=id=>{
    const link=refs.find(l=>l.id===id);
    if (!link) return;
    clearRun();goLink(link);select('sources');
    requestAnimationFrame(()=>document.getElementById('cite-'+id)?.scrollIntoView({block:'center'}));
  };
  const inspect=async (runId,navigate=false)=>{
    const ticket=++serial.current;
    picked.current=runId;
    try {
      const result=await ask('inspect',{runId});
      if (ticket!==serial.current) return;
      show(result);
      list(old=>old.map(x=>x.runId===result.runId?result:x));
      if (navigate) {
        by('');go(result);select(result.proposal?'patch':'team');
      }
    } catch(error) {if (ticket===serial.current) report(error);}
  };
  const refresh=async event=>{
    if (event.projectId!==projectId || event.type==='focus') return;
    const snapshot=await ask('snapshot');
    list(snapshot);
    if (event.runId!==picked.current) return;
    await inspect(event.runId);
    if (event.type==='review.required' && event.runId===picked.current && !view.current?.contains(document.activeElement)) {
      pane(active=>active==='team'?'patch':active);
    }
  };
  current.current={...current.current,onSelect:handleSelect,onCite,refresh,inspect};
  useEffect(()=>window.sciflow.onWriting(e=>current.current.refresh(e).catch(report)),[report]);
  useEffect(()=>{
    if (!visible || !work) return;
    if (target && lastTarget.current!==target) {
      lastTarget.current=target;
      if (target.runId) inspect(target.runId,true);
      else if (target.section && Object.hasOwn(sectionNames,target.section)) {
        const comment=p.comments.find(x=>x.id===target.commentId);
        const next=target.section;
        const retain=selection?.quote && selection.section===next && work.values[next].slice(selection.start,selection.end)===selection.quote;
        clearRun();jump(next,retain?selection:null);select('team');
        rows(target.material?[target.material]:[]);
        setContext(comment?{type:'comment',section:next,id:comment.id,text:comment.text}:target.material?{type:'material',section:next}:null);
        say(null);
      }
    } else if (!picked.current && !lastTarget.current && sheet.runs.length) {
      const next=sheet.runs.find(r=>!finalStates.includes(r.status));
      if (next) inspect(next.runId,true);
    }
  },[visible,target,work?.baseDraftId]);

  const update=items=>{
    if (items.length>10) return report(new Error('一个任务最多选择 10 条材料。'));
    rows(items);
    setPlan(null);
  };
  const begin=(intent,props={})=>{
    const anchor=props.selection||selection;
    if (!anchor?.quote && !anchor?.blank) {report(new Error('请先选择一句文字，或把光标移入空段。'));return;}
    clearRun();
    setPlan(null);
    if (props.materials) rows(props.materials);
    say(null);
    setMode('markup');
    const comment=context?.type==='comment' && context.section===anchor.section;
    const instruction=comment && intent!=='link' ? context.text : '';
    configure({token:fresh(),intent:anchor.blank?'draft':instruction?'comment':intent,instruction,commentId:comment?context.id:undefined,...props,selection:anchor,
      tab:props.tab||(materials[0]?.kind==='clip'?'clips':anchor.section==='results'?'data':'cards')});
    select('scope');
  };
  const example=p.writingExample?.selection;
  const practice=()=>{
    const {section,quote,intent,materials,instruction}=example;
    const start=work.values[section].indexOf(quote);
    if (start<0 || start!==work.values[section].lastIndexOf(quote)) return report(new Error('原句已修改，请在稿件中手动选句。'));
    const anchor={section,quote,start,end:start+quote.length};
    jump(section,anchor);
    begin(intent,{selection:anchor,mode:'local',materials,instruction});
    dismiss(true);
  };
  const preview=async options=>{
    const work=await flush();
    const chosen=await ask('plan',{...version(work),...setup.selection,...options});
    setPlan(chosen);
  };
  const choose=async cross=>{
    await flush();
    const result=await ask('authorize',{planId:plan.planId,scopeHash:plan.scopeHash,cross,confirm:true});
    picked.current=result.runId;
    select('team');
    list(await ask('snapshot'));
    await inspect(result.runId);
  };
  const handle=(...args)=>ctx.handle(...args).catch(report);
  const open=(spec,item)=>{
    if (!spec) return;
    if (spec.kind==='clip') return handle('labJump',spec.id);
    if (spec.kind==='card') return handle('labSource',spec.id);
    const id=spec.kind==='point'?p.artifacts.find(a=>a.id===spec.id)?.body.figure.dataId:spec.id;
    return handle('labTable',id,String(item?.data.row || spec.row || 1));
  };
  const renew=()=>{
    const now=run.location || (selection?.quote && selection.section===run.section?selection:null);
    if (!now) return report(new Error('请在正文中重新选择需要核对的位置。'));
    const permitted=run.specs.filter(s=>s.kind!=='clip'||!['stale','withdrawn'].includes(research.clips[s.id]));
    setSelection(now);
    begin(run.intent,{mode:run.mode,materials:permitted,selection:now,instruction:run.instruction,commentId:run.commentId});
  };
  const decide=(action,options={})=>execute(async()=>{
    const live=await flush();
    if (['save','restore','accept','edit'].includes(action)) {
      const original=action==='restore'?p.draftHistory.find(x=>x.id===options.restoreId):p.draft;
      const {confirmation}=inputChanges(p,original);
      if (confirmation && !options.updateInputs) {
        confirmInputs({action,options,confirmation,workRev:live.workRev});
        return;
      }
      if (options.updateInputs && (live.workRev!==rebind?.workRev || JSON.stringify(confirmation)!==JSON.stringify(options.updateInputs))) {
        confirmInputs(null);
        throw new Error('版本或工作副本已变化，请重新核对。');
      }
    }
    confirmInputs(null);
    const proposal=action!=='save' && action!=='restore';
    const args={...version(live),action,...options,...(proposal?{...stamp(run),proposalId:run.proposal.id}:{})};
    const fingerprint=JSON.stringify(args);
    const decisionId=sent.current?.fingerprint===fingerprint?sent.current.decisionId:fresh();
    sent.current={fingerprint,decisionId};
    holdInput(true);
    try {
      const result=await ask('decide',{...args,decisionId});
      sent.current=null;
      if (proposal && action!=='defer') updateNote(null);
      if (result.newId) {
        clearRun();
        setSelection(null);
        rows([]);
        setContext(null);
        setPlan(null);
        configure(null);
        pane('sources');
        await load(true);
        say({text:action==='restore'?'已恢复为新版本，引用按当前材料重新核对。':'已生成新版本，请按当前稿件重新内审。'});
      } else {
        await inspect(run.runId);
        say({text:action==='reject'?'已拒绝，原稿保持不变。':'已暂缓，可从任务记录继续。'});
      }
    } finally { holdInput(false); }
  });
  const operate=(op,data={})=>execute(async()=>{
    await flush();
    await ask(op,{...stamp(run),...data});
    await inspect(run.runId);
  });
  const manual=async(q,text)=>{
    let response;
    try {response=JSON.parse(text);}catch {throw new Error('请粘贴有效的 JSON 回执。');}
    await ask('manual',{...stamp(run),scopeHash:run.scopeHash,requestId:q.requestId,response});
    await inspect(run.runId);
  };
  const byRole=role=>{
    by(role);select('team');
    if (!run && runs[0]) inspect(runs[0].runId);
  };
  const drop=(k,e)=>{
    if (!e.dataTransfer.types.includes(dataType)) return;
    e.preventDefault();
    let spec;
    try {spec=JSON.parse(e.dataTransfer.getData(dataType));} catch {return;}
    if (!spec || !['clip','card'].includes(spec.kind) || typeof spec.id!=='string') return;
    const block=paragraphRanges(work.values[k]).find(b=>b.text)||{start:0,end:0,text:''};
    const range=selection?.section===k && selection.quote?selection:
      {section:k,start:block.start,end:block.end,quote:block.text,blank:!block.text};
    setSelection(range);setSection(k);
    const items=materials.some(x=>x.id===spec.id)?materials:[...materials,spec];
    begin(range.blank?'draft':'check',{selection:range,materials:items});
  };
  const close=()=>toggle(false);
  useEffect(()=>{
    const key=e=>{
      if (!visible || e.isComposing || ctx.modal.open) return;
      if (e.key==='Escape' && !e.defaultPrevented) {
        if (small && outline) toc(null);
        else if (showInspector) close();
        else if (focus) focusMode(false);
        else return;
        e.preventDefault();
      }
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s') {e.preventDefault();flush().catch(report);}
    };
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[visible,outline,showInspector,focus,flush,ctx,report,small]);
  if (!work) return visible?<div className="w-loading">{notice?.text||'正在恢复稿件…'}</div>:null;
  const config=settings.writing;
  const saveReady=!locked && canSubmit && !!p.selected.figure;
  const selected=selection?.quote?.trim();
  const active=!!selected || selection?.blank;
  const previewMode=mode==='preview';
  const reviewing=run?.proposal && selection?.quote===run.quote && selection?.section===run.section && tab==='patch' && showInspector;
  const marks=[];
  const anchor=setup?.selection || run?.location || selection;
  if (anchor && !previewMode && anchor.end<=work.values[anchor.section].length) {
    const proposed=note?.editing && note.segments ? note.segments.map(s=>s.text).join('') : run?.proposal?.text;
    if (run?.proposal && ['review','deferred'].includes(run.status) && !run.issue && proposed!==anchor.quote) {
      marks.push({...anchor,type:'deleted',insert:proposed});
    } else if (anchor.quote) marks.push({...anchor,type:run?.issue?'dispute':'selection'});
  }
  const count=Object.values(work.values).join('').replace(/\s/g,'').length;
  const dirty=work.dirty.length>0 || ['dirty','saving'].includes(sync);
  const revision=p.draftHistory.length+(p.draft?1:0);
  const sectionEditor=editors.current[section];
  const onSelect=range=>current.current.onSelect(range);
  const displayOutline=showOutline && (!small || outline===true);
  const displayInspector=showInspector && (!tiny || inspector===true);
  return <div className="writer" hidden={!visible} ref={outer} data-focused={focus}
    data-left={displayOutline} data-right={displayInspector} data-small={small} data-tiny={tiny}
    style={{'--write-size':settings.display.textSize+'px','--write-leading':settings.display.lineHeight}}>
    <header className="w-bar">
      <div className="w-group">
        <button className="w-icon" aria-label="切换大纲" title="切换大纲" aria-pressed={displayOutline}
          onClick={()=>{toc(!displayOutline);if(small) toggle(null);}}><Icon name="lines" size={18}/></button>
        <b>写作</b><span className="w-badge">{p.draft?'第 '+revision+' 版':'未提交'}</span>
        <span className="w-save-state" role="status" data-sync={sync}>{sync==='saved' && !dirty?'与作者稿同步':syncText[sync]}</span>
      </div>
      <div className="w-group w-mode">
        <button className="w-icon w-history-btn" aria-label="撤销输入" disabled={previewMode} onClick={()=>sectionEditor?.undo()} title="撤销输入"><Icon name="undo"/></button>
        <button className="w-icon w-history-btn" aria-label="重做输入" disabled={previewMode} onClick={()=>sectionEditor?.redo()} title="重做输入"><Icon name="redo"/></button>
        <div className="w-segments">{[['markup','修订'],['preview','净稿预览']].map(([key,title])=>
          <button key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}>{title}</button>)}</div>
      </div>
      <div className="w-group">
        <button className="w-icon" aria-label="专注模式" title="专注模式" aria-pressed={focus}
          onClick={()=>{focusMode(!focus);toggle(null);toc(null);}}><Icon name="expand"/></button>
        <button className="w-icon" aria-label="版本记录" title="版本记录" onClick={()=>select('history')}><Icon name="clock"/></button>
        <button className="w-secondary w-save" title={p.selected.figure?'将工作副本保存为作者稿':'正式提交前需要采用图件'}
          aria-label="保存新版本" disabled={!saveReady||!dirty} data-save-version onClick={()=>decide('save')}><Icon name="save"/><span>保存新版本</span></button>
        <button className="w-primary w-export" data-do="exportReview" disabled={locked||dirty||!p.draft||p.draft.stale}
          title={dirty?'请先保存新版本':'从最新作者稿导出 Word 与汇报材料'} aria-label="导出 Word 与汇报材料">
          <Icon name="download"/><span>导出</span></button>
        <button className="w-icon" title="切换检查器" aria-label="切换检查器" aria-pressed={displayInspector}
          onClick={()=>displayInspector?close():openInspector()}><Icon name="dock" size={18}/></button>
      </div>
    </header>
    {displayOutline && <Outline {...{project:p,refs,section,work,jump,inspect,pending,run,byRole,mode}} close={()=>toc(false)}/>}
    <div className="w-desk">
      {!dismissed && example && !runs.length && !selection?.quote && !target && (!dirty || !p.draft) &&
        <div className="w-notice w-origin">
          <button className="w-inline" onClick={practice} data-practice><Icon name="pen"/>试着核对一句</button>
          <span title={p.writingExample.goal}>{p.writingExample.goal}</span>
          <button className="w-icon" aria-label="收起练习提示" onClick={()=>dismiss(true)}><Icon name="close"/></button>
        </div>}
      {target?.from && target.from!=='manuscript' && <div className="w-notice w-origin">
        <button className="w-inline" data-do="returnFromWriter"><Icon name="back"/>返回原位置</button>
        {context && <><span title={context.text}>{context.type==='comment'?'导师意见 · '+context.text:'已带入材料，在'+fields[context.section]+'中选句即可核对。'}</span>
          <button className="w-icon" onClick={()=>{rows([]);setContext(null);setPlan(null);}} aria-label="清除带入内容"><Icon name="close"/></button></>}
      </div>}
      {external && <div className="w-alert">作者稿在另一窗口更新。请先复制未暂存的修改，再打开最新副本。
        <button className="w-inline" onClick={()=>execute(()=>load(true))}>打开最新稿</button></div>}
      {rebind && <div role="alert" className="w-alert w-inputs">
        <b>核对新的上游版本</b>
        <span>{rebind.confirmation.inputs.map(id=>p.artifacts.find(a=>a.id===id)?.body.title||'未选择').join(' · ')}</span>
        {rebind.confirmation.changes.map(x=><span key={x.key}>{fields[x.key]}　{x.from.join('、')||'未引用'} → {x.to.join('、')||'移除旧引用'}</span>)}
        <button className="w-inline" onClick={()=>confirmInputs(null)}>取消</button>
        <button className="w-primary" data-rebind disabled={locked} onClick={()=>decide(rebind.action,{...rebind.options,updateInputs:rebind.confirmation})}>已核对并更新引用</button>
      </div>}
      {sheet.warning && <div className="w-alert">{sheet.warning}</div>}
      {work.over.length>0 && <div role="alert" className="w-alert">{work.over.map(k=>fields[k]).join('、')}超出长度上限。修改仍会暂存，请缩短后再提交。</div>}
      {!p.selected.figure && <div className="w-notice"><Icon name="info"/>可以先写工作副本，正式提交与导出需要采用图件。
        <button className="w-inline" data-do="navigate" data-id="figure">去出图</button></div>}
      {p.draft?.stale && <div className="w-alert">上游成果已变化。请复核图件、原稿及相关依据。</div>}
      {notice && <div role={notice.error?'alert':'status'} className={notice.error?'w-alert':'w-notice'}>
        {notice.text}<button className="w-icon" aria-label="关闭提示" onClick={()=>say(null)}><Icon name="close"/></button></div>}
      <div className="w-reader" ref={view} inert={committing} aria-busy={committing}>
        <Document key={work.baseDraftId} {...{project:p,working,section,mode,marks,items:pending,refs,register,onSelect,
          onCite:id=>current.current.onCite(id),go:k=>inspect(pending.find(r=>r.section===k).runId,true),token:work.baseDraftId,openSources,drop}}/>
      </div>
      {active && !reviewing && !previewMode && <div className="w-selection-bar" onMouseDown={stopEvent} role="group" aria-label="选句工具">
        {selected?<><button data-intent="check" onClick={()=>begin('check')}><Icon name="review"/>核对</button>
          <button data-intent="rewrite" onClick={()=>begin('rewrite')}><Icon name="pen"/>改写</button>
          <button data-intent="link" onClick={()=>begin('link')}><Icon name="link"/>关联</button>
          <button data-intent="team" onClick={()=>begin('check',{mode:config.mode==='local'?'model':config.mode})}><Icon name="branch"/>交给专家</button>
        </>:<button data-intent="draft" onClick={()=>begin('draft')}><Icon name="pen"/>据此起草</button>}
      </div>}
      <footer className="w-footer">
        <span>{selected?'已选 '+selection.quote.length+' 字':count.toLocaleString()+' 字'} · {refs.length} 处逐句依据</span>
        <ActionButton kind="writing" className="w-writing-task" disabled={!!job}
          onClick={()=>active?begin(selected?'check':'draft'):openSources(section)}/>
      </footer>
    </div>
    {displayInspector && <Inspector {...{project:p,work,section,tab,select,close,plan,setPlan,run,runs,inspect,execute,materials,update,
      note,updateNote,decide,ready:saveReady,lock:busy||!!job&&!['running','pausing'].includes(run?.status),
      selection:setup?.selection||selection,setup:setup && {...setup,plan:preview},config,choose,report,research,begin,pending,
      refs,go,goLink,manual,open,openSources,operate,renew,handle,byRole,filter,previous:sheet.previous,issues:sheet.issues,
      back:()=>select('team'),settings:()=>{ctx.navigate('settings');ctx.handle('settingsTab','collaboration');}}}/>}
  </div>;
}
