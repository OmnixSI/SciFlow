import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { WritingCoordinator } from '../src/writing/coordinator.mjs';
import { inputChanges } from '../src/writing/text.mjs';
import { newId, selectedArtifact } from '../src/domain.mjs';
import { validatePatch, overclaim } from '../src/writing/verification.mjs';
import { writingFixture,fixedReply } from '../test-support/writing.mjs';

const restart=(f,io)=>new WritingCoordinator(new Store(f.dir),io);
const ai={mode:'model',provider:'deepseek'};
test('interrupted runs retain valid receipts, no blind network retry, manual and local work recover',async t=>{
  const f=await writingFixture(t,{respond:()=>assert.fail('no live requests expected')});
  const r=await f.run({continuous:false});
  assert.equal(r.status,'paused');
  r.status='running';
  f.c.journal.writeRun(r);
  const c=restart(f), loaded=c.journal.find(r.projectId,r.runId);
  assert.equal(loaded.status,'interrupted');
  assert.equal(loaded.messages.length,2);
  await c.run(f.action(loaded));
  assert.deepEqual(loaded.messages.map(m=>m.step).sort(),['challenge','check','reply']);
  assert.equal(loaded.status,'paused');
  await c.run(f.action(loaded));
  assert.equal(loaded.status,'review');
  assert.equal(loaded.messages.length,4);
  loaded.status='running';
  c.journal.writeRun(loaded);
  assert.equal(restart(f).journal.find(r.projectId,r.runId).status,'review');
  const pending=await f.authorize({section:'methods',...ai,materials:[f.card]});
  pending.status='running';
  pending.requests.push({state:'sent',provider:'deepseek',step:'check',requestId:'id',attempt:1});
  f.c.journal.writeRun(pending);
  let calls=0;
  const back=restart(f,{respond(){calls++;}});
  const unknown=back.journal.find(f.p.id,pending.runId);
  assert.equal(unknown.status,'uncertain');
  await assert.rejects(back.run({...f.action(unknown),retry:true}),/不能重发/);
  assert.equal(calls,0);
  const manual=await f.run({mode:'manual',section:'introduction',materials:[f.card]});
  manual.status='running';
  f.c.journal.writeRun(manual);
  const again=restart(f), saved=again.journal.find(f.p.id,manual.runId);
  assert.equal(saved.status,'waiting');
  const inspect=await again.inspect(f.action(saved));
  assert.equal(inspect.manual.length,2);
  for (const q of inspect.manual) {
    await again.manual({...f.action(saved),response:fixedReply(q.step),requestId:q.requestId,scopeHash:saved.plan.scopeHash});
  }
  assert.equal(saved.status,'paused');
});

test('corrupt checkpoints are quarantined; a crash after the author commit cannot create the same draft twice',async t=>{
  const f=await writingFixture(t);
  const r=await f.run(), form=f.choice(r);
  const dir=f.c.journal.folder(f.p.id);
  const file=path.join(dir,r.runId+'.json');
  const pending=fs.readFileSync(file);
  const work=f.c.save({...f.stamp(),changes:{methods:'保留我的本地文字。'}});
  form.workRev=work.workRev;
  const working=f.c.journal.file(f.p.id,work.baseDraftId);
  const temp=fs.readFileSync(working);
  const decision=await f.c.decide(form);
  fs.writeFileSync(file,pending);
  fs.writeFileSync(working,temp);
  const c=restart(f);
  assert.equal(c.journal.find(f.p.id,r.runId).status,'accepted');
  assert.equal(c.open(form).previous.length,0);
  assert.deepEqual(await c.decide(form),decision);
  assert.equal(c.store.active.draftHistory.length,f.p.draftHistory.length+1);
  const current=c.open(form).work;
  c.save({...form,baseDraftId:current.baseDraftId,workRev:0,changes:{discussion:'独立缓存'}});
  fs.writeFileSync(file,'{"truncated":');
  fs.writeFileSync(c.journal.file(f.p.id,current.baseDraftId),'{}');
  const recovered=restart(f), opened=recovered.open(form);
  assert.match(opened.warning,/损坏/);
  assert.equal(opened.work.values.methods,'保留我的本地文字。');
  assert.equal(recovered.journal.list(f.p.id).length,0);
  assert.equal(fs.readdirSync(dir).filter(x=>x.includes('damaged')).length,2);
});

test('withdrawal, routing changes and expiration freeze old tasks, reauthorization never hides the submitted version',async t=>{
  const f=await writingFixture(t,{respond:({step})=>fixedReply(step)});
  const r=await f.run({...ai,materials:[f.card]});
  const old=f.choice(r);
  f.store.update(s=>{s.settings.model='changed-model';});
  f.c.reconcile();
  assert.equal(r.status,'frozen');
  await assert.rejects(f.c.decide(old),/代次/);
  const pending=await f.authorize();
  pending.deadline=Date.now()-1;
  await f.c.run(f.action(pending));
  assert.equal(pending.status,'expired');
  assert.equal(pending.requests.length,0);
  const m=await f.run({materials:[f.card]});
  f.store.project(f.p.id,p=>{p.evidence[0].excerpt='新版材料，未经核对。';});
  f.c.reconcile();
  assert.equal(m.status,'frozen');
  assert.equal(f.c.summary(f.p.id).pending,0);
  assert.equal(f.store.active.draft.id,f.p.draft.id);
});

