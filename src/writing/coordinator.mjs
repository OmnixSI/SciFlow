import { newId, now } from '../domain.mjs';
import { inspectResearchDraft } from '../research-decisions.mjs';
import { options, steps, finalStates } from './options.mjs';
import { checkBase, editorInfo, makeAnchor, resolveAnchor } from './document.mjs';
import { assertMaterialCurrent, materialsFor } from './materials.mjs';
import { differences } from './verification.mjs';
import { assertPermissions, buildScope, groups, makePrompt, planInput } from './policy.mjs';
import { acceptReceipt, completed, execute, reserve } from './dispatch.mjs';
import { altersDraft, applyDecision, once, supersededLinks } from './proposals.mjs';
import { WritingJournal } from './journal.mjs';

const reason = error => String(error.message||'写作任务未完成。').slice(0,380);
const canResume = ['authorized','paused','failed','interrupted'];
const editable = ['review','deferred'];
const sameTarget = (a,b) => a.plan.draftId===b.draftId && a.plan.anchor.section===b.anchor.section &&
  a.plan.anchor.blockId===b.anchor.blockId && a.plan.anchor.offset===b.anchor.offset;
const pendingSteps = run => groups.map(set=>set.filter(step=>!completed(run,step))).find(set=>set.length) || [];

export class WritingCoordinator {
  constructor(store,io={}) {
    this.store=store;
    this.io=io;
    this.journal=new WritingJournal(store);
    this.previews=new Map();
    this.controllers=new Map();
    for (const project of store.state.projects) this.journal.load(project,options(store.state.settings.writing).retention);
  }

  current(id) {
    const p=this.store.active;
    if (!p || p.id!==id) throw new Error('请切回本次写作的研究项目。');
    return p;
  }

  get settings() { return this.store.state.settings; }

  guard(form) {
    this.current(form.projectId);
    const r=this.journal.find(form.projectId,form.runId);
    if (form.generation!==r.generation) throw new Error('任务代次已更新，请查看最新状态。');
    return r;
  }

  event(r,type,step) {
    const e={ projectId:r.projectId, runId:r.runId, generation:r.generation, sequence:++r.sequence,
      type,step,status:r.status,done:r.messages.length,at:now() };
    r.events.push(e);
    this.journal.writeRun(r);
    this.io.event?.(e);
  }

  reconcile(p=this.store.active,{anchorsOnly=false}={}) {
    if (!p) return;
    const list=this.journal.list(p.id).filter(r=>!finalStates.includes(r.status));
    if (!list.length) return;
    const work=this.journal.get(p);
    for (const r of list) {
      const {plan}=r;
      try {
        if (work.baseDraftId!==plan.draftId) throw new Error('作者稿版本已变化。请对照当前稿件，重新选择原句。');
        resolveAnchor(work,plan.anchor);
        if (anchorsOnly) continue;
        for (const item of plan.materials) assertMaterialCurrent(p,item);
        assertPermissions(p,this.settings,plan);
      } catch (error) {
        this.stop(r,'frozen',reason(error));
        continue;
      }
      if (!r.proposal && Date.now()>=r.deadline && !['uncertain','blocked'].includes(r.status)) {
        this.stop(r,'expired','本轮调用授权已到期，请重新核对。');
      }
    }
  }

  async check(p,plan,{target=true}={}) {
    this.current(p.id);
    if (!options(this.settings.writing).enabled) throw new Error('写作面板已关闭。');
    const materials=await materialsFor(this.store,p,plan.input.materials);
    const current=this.current(p.id);
    // A native chooser or a project change may have completed during PDF extraction.
    if (p!==current) throw new Error('项目已有变更。请重试核对。');
    if (target) resolveAnchor(this.journal.get(p),plan.anchor);
    if (buildScope(p,this.settings,plan.input,plan.anchor,materials).scopeHash!==plan.scopeHash) {
      throw new Error('稿件、来源版本、采用状态或模型权限已变化。请重新核对并授权。');
    }
    return materials;
  }

