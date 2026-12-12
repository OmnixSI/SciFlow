import { addArtifact, addEvent, addSession, clean, hash, invalidate, newId, now, requireText, stageIndex } from './domain.mjs';
import { clipStatus, getClip } from './clips.mjs';
import { sourceIdentity } from './sources.mjs';
import { expertRoles } from './expert-roles.mjs';
import { modelLabel as modelIdentity, localTarget } from './local-model.mjs';
import { expertReply } from './expert-reply.mjs';

const unique = items => [...new Set(Array.isArray(items) ? items : [])];
const bounded = (v, fallback, max) => Math.max(1, Math.min(max, Math.floor(Number(v)) || fallback));

function references(p, form, originals=[]) {
  const selected = unique(form.clipIds).map(clipId => {
    const c = getClip(p,clipId);
    if (['stale','withdrawn'].includes(clipStatus(p,c))) throw new Error('有摘录的授权或版本已变化，请重新选择。');
    const text = form.context === 'around' ? c.before + c.quote + c.after : c.quote;
    return { clipId, revision:c.revision, kind:c.ref.kind, text };
  });
  for (const evidenceId of unique(form.evidenceIds)) {
    const c = sourceIdentity(p,{kind:'evidence',id:evidenceId});
    if (c.nextId || c.excluded) throw new Error('该文献已被排除或已有新版本。');
    selected.push({ evidenceId, kind:'evidence', version:c.version, text:c.text });
  }
  for (const r of originals) {
    const source=sourceIdentity(p,{kind:'original',id:r.originalId});
    if (source.nextId || source.excluded || r.version!==source.version ||
      !r.text || hash(r.text)!==r.textHash) throw new Error('原件版本已变化，请重新授权。');
    selected.push({...r,kind:'original'});
  }
  if (selected.length > 10 || selected.reduce((n,r)=>n+r.text.length,0) > 24000) {
    throw new Error('本次最多选择 10 条材料、合计 24,000 字。可缩短选区后再派发。');
  }
  return selected.map((r,i)=>({...r,id:'R'+(i+1)}));
}

export function discussionPreview(d) {
  return { question:d.question, provider:d.provider, model:d.model, criterion:d.criterion, context:d.context,
    roles:d.branches.map(b=>b.role), references:d.references, maxCalls:d.maxCalls, minutes:d.minutes };
}

export function planDiscussion(p,form,settings,originals) {
  const roles = unique(form.roles);
  if (!roles.length || roles.some(r=>!Object.hasOwn(expertRoles,r))) throw new Error('请选择至少一位有效的专家。');
  if (stageIndex(form.stage) < 0) throw new Error('请选择主会话所在阶段。');
  const session = form.sessionId && p.sessions.find(s=>s.id === form.sessionId && s.stage === form.stage);
  if (form.sessionId && !session) throw new Error('会话已切换，请重新派发。');
  const question = requireText(form.question,'本次要讨论的研究问题',2200);
  const refs = references(p,form,originals);
  const d = { id:newId('discussion'), sessionId:session?.id, stage:form.stage, question,
    actor:p.actor, at:now(), model:modelIdentity(p,settings), provider:p.provider, references:refs,
    ...(p.provider === 'loopback' ? { inference:localTarget(p.inference) } : {}),
    maxCalls:bounded(form.calls, roles.length+4, 24), calls:0, minutes:bounded(form.minutes, 5, 60),
    criterion:clean(form.criterion,1200) || '给出可复核的判断、依据、适用条件、一个反例及下一步。',
    context:form.context === 'around' ? 'around' : 'quote', status:'planned',
    branches:roles.map(role=>({id:newId('expert'), role, name:expertRoles[role].name, status:'ready', messages:[], attempts:[]})) };
  if (p.provider !== 'local' && d.maxCalls < roles.length) throw new Error('调用上限不足，请减少专家或提高上限。');
  d.fingerprint = hash(JSON.stringify(discussionPreview(d)));
  (p.discussions ??= []).push(d);
  addEvent(p,'准备专家讨论',roles.map(r=>expertRoles[r].name).join(' · '),d.stage,true);
  return d;
}

