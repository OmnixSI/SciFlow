// Opt-in loopback only. This does not run as part of npm test or use a user's workspace.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { localTarget } from '../src/local-model.mjs';
import { askProvider } from '../src/providers.mjs';
import { WritingCoordinator } from '../src/writing/coordinator.mjs';
import { bridgeExercise, literatureExercise } from '../test-support/writing-studies.mjs';

const [, ,port,model,study]=process.argv;
const inference=localTarget({port,model});
const root=fs.mkdtempSync(path.join(os.tmpdir(),'writing-model-'));
try {
  assert.ok(!study||['bridge','literature'].includes(study),'Unknown exercise');
  const store=new Store(root);
  for (const [name,exercise] of Object.entries({bridge:bridgeExercise,literature:literatureExercise})) {
    if (study && study!==name) continue;
    const {selection}=await exercise(store);
    const {projectId}=selection;
    store.project(projectId,p=>{p.inference=inference;});
    const c=new WritingCoordinator(store,{event:e=>console.log(name,e.type,e.step||'',e.done,e.status),
      ...(process.env.SCIFLOW_SMOKE_TRACE==='1'?{respond:async({provider,prompt,signal,step})=>{
        const value=await askProvider(provider,null,{inference},'',prompt,signal);
        console.log(JSON.stringify({step,value}));
        return value;
      }}:{})});
    const plan=await c.preview({...selection,mode:'model',provider:'loopback',continuous:true,budget:{minutes:15}});
    const r=await c.authorize({projectId,planId:plan.planId,confirm:true,scopeHash:plan.scopeHash});
    await c.run({projectId,runId:r.runId,generation:r.generation});
    console.log(JSON.stringify({name,model,calls:r.calls,results:r.messages.map(m=>[m.step,m.summary,m.question,m.limits]),
      cautions:r.messages.filter(m=>m.caution).map(m=>({step:m.step,warning:m.caution})),
      proposal:r.proposal?.ops,reason:r.reason}));
    assert.equal(r.status,'review',r.reason);
    assert.equal(r.calls,4);
    assert.equal(r.messages.length,4);
    assert.equal(r.messages.find(x=>x.step==='reply').replyTo,r.messages.find(x=>x.step==='challenge').messageId);
    assert.equal(store.active.draft?.id||'',selection.baseDraftId);
    const bySource=id=>r.proposal.ops.filter(x=>x.refs.includes(id)).map(x=>x.text).join('');
    if (name==='bridge') {
      assert.match(bySource('R1'),/361\.44\s*km\/h/);
      assert.match(bySource('R2'),/361\.224\s*km\/h/);
      assert.doesNotMatch(r.proposal.text,/唯一|其他峰值|实测/);
    } else {
      assert.match(bySource('R1'),/自选|自[行主]选择/);
      assert.match(bySource('R2'),/随机/);
      assert.doesNotMatch(r.proposal.text,/显著|等效|导致/);
    }
  }
} finally {
  fs.rmSync(root,{recursive:true,force:true});
}