  async preview(form) {
    const p=this.current(form.projectId), work=this.journal.get(p);
    checkBase(p,work,form);
    const anchor=makeAnchor(work,form);
    const input=planInput(this.settings,form);
    const materials=await materialsFor(this.store,p,input.materials);
    if (p!==this.current(form.projectId)) throw new Error('当前材料已经变化。');
    checkBase(p,this.journal.get(p),form);
    const plan=buildScope(p,this.settings,input,anchor,materials);
    if (Object.values(plan.routes).some(x=>x.provider==='deepseek') && !this.io.respond && !await this.io.key()) {
      throw new Error('请先配置 DeepSeek API Key。');
    }
    const proofs=materials.map(m=>m.proof);
    const planId=newId('scope');
    this.previews.set(planId,{plan,at:Date.now()});
    if (this.previews.size>60) this.previews.delete(this.previews.keys().next().value);
    return { planId, scopeHash:plan.scopeHash, routes:plan.routes, budget:input.budget, characters:plan.characters,
      selection:anchor.quote, instruction:input.instruction, mode:input.mode, continuous:input.continuous,
      materials:materials.map(m=>m.view), differences:differences(proofs),
      prompts:groups[0].map(step=>({step,text:makePrompt(plan,proofs,step)})) };
  }

  async authorize(form) {
    const p=this.current(form.projectId), entry=this.previews.get(form.planId);
    if (!entry || entry.plan.projectId!==p.id || entry.plan.scopeHash!==form.scopeHash || form.confirm!==true) {
      throw new Error('预览与授权范围不一致。请重新检查发出的内容。');
    }
    if (entry.runId) return this.journal.find(p.id,entry.runId);
    if (Date.now()-entry.at>20*60000) throw new Error('预览已过期，请重新检查范围。');
    const { plan }=entry;
    if (plan.input.mode==='cross' && form.cross!==true) throw new Error('本轮有跨模型转交，请逐项核对收件人。');
    await this.check(p,plan);
    if (entry.runId) return this.journal.find(p.id,entry.runId);
    const older=this.journal.list(p.id).filter(r=>sameTarget(r,plan) && !finalStates.includes(r.status));
    if (older.some(r=>['running','pausing'].includes(r.status))) throw new Error('此选句正在协作，请先停止原任务。');
    for (const r of older) this.stop(r,'frozen','已授权新的材料或复核任务。原稿和旧建议均保留。');
    const run={ runId:newId('run'), threadId:newId('thread'), grantId:newId('grant'), projectId:p.id,
      generation:1,sequence:0, plan,status:'authorized',createdAt:now(),deadline:Date.now()+plan.input.budget.minutes*60000,
      calls:0,input:0,output:0,requests:[],messages:[],events:[],reason:'' };
    this.event(run,'scope.authorized');
    entry.runId=run.runId;
    return run;
  }

  stop(run,status,message) {
    run.generation++;
    run.status=status;
    run.reason=message;
    for (const req of run.requests) {
      if (req.state==='sent') req.state=req.provider==='local'?'cancelled':'unknown';
      if (req.state==='manual') req.state='cancelled';
    }
    this.controllers.get(run.runId)?.abort();
    this.event(run,status);
  }

  pause(form) {
    const r=this.guard(form);
    if (r.status!=='running') throw new Error('当前任务未在运行。');
    r.status='pausing';
    this.event(r,'pause.requested');
  }

  cancel(form) {
    const r=this.guard(form);
    if (!finalStates.includes(r.status)) this.stop(r,'cancelled','已停止新派发。已送达服务商的内容和费用无法撤回。');
  }

  async dispatch(run,step,signal) {
    const generation=run.generation;
    let request,received=false;
    try {
      signal.throwIfAborted();
      const p=this.current(run.projectId);
      const materials=await this.check(p,run.plan);
      signal.throwIfAborted();
      if (run.generation!==generation || run.status!=='running') return;
      const proofs=materials.map(m=>m.proof);
      const tx=reserve(run,proofs,step);
      request=tx.request;
      // Persist fingerprint and budget before any network request.
      this.event(run,'request.reserved',step);
      if (tx.route.provider==='manual') return;
      const raw=await execute({run,...tx,proofs,project:p,settings:this.settings,io:this.io,signal});
      received=true;
      signal.throwIfAborted();
      const checked=await this.check(this.current(p.id),run.plan);
      signal.throwIfAborted();
      const message=acceptReceipt(run,checked.map(m=>m.proof),request,raw);
      this.event(run,'receipt.accepted',message.step);
    } catch (error) {
      if (generation!==run.generation || signal.aborted) return;
      // A transport error after dispatch has no receipt. A rejected model
      // response is different: it was received but cannot enter the chain.
      if (request) {
        request.state=received || request.provider==='local' ? 'invalid' : 'unknown';
        request.error=reason(error);
      }
      run.reason=reason(error);
      this.event(run,'request.failed',step);
    }
  }

