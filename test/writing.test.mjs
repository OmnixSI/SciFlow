import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hash,newId,selectedArtifact } from '../src/domain.mjs';
import { Store } from '../src/store.mjs';
import { canonicalDraft, sectionOf } from '../src/writing/text.mjs';
import { workingCopy, makeAnchor, resolveAnchor, changeWorking } from '../src/writing/document.mjs';
import { linkedPassages } from '../src/clips.mjs';
import { WritingCoordinator } from '../src/writing/coordinator.mjs';
import { fixedReply,writingFixture } from '../test-support/writing.mjs';

test('0.7 workspace retained byte-for-byte before migration, no project rewrite on keystrokes, UTF-16 and blank lines round-trip',async t=>{
  const f=await writingFixture(t);
  const state=structuredClone(f.store.state);
  state.workspaceVersion=7;
  const bytes=Buffer.from(JSON.stringify(state,null,4));
  fs.writeFileSync(f.store.file,bytes);
  const store=new Store(f.dir);
  assert.equal(store.state.workspaceVersion,8);
  assert.deepEqual(store.active,f.p);
  const backup=path.join(f.dir,'backups','pre-0.8-'+hash(bytes).slice(0,16)+'.json');
  assert.deepEqual(fs.readFileSync(backup),bytes);
  const src=fs.readFileSync(store.file);
  const c=new WritingCoordinator(store), next=' 📚引用\r\n\r\n末行  \n';
  c.save({...f.stamp(),changes:{methods:next}});
  assert.deepEqual(fs.readFileSync(store.file),src);
  const c2=new WritingCoordinator(new Store(f.dir));
  const work=c2.open({projectId:f.p.id}).work;
  assert.equal(work.values.methods,next.replaceAll('\r\n','\n'));
  assert.equal(work.workRev,1);
  assert.equal(fs.readdirSync(path.dirname(backup)).length,1);
});

test('a sentence becomes an audited draft exactly once with different paragraphs merged and downstream review reopened',async t=>{
  const f=await writingFixture(t), {c,store}=f;
  const run=await f.run();
  assert.equal(run.status,'review',run.reason);
  assert.equal(run.calls,0);
  assert.equal(run.messages.length,4);
  assert.equal(run.messages.find(m=>m.step==='reply').replyTo,run.messages.find(m=>m.step==='challenge').messageId);
  assert.equal(store.active.draft.id,f.p.draft.id);
  const before=f.stamp();
  c.save({...before,changes:{methods:'作者正在修改方法。\n\n保留空行。'}});
  await assert.rejects(c.decide({...f.choice(run),...before}),/更新/);
  const choose=f.choice(run);
  await assert.rejects(c.decide({...choose,adopt:false}),/采用/);
  assert.equal(store.active.draftHistory.length,f.p.draftHistory.length);
  const saved=await c.decide(choose);
  assert.equal(store.active.draft.id,saved.newId);
  assert.equal(sectionOf(store.active.draft,'methods').text,'作者正在修改方法。\n\n保留空行。');
  assert.match(sectionOf(store.active.draft,'results').text,/最大采样值/);
  assert.equal(linkedPassages(store.active).length,1);
  assert.equal(linkedPassages(store.active)[0].state,'current');
  assert.equal(linkedPassages(store.active)[0].calculation.stat,'peak');
  assert.deepEqual(canonicalDraft(store.active.draft),selectedArtifact(store.active,'writing').body.draft);
  assert.ok(!store.active.selected.review && !store.active.selected.archive);
  assert.deepEqual(await c.decide(choose),saved);
  const reloaded=new WritingCoordinator(new Store(f.dir));
  assert.deepEqual(await reloaded.decide(choose),saved);
  await assert.rejects(c.decide({...choose,reason:'更改同号决定'}),/相同决定/);
  assert.equal(store.active.draftHistory.length,f.p.draftHistory.length+1);
});

test('changed target, unknown citation, unsupported unit or number, outdated grant and cross-project edits are blocked',async t=>{
  const f=await writingFixture(t), {c,store}=f;
  const run=await f.run();
  assert.equal(run.status,'review',run.reason);
  const edit=f.choice(run,'edit');
  for (const [text,refs,re] of [['无证据结论',['R3'],/来源/],['高达 729 m。',['R1'],/数值/],
    [run.proposal.text.replace(' mm',' cm'),['R1'],/单位/]]) {
    await assert.rejects(c.decide({...edit,segments:[{text,refs}]}),re);
  }
  assert.throws(()=>c.save({...f.stamp(),projectId:'other',changes:{methods:'x'}}),/项目/);
  c.save({...f.stamp(),changes:{results:'作者已修改本段。'}});
  await assert.rejects(c.decide(f.choice(run)),/目标段落/);
  assert.equal(store.active.draft.id,f.p.draft.id);
  const inspection=await c.inspect(f.action(run));
  assert.match(inspection.issue,/目标段落/);
});

