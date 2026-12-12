import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { demoProject } from '../src/files.mjs';
import { designStudy, discussIdeas, runInvestigation, scoreRecord, judgeNovelty,
  acceptDirection, analysisFor, importNeighbour, getInvestigation } from '../src/innovation.mjs';
import { queryIndex, combineNeighbours } from '../src/literature-index.mjs';
const signal = new AbortController().signal;
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-discovery-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=new Store(dir);
  const p=demoProject(store);
  p.evidence[0].doi='10.1234/bridge';
  p.evidence[0].title='Temperature correction and bridge monitoring';
  p.evidence[0].locator='第 2 页';
  store.update(s=>{s.active=p.id;s.projects.push(p);});
  const form={question:'桥面温度修正对误差有多大影响',comparison:'固定基线',resources:'本地求解器',endpoint:'留出误差',
    rights:'available',data:'21 组',time:'2 天',queries:'温度修正\nbridge temperature\ncorrection failure',
    from:1990,to:2026,limit:6,budget:10};
  const create=x=>store.project(p.id,live=>designStudy(live,{...form,...x}));
  return {p,store,create,form};
}

test('three offline rounds rank evidence, preserve boundaries, require human comparison, and never call a remote model',async t=>{
  const {p,store,create}=fixture(t);
  const d=create({});let ranked=0;
  const io={semantic:async(q,items)=>{ranked++;return new Map(items.map(item=>[item.key,0.82]));},
    fetch:()=>assert.fail('network'),ask:()=>assert.fail('third-party AI')};
  await runInvestigation(store,p.id,d.id,{},io,signal);
  const report=getInvestigation(store.active,d.id);
  assert.equal(ranked,3);
  assert.equal(report.log.length,3);
  assert.equal(report.records.length,1);
  assert.equal(report.records[0].evidenceId,p.evidence[0].id);
  assert.equal(report.status,'done');
  assert.equal(analysisFor(store.active,report).novelty,'资料不足');
  assert.ok(report.directions.length>=2);
  const pick=report.records[0];
  const form={id:report.id,recordId:pick.id,object:'已有',approach:'不同',metric:'未说明',result:'部分增量',reason:'研究对象相同，留出策略不同。'};
  assert.throws(()=>scoreRecord(store.active,{...form,metric:'未读到'}),/未读到/);
  assert.throws(()=>scoreRecord(store.active,{...form,result:'本轮未见相同设计'}),/差异/);
  assert.throws(()=>scoreRecord(store.active,{...form,approach:'已有',metric:'已有'}),/差异/);
  scoreRecord(store.active,form);
  assert.equal(analysisFor(store.active,report).novelty,'部分增量');
  assert.throws(()=>acceptDirection(store.active,{id:d.id,directionId:report.directions[0].id}),/本人/);
  acceptDirection(store.active,{id:d.id,directionId:report.directions[0].id,reason:'本人确认数据边界和反例，先小试。'});
  assert.equal(store.active.question,report.directions[0].title);
  assert.equal(store.active.selected.topic,undefined);
});

const work={id:'https://openalex.org/W123',doi:'https://doi.org/10.1234/bridge',
  title:'Temperature correction and bridge monitoring',publication_year:2004,referenced_works:['https://openalex.org/W456']};
test('fixed scholarly index clients distinguish retracted metadata, citations and invalid or missing results',async()=>{
  const plan={from:1990,to:2026,limit:5};
  const get=async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(new URL(url).hostname,'api.openalex.org');
    return Response.json({results:[{...work,is_retracted:true}]});
  };
  const rows=await queryIndex(get,'OpenAlex','moving load',plan,signal);
  assert.ok(rows[0].retracted);
  assert.equal(rows[0].doi,'10.1234/bridge');
  await assert.rejects(queryIndex(get,'cites','https://invalid.invalid/',plan,signal),/标识/);
  await assert.rejects(queryIndex(async()=>new Response('',{status:429}),'Crossref','test',plan,signal),/429/);
  await assert.rejects(queryIndex(async()=>Response.json({}),'Semantic Scholar','test',plan,signal),/格式/);
  assert.equal((await queryIndex(async()=>Response.json({message:{items:[]}}),'Crossref','test',plan,signal)).length,0);
  const all=[];
  combineNeighbours(all,rows,1);
  combineNeighbours(all,[{...rows[0],doi:'10.1111/different',title:rows[0].title}],2);
  assert.equal(all.length,2);
  assert.equal(all[1].relatedVersion,all[0].id);
});