  finishRound(run) {
    const remaining=pendingSteps(run);
    if (run.requests.some(r=>r.state==='unknown')) {
      run.status='uncertain';
      run.reason='有请求送达未知，已停止交接。请核对服务商记录，系统不会自动重发。'+run.reason;
    } else if (run.requests.some(r=>r.state==='manual')) run.status='waiting';
    else if (run.messages.some(m=>m.blocked)) {
      run.status='blocked';
      run.reason='有关键依据缺失或分歧未解。请查看边界说明，补证后重新核对。';
    } else if (run.reason) run.status='failed';
    else if (!remaining.length && run.proposal) run.status='review';
    else if (run.status==='pausing' || !run.plan.input.continuous || run.plan.input.mode==='manual') run.status='paused';
    else return false;
    this.event(run,run.status==='review'?'review.required':run.status);
    return true;
  }

  async run(form,signal=new AbortController().signal) {
    const run=this.guard(form);
    if (run.status==='running' || run.status==='pausing' || this.controllers.has(run.runId)) return;
    if (!canResume.includes(run.status)) throw new Error('该状态不能重发。请核对记录或另开授权。');
    if (run.status==='failed' && form.retry!==true) throw new Error('请明确选择仅重试失败项。');
    if (Date.now()>=run.deadline) return this.stop(run,'expired','授权已到期，请重新选择范围。');
    if (run.status!=='authorized') run.generation++;
    const controller=new AbortController();
    this.controllers.set(run.runId,controller);
    const timed=AbortSignal.any([signal,controller.signal,AbortSignal.timeout(Math.max(1,run.deadline-Date.now()))]);
    const abort=()=>{
      if (run.status==='running' || run.status==='pausing') {
        this.stop(run,signal.aborted?'cancelled':'expired',signal.aborted?'已取消，迟到回执不会写入。':'授权已到期，停止接收回执。');
      }
    };
    try {
      run.status='running';
      run.reason='';
      this.event(run,'task.started');
      timed.addEventListener('abort',abort,{once:true});
      if (timed.aborted) return abort();
      while (!timed.aborted) {
        const todo=pendingSteps(run);
        if (!todo.length && !run.proposal) throw new Error('协作记录不完整，请重新核对。');
        await Promise.all(todo.map(step=>this.dispatch(run,step,timed)));
        if (timed.aborted || this.finishRound(run)) break;
      }
    } finally {
      timed.removeEventListener('abort',abort);
      this.controllers.delete(run.runId);
    }
  }

  async manual(form) {
    const run=this.guard(form);
    const request=run.requests.find(r=>r.state==='manual' && r.requestId===form.requestId);
    if (!request || run.status!=='waiting' || form.scopeHash!==run.plan.scopeHash) throw new Error('回填编号或版本不符。');
    const materials=await this.check(this.current(form.projectId),run.plan);
    const message=acceptReceipt(run,materials.map(m=>m.proof),request,form.response);
    this.event(run,'receipt.accepted',message.step);
    this.finishRound(run);
  }

  async decide(form) {
    const p=this.current(form.projectId);
    const prior=once(p,form);
    if (prior) return prior;
    const run=['accept','edit','reject','defer'].includes(form.action) ? this.guard(form) : null;
    if (run && (!editable.includes(run.status) || !run.proposal || run.proposal.id!==form.proposalId)) {
      throw new Error(run.status==='frozen'?run.reason:'提案已处理或已过期，请查看当前状态。');
    }
    const materials=run && altersDraft(form.action) ? await this.check(p,run.plan) : [];
    if (this.current(form.projectId)!==p) {
      const earlier=once(this.store.active,form);
      if (earlier) return earlier;
      throw new Error('项目已更新，请重新核对。');
    }
    if (run && (!editable.includes(run.status) || run.generation!==form.generation)) throw new Error('任务已变化，请重试。');
    const work=this.journal.get(p);
    checkBase(p,work,form);
    const decision=this.store.project(p.id,live=>applyDecision(live,work,form,run,materials));
    if (decision.newId) this.journal.committed(work);
    // The authoritative decision is already durable. A crash before the
    // journal update is reconciled by WritingJournal.load on next start.
    try {
      if (run) {
        run.status=decision.newId?'accepted':form.action==='reject'?'rejected':'deferred';
        this.event(run,'decision.saved');
      }
      if (decision.newId) this.reconcile();
    } catch {
      this.journal.alerts.set(p.id,'决定已保存，协作日志写入失败。重启后会按正式稿恢复，请检查磁盘。');
    }
    return decision;
  }

