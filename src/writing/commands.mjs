import { WritingCoordinator } from './coordinator.mjs';
import { materialsFor } from './materials.mjs';
import { options, ultra, finalStates } from './options.mjs';

// The renderer cannot select a path, write a journal, set the sender or
// supply model output except for a specific pending manual request.
export function writingCommands(store,host) {
  const c=new WritingCoordinator(store,{...host.io,event:host.event});
  let locked=false;
  function idle() {
    if (host.busy() || locked) throw new Error('当前有任务正在运行。暂存仍可用，请在任务结束后提交。');
  }
  function execute(form) {
    const r=c.guard(form);
    if (r.status==='running' || r.status==='pausing') return c.compact(r);
    if (!['authorized','paused','interrupted','failed'].includes(r.status) || (r.status==='failed' && !form.retry)) {
      throw new Error('当前任务不能继续。请检查交接状态。');
    }
    host.start('逐句协作 · 核对已授权材料','writing',signal=>c.run(form,signal));
    return c.compact(r);
  }
  async function command(form) {
    const {op}=form;
    if (op==='settings') {
      idle();
      const value=options(form.settings);
      store.update(s=>{s.settings.writing=value;});
      host.refresh();
      return value;
    }
    const p=c.current(form.projectId);
    if (!options(store.state.settings.writing).enabled && op!=='saveWorking') throw new Error('请先在 AI 协作设置中启用写作。');
    switch(op) {
      case 'open': return c.open(form);
      case 'saveWorking': return c.save(form);
      case 'snapshot': return c.journal.list(p.id).map(r=>c.compact(r));
      case 'eventsSince': return c.eventsSince(form);
      case 'inspect': return c.inspect(form);
      case 'locate': {
        const materials=await materialsFor(store,p,form.materials);
        if (p!==c.current(form.projectId)) throw new Error('材料已变化，请重试定位。');
        return materials.map(m=>m.view);
      }
      case 'pause': return c.pause(form);
      case 'cancel': return c.cancel(form);
      default: break;
    }
    idle();
    if (op==='plan') return c.preview(form);
    if (op==='start' || op==='resume') return execute(form);
    locked=true;
    try {
      if (op==='authorize') {
        const r=await c.authorize(form);
        if (r.status==='authorized') return execute({projectId:p.id,runId:r.runId,generation:r.generation});
        return c.compact(r);
      }
      if (op==='decide') {
        const decision=await c.decide(form);
        host.refresh();
        return decision;
      }
      if (op==='manual') return await c.manual(form);
      throw new Error('未知写作操作。');
    } finally { locked=false; }
  }
  function islandAction(op) {
    const list=c.journal.list(store.active?.id);
    const run=list.find(r=>['running','pausing'].includes(r.status)) || list.find(r=>!finalStates.includes(r.status));
    if (!run) return;
    const form={projectId:run.projectId,runId:run.runId,generation:run.generation};
    // A detached window must not silently approve a transfer or initiate a retry.
    if (op==='writing.pause' && run.status==='running') c.pause(form);
    else if (op==='writing.resume' && run.status==='paused' && run.plan.input.continuous && run.plan.input.mode!=='manual') {
      idle();
      execute(form);
    } else host.focus(form);
  }
  return { command, islandAction,locked:()=>locked,flush:form=>c.save(form),summary:()=>c.summary(store.active?.id),
    reconcile:()=>c.reconcile(),
    config:()=>({writing:options(store.state.settings.writing),ultra}) };
}