function find(p,id) {
  const d = p.discussions?.find(x=>x.id===id);
  if (!d) throw new Error('当前项目没有这次讨论。');
  return d;
}

function checkPermission(p,d,settings,approval) {
  if (d.decision) throw new Error('这次讨论已有决定，要更换判断请另开讨论。');
  if (p.provider !== d.provider || d.model !== modelIdentity(p,settings) ||
      (d.provider === 'loopback' && d.model !== modelIdentity(d,settings))) throw new Error('模型已变化，请重新规划。');
  const snapshot = discussionPreview(d);
  snapshot.references = references(p,{context:d.context,clipIds:d.references.map(r=>r.clipId).filter(Boolean),
    evidenceIds:d.references.map(r=>r.evidenceId).filter(Boolean)},d.references.filter(r=>r.originalId));
  if (d.fingerprint !== hash(JSON.stringify(snapshot))) throw new Error('授权的资料已变化，请重新选择。');
  if (d.provider !== 'local' && approval !== d.fingerprint) throw new Error('请确认模型连接、发送范围和调用上限。');
}

function post(p,d,request,summary,provider,extra={}) {
  const session = p.sessions.find(s=>s.id===d.sessionId) || addSession(p,d.stage,'研究讨论');
  d.sessionId = session.id;
  const receipt = addArtifact(p,session,{inputs:[],provider,module:null,request,
    body:{ title:'专家讨论', summary, discussionId:d.id, refs:[], product:false, points:[], methods:[], ...extra }});
  return receipt.id;
}

export async function runDiscussion(store,projectId,id,options,io,signal) {
  const current = () => find(store.state.projects.find(p=>p.id===projectId),id);
  const mutate = fn => store.project(projectId,p=>fn(find(p,id),p));
  const follow = options.branchId ? requireText(options.question,'追问内容',2200) : '';
  const tasks = mutate((d,p)=>{
    checkPermission(p,d,store.state.settings,options.approval);
    if (d.status === 'running') throw new Error('这项讨论正在运行。');
    const selected = follow ? d.branches.filter(b=>b.id===options.branchId && b.messages.length) :
      d.branches.filter(b=>b.status!=='done');
    if (follow && !selected.length) throw new Error('请先取得这位专家的第一条回答。');
    if (!selected.length) return [];
    if (d.provider !== 'local' && d.calls + selected.length > d.maxCalls) throw new Error('本次授权的模型调用已达上限，请重新规划。');
    d.status='running';
    d.startedAt=now();
    for (const b of selected) {
      b.status='queued';
      if (follow) b.pending=follow;
    }
    return selected.map(b=>b.id);
  });
  if (!tasks.length) return;
  const timed = AbortSignal.any([signal,AbortSignal.timeout(current().minutes*60000)]);
  const pending = [...tasks];
  let delivered = 0;
  async function work() {
    while (pending.length && !timed.aborted) {
      const branchId=pending.shift();
      const attempt = mutate(d=>{
        const b=d.branches.find(x=>x.id===branchId);
        b.status='running';
        const a={ id:newId('attempt'), at:now(), status:'running', from:d.actor, to:b.name, receivedAt:now() };
        b.attempts.push(a);
        if(d.provider !== 'local') d.calls++;
        return a.id;
      });
      const d=current(), branch=d.branches.find(b=>b.id===branchId);
      const question=branch.pending || d.question;
      io.progress?.(d.stage,branch.name+' · '+(delivered+1)+' / '+tasks.length);
      try {
        const response=await expertReply(store,d,branch,question,io,timed);
        timed.throwIfAborted();
        mutate((live,p)=>{
          checkPermission(p,live,store.state.settings,options.approval);
          const b=live.branches.find(x=>x.id===branchId), a=b.attempts.at(-1);
          if (a?.id!==attempt || a.status!=='running' || live.status!=='running') throw new Error('旧回执已过期。');
          b.messages.push({ id:newId('turn'), at:now(), question, attempt, ...response });
          delete b.pending;
          a.status=b.status='done';
          a.finishedAt=now();
        });
        delivered++;
      } catch(error) {
        mutate(live=>{
          const b=live.branches.find(x=>x.id===branchId), a=b.attempts.at(-1);
          if (a?.id!==attempt || a.status!=='running') return;
          a.status=b.status=timed.aborted?'interrupted':'failed';
          a.finishedAt=now();
          a.error=timed.aborted?'本轮暂停或已达时间上限。':clean(error.message,400);
        });
      }
    }
  }
  // Neither worker receives the other branch's inputs or previous answers.
  await Promise.all(Array.from({length:Math.min(2,tasks.length)},()=>work()));
  mutate((d,p)=>{
    for(const b of d.branches) if (b.status==='queued') b.status='interrupted';
    const count=d.branches.filter(b=>b.status==='done').length;
    d.status=timed.aborted?'interrupted':count===d.branches.length?'done':'partial';
    d.finishedAt=now();
    if (!d.receiptId && delivered) {
      d.receiptId=post(p,d,d.question,'专家分支已有回执。打开分支可核对依据、追问或保留反例，再决定哪些内容进入主线。',d.provider);
    }
    addEvent(p,'专家交接',count+' / '+d.branches.length+' 已完成',d.stage);
  });
  if (timed.aborted && !signal.aborted) throw new Error('已达讨论时限。完成项已保存，可继续其余任务。');
  signal.throwIfAborted();
}