test('split/merge, surrogate pairs, exact spans across paragraphs and duplicate quotes are resolved conservatively',async t=>{
  const f=await writingFixture(t);
  let w=workingCopy(f.p);
  function change(methods) { w=changeWorking(f.p,w,{...f.stamp(),workRev:w.workRev,changes:{methods}}); }
  change('甲乙。\n中文📚。\n第三段。');
  const id=w.blocks.find(b=>b.sectionKey==='methods').blockId;
  const quote='中文📚。\n第三段';
  const a=makeAnchor(w,{section:'methods',start:4,end:4+quote.length,quote});
  assert.throws(()=>makeAnchor(w,{section:'methods',start:6,end:7,quote:'\ud83d'}),/重选/);
  change('甲\n乙。\n中文📚。\n第三段。');
  assert.equal(w.blocks.find(b=>b.sectionKey==='methods').blockId,id);
  assert.equal(resolveAnchor(w,a).start,5);
  change('甲乙。\n中文📚。\n第三段。');
  assert.equal(resolveAnchor(w,a).start,4);
  change('首段。\n额外一段。\n中文📚。\n第三段。\n中文📚。\n第三段。');
  assert.throws(()=>resolveAnchor(w,a),/多处/);
});

test('one-click grants isolate first turns, forward only the question, and route the proposal to the approved model',async t=>{
  const inputs=[];
  let paired=false, active=0;
  const f=await writingFixture(t,{respond:async ({provider,prompt,step})=>{
    inputs.push({provider,prompt,step});
    active++;
    if (active===2) paired=true;
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    return fixedReply(step);
  }},p=>{p.inference={port:8080,model:'test-local'};});
  f.store.update(s=>{s.settings.writing={allowCross:true,check:'loopback',challenge:'deepseek',writer:'loopback'};});
  const run=await f.run({mode:'cross',cross:true,materials:[f.card]});
  assert.equal(run.status,'review',run.reason);
  assert.ok(paired);
  assert.equal(run.calls,4);
  assert.equal(inputs[2].provider,'loopback');
  assert.equal(inputs[3].provider,'loopback');
  assert.ok(inputs.some(x=>x.provider==='deepseek'));
  for (const item of inputs) {
    assert.ok(!item.prompt.includes(f.p.id) && !item.prompt.includes(f.p.question) && !item.prompt.includes(f.p.name));
    assert.ok(!item.prompt.includes(f.p.datasets[0].digest));
  }
  assert.doesNotMatch(inputs[0].prompt+inputs[1].prompt,/判断 check|判断 challenge/);
  assert.match(inputs[2].prompt,/能否确认/);
  assert.doesNotMatch(inputs[2].prompt,/判断 check/);
  assert.match(inputs[3].prompt,/判断 reply/);
  assert.equal(run.messages[3].to,'author');
  assert.deepEqual(f.c.eventsSince({...f.action(run),since:2}).events.map(e=>e.sequence),run.events.slice(2).map(e=>e.sequence));
  assert.ok(f.c.eventsSince({...f.action(run),since:999}).snapshot);
});

test('bad receipts are quarantined, retry runs only the failed role, duplicate start does not spend twice',async t=>{
  const dispatched=[];
  const f=await writingFixture(t,{respond:async ({step})=>{
    dispatched.push(step);
    if (step==='check' && dispatched.filter(s=>s===step).length===1) return {...fixedReply(step),to:'outside'};
    return fixedReply(step);
  }});
  const r=await f.authorize({mode:'model',provider:'deepseek',materials:[f.card]});
  await Promise.all([f.c.run(f.action(r)),f.c.run(f.action(r))]);
  assert.equal(r.status,'failed');
  assert.equal(r.messages.length,1);
  assert.match(r.reason,/未授权/);
  await f.c.run({...f.action(r),retry:true});
  assert.equal(r.status,'review',r.reason);
  assert.equal(dispatched.filter(k=>k==='challenge').length,1);
  assert.equal(dispatched.filter(k=>k==='check').length,2);
  assert.equal(r.calls,5);
  assert.ok(r.messages.every(m=>m.to!=='outside'));
});

