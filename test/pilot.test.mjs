import test from 'node:test';
import assert from 'node:assert/strict';
import {newProject} from '../src/domain.mjs';
import {calculatePilot, checkedPilot} from '../src/pilot.mjs';
import {addPilot, designStudy, studyPayload, analysisFor} from '../src/innovation.mjs';
import {deviationPercent, pilotForReview, reviewSections} from '../src/pilot-report.mjs';
import {pilotTools} from '../ui/pilot.mjs';
import {readWork} from '../src/workbench.mjs';

const base = {
  title:'风速翻倍时，动压比始终为四吗？', unit:'无量纲',
  raw:'v1,v2,密度比\n10,20,0.9\n10,20,1\n10,20,1.1',
  formula:'[密度比] * ([v2] / [v1])^2',expected:'4',tolerance:'0.2',
};

test('pilot independently refutes a constant ratio when only the second density changes',()=>{
  const a=calculatePilot(base);
  assert.deepEqual(a.checks.map(row=>row.value),[3.6,4,4.4]);
  assert.deepEqual(a.checks.map(row=>row.outside),[true,false,true]);
  const atBoundary=calculatePilot({...base,raw:'v1,v2,密度比\n10,20,0.95\n10,20,1.05'});
  assert.deepEqual(atBoundary.checks.map(row=>row.outside),[false,false]);
  assert.deepEqual(calculatePilot({...base,tolerance:0}).checks.map(row=>row.outside),[true,false,true]);
  assert.notEqual(a.digest,atBoundary.digest);
});
test('every pilot row must compute and non-numeric cells, oversized inputs and executable syntax fail closed',()=>{
  for (const patch of [
    {raw:base.raw+'\n0,20,0.8'}, {raw:base.raw+'\n10,,1.1'}, {raw:base.raw+'\n10,x,1.1'},
    {raw:base.raw+'\n10,20,1.1'.repeat(18)}, {tolerance:'-0.01'}, {expected:'NaN'},
    {raw:'v1,v2\n1,2'}, {formula:'[v1] * process.exit(0)'}, {formula:'1+1'},
  ]) assert.throws(()=>calculatePilot({...base,...patch}));
});
test('a trial is versioned, can be included by digest and never silently changes evidence, drafts or default model access',async()=>{
  const p=newProject({name:'控变量',question:base.title});
  p.provider='loopback'; p.inference={port:1234,model:'test'};
  const d=designStudy(p,{question:base.title});
  const first=addPilot(p,{...base,id:d.id});
  const again=addPilot(p,{...base,id:d.id,previous:first.digest});
  assert.equal(first,again);
  assert.equal(d.pilots.length,1);
  assert.equal(JSON.parse(studyPayload(p,d,true)).pilot,undefined);
  assert.equal(JSON.parse(studyPayload(p,d,false,first.digest)).pilot,undefined);
  const args={op:'materials',projectId:p.id,id:d.id,judge:true};
  const store={active:p,state:{settings:{}}};
  const normal=await readWork(store,args);
  const authorized=await readWork(store,{...args,pilotDigest:first.digest});
  assert.notEqual(authorized.digest,normal.digest);
  assert.equal(JSON.parse(authorized.payload).pilot.checks[2].value,4.4);
  assert.equal(JSON.parse(authorized.payload).pilot.raw,undefined);
  d.assessment={version:analysisFor(p,d).fingerprint};
  assert.equal(analysisFor(p,d).modelStale,false);
  const second=addPilot(p,{...base,expected:3,id:d.id,previous:first.digest});
  assert.equal(analysisFor(p,d).modelStale,true);
  assert.throws(()=>addPilot(p,{...base,id:d.id,previous:first.digest}),/新版本/);
  assert.throws(()=>studyPayload(p,d,true,first.digest),/试算版本/);
  assert.equal(d.pilots.length,2);
  assert.equal(p.evidence.length,0);
  assert.equal(p.draft,null);
  assert.equal(p.datasets.length,0);
  d.pilots[1].checks[0].value=99;
  assert.throws(()=>checkedPilot(d,second.digest),/复算/);
});

test('percentage deviations use the absolute target, handle zeros and overflow, and leave the signed pilot intact',()=>{
  const pilot=calculatePilot(base);
  const data=pilotForReview(checkedPilot({pilots:[pilot]},pilot.digest));
  assert.deepEqual(data.checks.map(c=>c.deviationPercent),[-10,0,10]);
  assert.equal(pilot.checks[0].deviationPercent,undefined);
  assert.equal(data.digest,pilot.digest);
  assert.equal(deviationPercent(-2,-4),50);
  assert.equal(deviationPercent(4,0),null);
  assert.equal(deviationPercent(0,-0),null);
  assert.equal(deviationPercent(Number.MAX_VALUE,Number.MIN_VALUE),null);
  assert.equal(deviationPercent(-Number.MAX_VALUE,Number.MAX_VALUE),-200);
  assert.equal(deviationPercent(NaN,1),null);
  assert.throws(()=>checkedPilot({pilots:[{...pilot,columns:['a','b','c']}]},pilot.digest),/复算/);
});

test('a model percentage mistake cannot overwrite the independent results or appear in a summary as an observation',()=>{
  const trial=calculatePilot(base);
  const assessment={pilotDigest:trial.digest,advice:'动压比偏离 -3.99% 和 +4.00%。',counter:'缺少实测验证。',next:'试加 ±8.0% 扰动 <img>'};
  const sections=reviewSections(assessment);
  assert.deepEqual(sections.inspect.map(x=>x.key),['advice','next']);
  assert.deepEqual(sections.visible.map(x=>x.key),['counter']);
  const d={assessment,pilots:[trial]};
  const ui=pilotTools({escape:s=>String(s).replaceAll('<','&lt;'),note:s=>s});
  const html=ui.review(d,false), at=html.indexOf('<details');
  assert.ok(at>0);
  assert.match(html.slice(0,at),/2 \/ 3 组超出容差/);
  assert.match(html.slice(0,at),/-10%.*\+10%/);
  assert.match(html.slice(0,at),/缺少实测验证/);
  assert.doesNotMatch(html.slice(0,at),/3\.99%|4\.00%|8\.0%/);
  assert.match(html.slice(at),/-3\.99%/);
  assert.doesNotMatch(html,/<img|<details[^>]*\bopen\b/);
  assert.doesNotMatch(ui.nextStep(d,false),/8\.0%/);
  assert.match(ui.review(d,true),/^<details[^>]*><summary>材料已变更/);
  assert.deepEqual(reviewSections({...assessment,advice:'高出百分之十',counter:'两倍',next:'约４０％'}).visible,[]);
  assert.equal(reviewSections({...assessment,pilotDigest:''}).visible.length,3);
});

test('an earlier model review identifies its own trial even after the author changes the prediction',()=>{
  const before=calculatePilot(base),after=calculatePilot({...base,expected:0});
  const d={pilots:[before,after],assessment:{pilotDigest:before.digest,advice:'请验证。'}};
  const ui=pilotTools({escape:String,note:String});
  assert.match(ui.review(d,true),/本机试算 · 第 1 版.*-10%/);
  assert.match(ui.nextStep(d,true),/第 2 版.*3 组超出容差/);
});