test('changing a figure needs approval bound to its exact ID, and a failed disk write leaves all adoption data unchanged',async t=>{
  const f=await writingFixture(t);
  const r=await f.run(), choose=f.choice(r);
  const bytes=fs.readFileSync(f.store.file);
  const put=f.store.update;
  f.store.update=function(fn) {
    fn(structuredClone(this.state));
    throw new Error('disk full');
  };
  try { await assert.rejects(f.c.decide(choose),/disk full/); }
  finally { f.store.update=put; }
  assert.deepEqual(fs.readFileSync(f.store.file),bytes);
  assert.equal(f.store.active.draft.id,f.p.draft.id);
  assert.equal(r.status,'review');
  assert.ok(!f.store.active.clips?.length);
  f.store.project(f.p.id,p=>{
    const alt=structuredClone(selectedArtifact(p,'figure'));
    alt.id=newId('out');
    p.artifacts.push(alt); p.selected.figure=alt.id;
    p.draft.stale=true;
  });
  const save={...f.stamp(),action:'save',decisionId:newId('decision')};
  await assert.rejects(f.c.decide(save),/章节绑定/);
  await assert.rejects(f.c.decide({...save,updateInputs:true}),/章节绑定/);
  const p=f.store.active;
  const {confirmation}=inputChanges(p,p.draft);
  assert.ok(confirmation.changes.some(x=>x.key==='results'));
  await f.c.decide({...save,updateInputs:confirmation});
  assert.equal(r.status,'frozen');
  assert.equal(f.store.active.draft.sections.find(s=>s.key==='results').refs[0],p.selected.figure);
});

test('analysis warnings are separate from source presence; target and permission boundaries are explicit',async t=>{
  const excerpt={id:'R1',text:'参与者自行选择阅读媒介。'};
  assert.match(overclaim('R1未说明分组方式',[excerpt]),/回到摘录/);
  assert.match(overclaim('R1未明确分组条件',[excerpt]),/回到摘录/);
  const f=await writingFixture(t);
  const another=await f.authorize();
  const single=await f.c.preview({...f.selection(),materials:[{...f.peak,kind:'row',row:1}]});
  const one=single.materials[0];
  assert.throws(()=>validatePatch([{refs:['R1'],text:'最大值为 '+one.data.values[0].value+' mm。'}],[one]),/单行/);
  await assert.rejects(f.c.authorize({projectId:f.p.id,planId:single.planId,scopeHash:another.plan.scopeHash,confirm:true}),/不一致/);
  await assert.rejects(f.c.preview({...f.selection(),materials:Array(11).fill(f.card)}),/10 条/);
  f.store.project(f.p.id,p=>{
    p.evidence=Array.from({length:4},(_,i)=>({...p.evidence[0],id:'card-'+i,excerpt:'文'.repeat(6500)}));
  });
  await assert.rejects(f.c.preview({...f.selection(),materials:f.store.active.evidence.map(x=>({id:x.id,kind:'card'}))}),/24,000/);
});

test('two sampled values cannot exclude intermediate peaks, and unsupported summaries do not propagate',async t=>{
  const unsafe='读数间无其他峰值';
  const received=[];
  const f=await writingFixture(t,{respond:async({step,prompt})=>{
    received.push(prompt);
    const response=fixedReply(step);
    if (step==='challenge') response.limits=[unsafe];
    if (step==='patch') {
      const {checkedPhrases}=JSON.parse(prompt.split('\n').at(-1));
      response.segments=checkedPhrases;
    }
    return response;
  }});
  const run=await f.run({mode:'model',provider:'deepseek'});
  assert.equal(run.status,'review',run.reason);
  const challenge=run.messages.find(m=>m.step==='challenge');
  assert.match(challenge.caution,/排除其余峰值/);
  assert.equal(challenge.limits[0],unsafe);
  assert.ok(received.slice(2).every(prompt=>!prompt.includes(unsafe) && prompt.includes(challenge.caution)));
  const {materials}=await f.c.inspect(f.action(run));
  assert.throws(()=>validatePatch([{refs:['R1'],text:unsafe+'。'}],materials),/排除其余峰值/);
  assert.match(overclaim('采样范围覆盖 100 至 300。',materials),/完整扫描区间/);
  assert.equal(overclaim('仅凭这些点不能排除其他峰值。',materials),'');
  assert.equal(f.store.active.draft.id,run.plan.draftId);
});
