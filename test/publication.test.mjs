import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import JSZip from 'jszip';
import { createCanvas } from '@napi-rs/canvas';
import { Store } from '../src/store.mjs';
import { selectedArtifact, hash } from '../src/domain.mjs';
import { stages } from '../src/flow.mjs';
import { demoProject, exportProject, verifyBundle } from '../src/files.mjs';
import { listSkills, skillSource, chooseSkill } from '../src/modules.mjs';
import { claudeHandoffPrompt, prepareClaudeHandoff, runStage } from '../src/workflow.mjs';
import { paperChecks } from '../src/paper-plan.mjs';
import { figureHandoff, figureTools } from '../src/figure-handoff.mjs';
import { paperFromProject, reviewFiles, publishReview } from '../src/paper-export.mjs';
import { drawPlot } from '../ui/plots.mjs';

async function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-paper-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  const p = demoProject(store);
  p.links.push({ from: p.methods[0].id, to: p.methods[1].id, reason: '同温度', test: '同一工况' });
  p.protocol = { id: 'plan', plan: '按配对工况比较两组绝对误差。' };
  store.update(s => { s.projects.push(p); s.active = p.id; });
  for (const { id } of stages) {
    if (id === 'writing') {
      const task = prepareClaudeHandoff(store, p.id, id, { kind: 'product' });
      const prompt = claudeHandoffPrompt(store, store.active, task);
      assert.match(prompt, /发布会原则/);
      assert.match(prompt, /anti-defensive-writing/);
    }
    await runStage(store, p.id, id, { autoPick: true }, { progress() {}, key() {} }, new AbortController().signal);
  }
  const canvas = createCanvas(980, 456);
  drawPlot(canvas, selectedArtifact(store.active, 'figure').body.figure);
  return { dir, store, image: { artifactId: store.active.selected.figure, png: canvas.toDataURL('image/png') } };
}

test('paired evidence and the same draft reach Word, slides, archive and external figure handoff', async t => {
  const { dir, store, image } = await project(t);
  const p = store.active;
  assert.equal(paperChecks(p).length, 9);
  assert.deepEqual(paperChecks(p).filter(c => !c.ok), []);
  assert.match(p.draft.abstract, /2.73033 mm 和 5.41262 mm/);
  const files = await reviewFiles(store, p, image);
  const word = await JSZip.loadAsync(files['论文审阅稿.docx'], { checkCRC32: true });
  assert.match(await word.file('word/document.xml').async('string'), /修正误差与基线误差/);
  const deck = await JSZip.loadAsync(files['学术汇报.pptx'], { checkCRC32: true });
  assert.ok((await deck.file('ppt/slides/slide1.xml').async('string')).includes(p.draft.title));
  const audit = JSON.parse(files['审阅依据.json']);
  assert.equal(audit.draftId, p.draft.id);
  assert.equal(audit.skills.supplements[0].id, 'academic-anti-defensive-writing');
  for (const tool of figureTools) {
    const task = figureHandoff(p, tool.id);
    assert.ok(task.includes(audit.data.digest) && task.includes('baseline_error_mm'));
  }
  const folder = publishReview(dir, files);
  const sums = fs.readFileSync(path.join(folder, 'SHA256SUMS.txt'), 'utf8');
  for (const [name, bytes] of Object.entries(files)) assert.ok(sums.includes(hash(bytes) + '  ' + name));
  assert.throws(() => publishReview(dir, { '../wrong': 'x' }), /文件名/);
  assert.equal(fs.readdirSync(dir).filter(name => name.includes('.partial-')).length, 0);
  const bundle = exportProject(store, p, dir);
  assert.ok(verifyBundle(bundle) >= 6);
  for (const ext of ['md', 'html']) {
    assert.match(fs.readFileSync(path.join(bundle, '稿件.' + ext), 'utf8'), /摘要.*关键词.*结论/s);
  }
});

test('a stale figure, a detached results paragraph or a changed skill cannot silently replace reviewed evidence', async t => {
  const { store, image } = await project(t);
  const old = structuredClone(store.active);
  assert.throws(() => paperFromProject(old, { ...image, artifactId: 'previous' }), /重新生成/);
  old.draft.sections.find(s => s.key === 'results').refs = [];
  assert.throws(() => paperFromProject(old, image), /结果段/);
  const all = listSkills(store);
  assert.equal(all.filter(s => s.active).length, 6);
  for (const s of all) assert.equal(hash(skillSource(store, s.id)), s.digest);
  chooseSkill(store, 'academic-paper-polisher', 'supplement');
  assert.equal(store.active.draft.stale, true);
  assert.throws(() => paperFromProject(store.active, image), /更新稿件/);
  assert.throws(() => chooseSkill(store, 'academic-paper-argument-reconstructor', 'supplement'), /最多/);
  chooseSkill(store, 'academic-paper-polisher', 'primary');
  assert.equal(listSkills(store).find(s => s.stage === 'writing' && s.active).id, 'academic-paper-polisher');
});