  summary(projectId) {
    const list=this.journal.list(projectId);
    const active=list.find(r=>['running','pausing'].includes(r.status));
    const pending=list.filter(r=>!finalStates.includes(r.status) && r!==active);
    const runs = active ? [active,...pending] : pending;
    if (!list.length) return;
    return { pending:pending.length, active:!!active, paused:runs[0]?.status==='paused' && runs[0].plan.input.continuous && runs[0].plan.input.mode!=='manual',
      status:runs[0]?.status, done:runs[0]?.messages.length||0,
      steps:steps.map(step=>!!runs[0] && !!completed(runs[0],step)),calls:list.reduce((n,r)=>n+r.calls,0),
      local:list.reduce((n,r)=>n+r.requests.filter(x=>x.provider==='loopback').length,0) };
  }

  compact(run) {
    const {runId,status,generation,sequence,createdAt,reason,plan,calls}=run;
    return {runId,status,generation,sequence,createdAt,reason,calls,section:plan.anchor.section,
      quote:plan.anchor.quote,baseDraftId:plan.draftId,start:plan.anchor.start,done:run.messages.length};
  }

  open(form) {
    const p=this.current(form.projectId);
    const work=this.journal.get(p);
    this.reconcile(p);
    const previous=this.journal.previous(p);
    return { work:editorInfo(work),previous,issues:inspectResearchDraft(p),warning:this.journal.alerts.get(p.id),
      runs:this.journal.list(p.id).map(r=>this.compact(r)) };
  }

  save(form) {
    const project=this.current(form.projectId);
    const work=this.journal.save(project,form);
    this.reconcile(project,{anchorsOnly:true});
    return editorInfo(work);
  }

  async inspect(form) {
    const p=this.current(form.projectId);
    const r=this.journal.find(p.id,form.runId);
    const work=this.journal.get(p);
    const {plan,proposal,requests,messages,deadline,input,output}=r;
    let issue='', location, materials=[], replaced=[],manual=[],prompts=[];
    try {
      const terminal=finalStates.includes(r.status);
      const m=terminal ? await materialsFor(this.store,p,plan.input.materials) : await this.check(p,plan,{target:false});
      if (p!==this.current(p.id)) throw new Error('材料已变化，请重试。');
      if (m.some((item,i)=>item.scope.version!==plan.materials[i]?.version || item.scope.proof!==plan.materials[i]?.proof)) {
        throw new Error('历史材料已变化，不能用新原件代替。');
      }
      materials=m.map(item=>item.view);
      if (r.status==='accepted') {
        const decision=p.writingDecisions?.findLast(d=>d.runId===r.runId && d.newId);
        const links=(p.passageLinks||[]).filter(l=>l.draftId===p.draft?.id && l.claimId===decision?.claimId && !l.removedAt && l.start>=0);
        if (links.length) {
          const start=Math.min(...links.map(l=>l.start)), end=Math.max(...links.map(l=>l.end));
          const quote=work.values[plan.anchor.section].slice(start,end);
          if (links.every(l=>quote.slice(l.start-start,l.end-start)===l.quote)) location={...plan.anchor,start,end,quote};
        }
      } else {
        if (plan.draftId!==work.baseDraftId) throw new Error('原句所属版本已变化。');
        location=resolveAnchor(work,plan.anchor);
      }
      if (!terminal) {
        replaced=supersededLinks(p,work,location);
        const proofs=m.map(item=>item.proof);
        const prompt=step=>makePrompt(plan,proofs,step,messages);
        manual=requests.filter(q=>q.state==='manual').map(q=>({requestId:q.requestId,step:q.step,prompt:prompt(q.step)}));
        if (canResume.includes(r.status)) prompts=pendingSteps(r).map(step=>({step,prompt:prompt(step)}));
      }
    } catch (error) { issue=reason(error); }
    return { ...this.compact(r), location,issue,materials,replaced,manual,prompts,deadline,input,output,
      routes:plan.routes,budget:plan.input.budget,mode:plan.input.mode,continuous:plan.input.continuous,
      instruction:plan.input.instruction, commentId:plan.input.commentId, intent:plan.input.intent,scopeHash:plan.scopeHash,proposal,messages,requests,
      anchor:plan.anchor, specs:plan.input.materials, differences:differences(materials) };
  }

  eventsSince(form) {
    const r=this.journal.find(this.current(form.projectId).id,form.runId);
    if (!Number.isSafeInteger(form.since) || form.since<0 || form.since>r.sequence || r.sequence-form.since>40) {
      return {snapshot:this.compact(r)};
    }
    return {events:r.events.filter(e=>e.sequence>form.since)};
  }
}
