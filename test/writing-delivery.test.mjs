import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { createCanvas } from '@napi-rs/canvas';
import { drawPlot } from '../ui/plots.mjs';
import { newId,selectedArtifact,hash } from '../src/domain.mjs';
import { runStage } from '../src/workflow.mjs';
import { linkedPassages,reviewClip,clipImpact } from '../src/clips.mjs';
import { exportProject, verifyBundle } from '../src/files.mjs';
import { reviewFiles, paperFromProject } from '../src/paper-export.mjs';
import { verifyDraftSnapshot,withCitations } from '../src/publication-links.mjs';
import { archiveSnapshot } from '../src/handoff.mjs';
import { writingFixture } from '../test-support/writing.mjs';
import { validatePatch } from '../src/writing/verification.mjs';

const stage=(f,id)=>runStage(f.store,f.p.id,id,{autoPick:true},{progress(){}},new AbortController().signal);
function plot(p) {
  const canvas=createCanvas(980,456);
  drawPlot(canvas,selectedArtifact(p,'figure').body.figure);
  return {artifactId:p.selected.figure,png:canvas.toDataURL('image/png')};
}
function editRecord(dir,change) {
  const name='研究记录.json';
  const file=path.join(dir,name);
  const data=JSON.parse(fs.readFileSync(file));
  change(data);
  const raw=Buffer.from(JSON.stringify(data,null,2));
  fs.writeFileSync(file,raw);
  const manifest=path.join(dir,'manifest.json');
  const list=JSON.parse(fs.readFileSync(manifest));
  Object.assign(list.files.find(x=>x.path===name),{sha256:hash(raw),bytes:raw.length});
  fs.writeFileSync(manifest,JSON.stringify(list));
}

test('accepted sentence, clip index, Word, slides, audit and bundle agree and a rehashed wrong row fails verification',async t=>{
  const f=await writingFixture(t);
  const {c,store}=f;
  const ignored=await f.run({materials:[f.card],section:'discussion'});
  await c.decide({...f.choice(ignored,'reject'),reason:'不应公开的拒绝理由'});
  const first=await f.run({materials:[f.card],section:'introduction'});
  await c.decide({...f.choice(first,'edit'),segments:[{text:'此处按同一工况比较。',refs:['R1']}]});
  const r=await f.run();
  const decision=await c.decide(f.choice(r));
  const p=store.active;
  const image=plot(p);
  const files=await reviewFiles(store,p,image);
  const audit=JSON.parse(files['审阅依据.json']);
  assert.equal(audit.decisionId,decision.decisionId);
  assert.equal(audit.draftChecksum,decision.checksum);
  assert.equal(audit.passages.length,2);
  assert.equal(audit.passages[1].statement,r.proposal.text);
  assert.equal(audit.passages[1].calculation.row,audit.passages[1].source.row);
  assert.equal(hash(files['data/'+audit.passages[1].datasetId+'.csv']),audit.passages[1].digest);
  const word=await JSZip.loadAsync(files['论文审阅稿.docx'],{checkCRC32:true});
  const xml=await word.file('word/document.xml').async('string');
  const plain=xml.replace(/<[^>]+>/g,'');
  assert.match(plain,/此处按同一工况比较\[1\]。/);
  assert.ok(plain.includes(r.proposal.text));
  const deck=await JSZip.loadAsync(files['学术汇报.pptx'],{checkCRC32:true});
  assert.ok(deck.file('ppt/slides/slide1.xml'));
  const tampered=structuredClone(p);
  tampered.draft.title+='串改';
  assert.throws(()=>paperFromProject(tampered,image),/正文与写作产物/);
  tampered.draft=structuredClone(p.draft);
  tampered.passageLinks.find(l=>l.draftId===decision.newId && l.calculation).calculation.values[0].value='42';
  await assert.rejects(reviewFiles(store,tampered,image),/复算结果/);
  assert.doesNotMatch(JSON.stringify(archiveSnapshot(p)),/不应公开的拒绝理由/);
  await stage(f,'review');
  await stage(f,'archive');
  const dir=exportProject(store,store.active,f.dir,image);
  assert.ok(verifyBundle(dir)>5);
  const md=fs.readFileSync(path.join(dir,'稿件.md'),'utf8');
  assert.ok(md.includes('此处按同一工况比较\\[1\\]。'));
  const html=fs.readFileSync(path.join(dir,'稿件.html'),'utf8');
  assert.ok(html.includes('此处按同一工况比较[1]。'));
  assert.ok(html.includes(r.proposal.text));
  editRecord(dir,p=>{p.passageLinks.find(l=>l.calculation).calculation.row++;});
  assert.throws(()=>verifyBundle(dir),/复算结果/);
});

test('new versions retain earlier citations, restoration creates a fresh draft, revoked evidence blocks export',async t=>{
  const f=await writingFixture(t), {c,store}=f;
  const r=await f.run(), saved=await c.decide(f.choice(r));
  const link=linkedPassages(store.active)[0];
  const next=await f.run();
  await assert.rejects(c.decide(f.choice(next)),/替换/);
  await c.decide({...f.choice(next),replaceLinks:true});
  assert.equal(linkedPassages(store.active).length,1);
  const restore=await c.decide({...f.stamp(),action:'restore',restoreId:saved.newId,decisionId:newId('decision')});
  assert.notEqual(saved.newId,restore.newId);
  assert.equal(linkedPassages(store.active)[0].parent,link.id);
  verifyDraftSnapshot(store.active,store);
  const pending=await f.run({materials:[{kind:'clip',id:link.clipId}]});
  store.project(f.p.id,p=>reviewClip(p,{id:link.clipId,status:'withdrawn',reason:'已撤回',impact:clipImpact(p,link.clipId).checksum}));
  assert.equal(linkedPassages(store.active)[0].state,'withdrawn');
  assert.throws(()=>verifyDraftSnapshot(store.active,store),/依据/);
  await assert.rejects(c.decide(f.choice(pending)),/原文|撤回|版本/);
  assert.equal(store.active.draft.id,restore.newId);
});

test('observation does not imply statistical significance, causality or equivalence',()=>{
  const a={id:'R1',text:'参与者自行选择媒介，纸质组得分较高。'};
  const b={id:'R2',text:'随机分组后未观察到明确差异。',relation:'counter'};
  const bad=(text,refs=[b])=>validatePatch([{text,refs:refs.map(p=>p.id)}],refs);
  assert.throws(()=>bad('随机分组后未观察到显著差异。'),/统计检验/);
  assert.throws(()=>bad('纸质阅读提高了成绩。',[a]),/因果/);
  assert.throws(()=>bad('未检出差异，因此等效。'),/等效/);
  assert.throws(()=>validatePatch([{text:a.text,refs:['R1']}],[a,b]),/反例/);
});

test('new Word and archive text labels section-level references without attributing the final sentence to them',async t=>{
  const {store,card}=await writingFixture(t);
  const sect={key:'introduction',refs:[card.id],text:'背景与方法。\n一句待证假设。'};
  const citation=id=>{assert.equal(id,card.id);return 1;};
  assert.equal(withCitations(store.active,sect,citation),'背景与方法。\n一句待证假设[1]。');
  const project=structuredClone(store.active);
  project.draft.decisionId='new-draft';
  assert.equal(withCitations(project,sect,citation),sect.text+'\n本节参考依据 [1]');
});