test('online expansion needs a confirmed query plan and retries only individual failed sources',async t=>{
  const {p,store,create}=fixture(t);
  const d=create({online:true});
  const seen=[];
  let down=true;
  const io={fetch:async url=>{
    const u=new URL(url);seen.push(u);
    if(u.hostname==='api.openalex.org'){
      const filter=u.searchParams.get('filter');
      return Response.json({results:[filter?.includes('cites:')?{...work,doi:'10.1234/new',title:'Citing paper'}:work]});
    }
    if(u.hostname==='api.semanticscholar.org')return Response.json({data:[]});
    assert.equal(u.hostname,'api.crossref.org');
    return down?new Response('',{status:429}):Response.json({message:{items:[]}});
  }};
  const run=approval=>runInvestigation(store,p.id,d.id,{approval},io,signal);
  await assert.rejects(run(),/确认/);
  assert.equal(seen.length,0);
  await run(d.fingerprint);
  const r=getInvestigation(store.active,d.id);
  assert.equal(r.status,'partial');
  assert.ok(r.log.some(x=>x.status==='failed' && x.error.includes('429')));
  assert.ok(r.log.some(x=>x.index==='Semantic Scholar' && !x.hits && x.status==='done'));
  assert.equal(r.records.length,2);
  assert.ok(seen.some(u=>u.searchParams.get('filter')?.includes('cites:W123')));
  assert.ok(seen.some(u=>u.searchParams.get('filter')?.includes('W456')));
  const n=seen.length; down=false;
  await run(d.fingerprint);
  const done=getInvestigation(store.active,d.id);
  assert.ok(seen.length>n);
  assert.ok(seen.slice(n).every(u=>u.hostname==='api.crossref.org'));
  assert.equal(done.status,'done');
  const before=seen.length;
  await run(d.fingerprint);
  assert.equal(seen.length,before);
  const result=done.records.find(r=>r.doi==='10.1234/new');
  assert.throws(()=>scoreRecord(store.active,{id:d.id,recordId:result.id,result:'高度重合',reason:'只看标题'}),/原文/);
  importNeighbour(store.active,{id:d.id,recordId:result.id});
  assert.equal(store.active.papers.length,1);
  assert.equal(store.active.papers[0].status,'待精读');
  assert.equal(store.active.evidence.length,1);
});

test('model directions and feasibility report are restricted to authorized inputs and returned source IDs',async t=>{
  const {p,form,store,create}=fixture(t);
  store.project(p.id,x=>{x.provider='deepseek';x.topicNote='PRIVATE_NOTE';});
  const d=create({rights:'missing'});
  const ask=async prompt=>{
    assert.doesNotMatch(prompt,/PRIVATE_NOTE/);
    return {directions:['预报','测量'].map(title=>({title,gap:'缺口',pilot:'小试',falsifier:'反向',keywords:'bridge'})),
      advice:'先核对数据权限',counter:'未覆盖近邻',next:'试算',refs:['unknown']};
  };
  await assert.rejects(discussIdeas(store,p.id,d.id,{}, {ask},signal),/授权/);
  await discussIdeas(store,p.id,d.id,{authorized:true}, {ask},signal);
  await runInvestigation(store,p.id,d.id,{}, {},signal);
  await judgeNovelty(store,p.id,d.id,{authorized:true},{ask},signal);
  const r=getInvestigation(store.active,d.id);
  assert.equal(r.directions[0].title,'预报');
  assert.equal(r.assessment.refs.length,0);
  assert.equal(analysisFor(store.active,r).decision,'先补条件');
  assert.equal(r.question,form.question);
  assert.equal(store.active.question,p.question);
});
