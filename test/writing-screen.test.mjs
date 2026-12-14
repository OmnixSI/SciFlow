// Thirty deterministic scheduling exercises. Deliberately not a model
// quality score: all three responsibilities receive controlled responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { linkedPassages } from '../src/clips.mjs';
import { verifyDraftSnapshot } from '../src/publication-links.mjs';
import { sectionOf } from '../src/writing/text.mjs';
import { rowSentence } from '../src/writing/verification.mjs';
import { writingFixture } from '../test-support/writing.mjs';
import { manualComparison } from '../test-support/writing-comparison.mjs';

import { comparisons, comments } from '../test-support/writing-prompts.mjs';

test('30 scoped handoffs across data, literature and reviewer revisions without intermediate relaying',async t=>{
  const activity=[], paired=[];
  let first;
  const f=await writingFixture(t,{
    event:event=>activity.push(event),
    respond:async({prompt,step})=>{
      const input=JSON.parse(prompt.split('\n').at(-1));
      const {evidence,replies}=input;
      if (step==='check') first=input;
      const refs=evidence.map(e=>e.id);
      if (['check','challenge'].includes(step)) assert.equal(replies.length,0);
      if (step==='reply') assert.equal(replies[0].question,'有哪些边界条件？');
      if (step==='patch') assert.equal(replies.length,3);
      return {summary:'本次据登记材料核对。',refs,limits:['适用于所述条件。'],
        ...(step==='challenge'?{question:'有哪些边界条件？'}:{}),
        ...(step==='patch'?{segments:evidence.map(e=>({text:e.data?rowSentence(e):e.text,refs:[e.id]}))}:{})};
    },
  });
  f.store.project(f.p.id,p=>{
    comparisons.forEach(([title,a,b],i)=>[a,b].forEach((claim,j)=>p.evidence.push({
      id:'ev-'+i+'-'+j,title:'虚构教学摘录 · '+title,excerpt:claim+'。',locator:'教学第 '+(j+1)+' 段',relation:j?'反证':'背景'})));
    comments.forEach((text,i)=>p.comments.push({id:'comment-'+i,text,section:'methods',response:'',requiresCheck:true,draftId:p.draft.id}));
  });
  const ready={data:0,literature:0,revision:0},failures=[];
  const t0=performance.now();
  for (const group of Object.keys(ready)) for (let i=0;i<10;i++) {
    const data=group!=='literature', reviewer=group==='revision';
    const materials=data ? [{kind:'row',id:f.peak.id,row:1+i+(reviewer?10:0),
      columns:[reviewer?'baseline_error_mm':'corrected_error_mm','temperature_c']}] :
      [0,1].map(j=>({kind:'card',id:'ev-'+i+'-'+j}));
    const form={mode:'model',provider:'deepseek',materials,section:reviewer?'methods':data?'results':'discussion',
      intent:reviewer?'comment':data?'check':'counter',instruction:reviewer?comments[i]:'保留适用条件。',
      ...(reviewer?{commentId:'comment-'+i}:{})};
    const r=await f.run(form);
    if (r.status!=='review') {
      failures.push([group,i,r.status,r.reason]);
      continue;
    }
    const events=activity.filter(e=>e.runId===r.runId);
    assert.equal(events.filter(e=>e.type==='scope.authorized').length,1);
    assert.equal(events.filter(e=>e.type==='receipt.accepted').length,4);
    assert.equal(events.filter(e=>e.type==='review.required').length,1);
    assert.ok(events.every(e=>!['paused','waiting','uncertain','failed','interrupted'].includes(e.status)));
    assert.equal(r.calls,4);
    const baseline=await manualComparison({selection:first,evidence:first.evidence,suggested:r.proposal.text,settings:f.store.state.settings});
    paired.push({group,legacy:baseline.relays,legacyCalls:baseline.calls,automatic:r.status==='review'?0:1,calls:r.calls});
    const result=await f.c.decide({...f.choice(r),replaceLinks:true});
    if (reviewer) {
      assert.equal(result.commentId,form.commentId);
      assert.ok(!f.store.active.comments[i].closedAt);
    }
    const p=f.store.active;
    assert.ok(sectionOf(p.draft,form.section).text.startsWith(r.proposal.text));
    assert.equal(linkedPassages(p).filter(l=>l.section===form.section && l.state==='current').length,materials.length);
    if (!data) assert.ok(linkedPassages(p).some(l=>l.relation==='counter'));
    verifyDraftSnapshot(p,f.store);
    ready[group]++;
  }
  const total=key=>paired.reduce((sum,pair)=>sum+pair[key],0);
  t.diagnostic(JSON.stringify({ready,failures,transport:'controlled JSON',paired:paired.length,
    relays:[total('legacy'),total('automatic')],calls:[total('legacyCalls'),total('calls')],ms:Math.round(performance.now()-t0)}));
  assert.deepEqual([total('legacy'),total('automatic'),total('legacyCalls'),total('calls')],[60,0,120,120]);
  assert.deepEqual(failures,[]);
  assert.deepEqual(ready,{data:10,literature:10,revision:10});
});
