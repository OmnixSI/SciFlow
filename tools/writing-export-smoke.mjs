// A self-contained desktop export check. A synthetic author decision is
// recorded only in an isolated exercise, never in an existing workspace.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {createCanvas} from '@napi-rs/canvas';
import {Store} from '../src/store.mjs';
import {hash,newId,selectedArtifact} from '../src/domain.mjs';
import {runStage} from '../src/workflow.mjs';
import {reviewFiles,publishReview} from '../src/paper-export.mjs';
import {exportProject,verifyBundle} from '../src/files.mjs';
import {WritingCoordinator} from '../src/writing/coordinator.mjs';
import {bridgeExercise} from '../test-support/writing-studies.mjs';
import {drawPlot} from '../ui/plots.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-writer-outputs-'));
const out=path.resolve(process.argv[2]||root);
fs.mkdirSync(out,{recursive:true});
try {
  const store=new Store(path.join(root,'research'));
  const {selection}=await bridgeExercise(store);
  const {projectId,baseDraftId,workRev}=selection;
  store.project(projectId,p=>{p.actor='SciFlow 导出演练';});
  const c=new WritingCoordinator(store);
  const plan=await c.preview({...selection,mode:'local',continuous:true});
  const run=await c.authorize({projectId,planId:plan.planId,scopeHash:plan.scopeHash,confirm:true});
  await c.run({projectId,runId:run.runId,generation:run.generation});
  assert.equal(run.status,'review',run.reason);
  assert.equal(run.calls,0);
  assert.equal(run.messages.length,4);
  assert.equal(plan.differences.find(r=>r.key==='speed_kmh').value,'0.216');
  const approved=await c.decide({projectId,baseDraftId,workRev,action:'accept',adopt:true,
    reason:'程序验收用的示范决定。分别按常规网格和加密候选记录核对取值。',
    generation:run.generation,proposalId:run.proposal.id,runId:run.runId,decisionId:newId('decision')});
  assert.notEqual(approved.newId,baseDraftId);
  const reopened=new Store(store.root);
  assert.equal(reopened.active.draft.id,approved.newId);
  const again=new WritingCoordinator(reopened);
  assert.equal(again.open({projectId}).runs[0].status,'accepted');
  const author=reopened.active;
  const canvas=createCanvas(980,456);
  drawPlot(canvas,selectedArtifact(author,'figure').body.figure);
  const image={artifactId:author.selected.figure,png:canvas.toDataURL('image/png')};
  const files=await reviewFiles(reopened,author,image);
  const audit=JSON.parse(files['审阅依据.json']);
  assert.equal(audit.draftId,approved.newId);
  assert.equal(audit.draftChecksum,approved.checksum);
  assert.equal(audit.passages.length,2);
  const word=await JSZip.loadAsync(files['论文审阅稿.docx'],{checkCRC32:true});
  const xml=await word.file('word/document.xml').async('string');
  const text=xml.replace(/<[^>]+>/g,'');
  const deck=await JSZip.loadAsync(files['学术汇报.pptx'],{checkCRC32:true});
  const notes=(await Promise.all(deck.file(/ppt\/notesSlides\/notesSlide\d+\.xml$/)
    .map(f=>f.async('string')))).join('\n').replace(/<[^>]+>/g,'');
  const docs=publishReview(out,files);
  for (const stage of ['review','archive']) {
    await runStage(reopened,projectId,stage,{autoPick:true},{progress(){}},new AbortController().signal);
  }
  const dir=exportProject(reopened,reopened.active,out,image);
  const verified=verifyBundle(dir);
  const sources=audit.passages.map((item,i)=>{
    const filename='data/'+item.datasetId+'.csv';
    const {row,values}=item.calculation;
    assert.equal(hash(files[filename]),item.digest);
    assert.equal(row,item.source.row);
    assert.equal(row,i?1:403);
    assert.ok(Math.abs(Number(values.find(v=>v.key==='speed_kmh').value)-(i?361.224:361.44))<1e-10);
    assert.equal(item.statement,run.proposal.ops[i].text);
    assert.ok(text.includes(item.statement),'Word sentence');
    assert.ok(notes.includes(item.statement),'Presentation notes');
    for (const ext of ['html','md']) assert.ok(fs.readFileSync(path.join(dir,'稿件.'+ext),'utf8').includes(item.statement),ext);
    return {row,filename,statement:item.statement};
  });
  assert.ok(text.includes('本节参考依据'));
  console.log(JSON.stringify({version:'0.8.0',receiptCount:run.messages.length,calls:run.calls,
    digest:approved.checksum,sources,verified,review:path.basename(docs),archive:path.basename(dir)},null,2));
} finally {
  fs.rmSync(root,{recursive:true,force:true});
}