export function decideDiscussion(p,form) {
  const d=find(p,form.id);
  if (d.decision || d.status==='running') throw new Error('运行中或已有决定的讨论不能重复确认。');
  const status=form.decision;
  if(!['adopt','defer','reject'].includes(status)) throw new Error('请选择采用、待验证或拒绝。');
  const selected=unique(form.messageIds);
  const items=d.branches.flatMap(b=>b.messages.filter(m=>selected.includes(m.id)).map(m=>({name:b.name,...m})));
  if (items.length!==selected.length || (status==='adopt' && !items.length)) throw new Error('请勾选本次讨论中要保留的回答。');
  if(status==='adopt') {
    for(const r of d.references) {
      if(r.clipId) {
        const c=getClip(p,r.clipId);
        if(c.revision!==r.revision || ['withdrawn','stale'].includes(clipStatus(p,c))) throw new Error('依据已变化，请重新讨论。');
      } else {
        const source=sourceIdentity(p,{kind:r.originalId?'original':'evidence',id:r.originalId||r.evidenceId});
        if(source.version!==r.version || source.nextId || source.excluded) throw new Error('证据已变化，请重新讨论。');
      }
    }
  }
  const reason=requireText(form.reason,'本人的取舍和适用边界',2000);
  const label=({adopt:'采用',defer:'待验证',reject:'拒绝'})[status];
  const summaryOnly=form.summaryOnly===true || form.summaryOnly==='on';
  const body=summaryOnly ? '' : items.map(m=>'**'+m.name+'**　'+m.text).join('\n\n');
  d.decision={ status,actor:p.actor,at:now(),reason,selected,summaryOnly };
  d.decision.artifactId=post(p,d,'我的决定 · '+label,reason+(body?'\n\n'+body:''),'human',{decision:true});
  p.contributions.unshift({id:newId('note'),stage:d.stage,actor:p.actor,at:now(),text:label+' · '+reason});
  invalidate(p,'archive','本人更新专家讨论的决定');
  addEvent(p,'个人决定 · '+label,reason,d.stage);
  return d.decision.artifactId;
}