test('only local rules may read restricted materials, retry needs budget, transport failures stay unknown',async t=>{
  let n=0;
  const f=await writingFixture(t,{respond:async ({step})=>{n++;return fixedReply(step);}});
  const ai={mode:'model',provider:'deepseek'};
  await assert.rejects(f.authorize({...ai,materials:[{...f.card,localOnly:true}]}),/本地规则/);
  assert.equal(n,0);
  const r=await f.run({...ai,budget:{calls:2}});
  assert.equal(r.status,'failed');
  assert.equal(n,2);
  assert.match(r.reason,/次数/);
  f.c.io.respond=async()=>{throw new Error('connection lost');};
  const another=await f.run(ai);
  assert.equal(another.status,'uncertain');
  assert.equal(another.calls,2);
  await assert.rejects(f.c.run({...f.action(another),retry:true}),/重发/);
});

test('pause preserves receipts, resume skips completed work, cancel discards late answers and locks generation',async t=>{
  const {promise,resolve}=Promise.withResolvers();
  const f=await writingFixture(t,{respond:async({step})=>{await promise;return fixedReply(step);}});
  const r=await f.authorize({mode:'model',provider:'deepseek',materials:[f.card]});
  const go=f.c.run(f.action(r));
  await new Promise(done=>setImmediate(done));
  f.c.pause(f.action(r));
  resolve();
  await go;
  assert.equal(r.status,'paused');
  assert.equal(r.messages.length,2);
  const hold=Promise.withResolvers();
  f.c.io.respond=async({step})=>{await hold.promise;return fixedReply(step);};
  const resumed=f.c.run(f.action(r));
  await new Promise(done=>setImmediate(done));
  const old=f.action(r);
  f.c.cancel(old);
  hold.resolve();
  await resumed;
  assert.equal(r.messages.length,2);
  assert.equal(r.status,'cancelled');
  assert.equal(r.calls,3);
  assert.throws(()=>f.c.cancel(old),/代次/);
  assert.equal(f.store.active.draft.id,f.p.draft.id);
});

test('oversize content remains recoverable, stale windows merge independent paragraphs and reject conflicting edits',async t=>{
  const f=await writingFixture(t);
  const initial=f.stamp();
  const part=f.get().values.methods.split('\n');
  f.c.save({...initial,changes:{methods:['开头',...part.slice(1)].join('\n')}});
  f.c.save({...initial,changes:{methods:[...part.slice(0,-1),'末段'].join('\n')}});
  assert.equal(f.get().values.methods,['开头',...part.slice(1,-1),'末段'].join('\n'));
  assert.throws(()=>f.c.save({...initial,changes:{methods:'其他修改'}}),/相同段落/);
  f.c.save({...f.stamp(),changes:{discussion:'证'.repeat(12001)}});
  assert.deepEqual(f.get().over,['discussion']);
  await assert.rejects(f.c.decide({...f.stamp(),action:'save',decisionId:newId('decision')}),/12,000/);
  assert.equal(new WritingCoordinator(new Store(f.dir)).open(initial).work.values.discussion.length,12001);
  assert.equal(f.p.draft.id,f.store.active.draft.id);
});

test('manual receipts bind to a specific request, a new scope freezes the prior proposal and preserves dissent',async t=>{
  const f=await writingFixture(t), r=await f.run({mode:'manual',materials:[f.card]});
  assert.equal(r.status,'waiting');
  assert.equal(r.calls,0);
  const active=await f.c.inspect(f.action(r));
  assert.equal(active.manual.length,2);
  for (const q of active.manual) {
    const packet={...f.action(r),requestId:q.requestId,response:fixedReply(q.step),scopeHash:r.plan.scopeHash};
    await assert.rejects(f.c.manual({...packet,requestId:'bad'}),/编号/);
    await f.c.manual(packet);
    await assert.rejects(f.c.manual(packet),/编号/);
  }
  assert.equal(r.status,'paused');
  const next=await f.run({materials:[f.card]});
  assert.equal(r.status,'frozen');
  assert.equal(r.messages.length,2);
  await f.c.decide(f.choice(next,'defer'));
  assert.equal(next.status,'deferred');
  const last=await f.run();
  assert.equal(next.status,'frozen');
  await f.c.decide(f.choice(last,'reject'));
  assert.equal(last.status,'rejected');
  assert.equal(f.store.active.draft.id,f.p.draft.id);
});
