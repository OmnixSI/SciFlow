import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hash } from '../src/domain.mjs';
import { stages } from '../src/flow.mjs';
import { demoProject, exportProject, verifyBundle } from '../src/files.mjs';
import { confirmEvidence, recordReviewDecision } from '../src/research-decisions.mjs';
import { Store } from '../src/store.mjs';
import { runStage } from '../src/workflow.mjs';

async function fixture(t, { automatic = true, withImage = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-verify-evidence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root);
  const p = demoProject(store);
  p.guidedReview = true;
  p.machineArchive = automatic;
  p.searches.push({ query: 'bridge', results: 1 });
  const title = 'Bridge & train <script>bad()</script> [link](javascript:bad)';
  p.papers = [{ id: 'p1', title, authors: ['Lei Liu', 'A. Kim'], year: 2021, venue: '桥梁研究',
    doi: '10.1234/beam(1)', knowledgeId: 'k1', status: '纳入', reason: '可回查' }];
  const excerpt = '恒速移动荷载下的跨中位移。';
  const digest = store.putBlob(Buffer.from('第 1 页\n引言\n\n第 2 页\n' + excerpt));
  // The bundle verifier checks the original bytes and the corresponding extracted text independently.
  const attachment = { digest: store.putBlob(Buffer.from('opaque test attachment')), extension: '.pdf' };
  p.evidence = [{ id: 'ev-1', title, paperId: 'p1', knowledgeId: 'k1', auto: automatic, digest, attachment,
    relation: '方法', doi: p.papers[0].doi, url: 'javascript:bad()', locator: 'PDF 第 2 页 · 第 1 句', excerpt }];
  const decision = confirmEvidence(p, { criteria: '可回到原件', coverage: '仅适用于记录工况' });
  decision.auto = automatic;
  p.links.push({ from: p.methods[0].id, to: p.methods[1].id, reason: '单位一致', test: '同工况配对' });
  p.protocol = { id: 'plan', plan: '按相同工况配对' };
  p.plot = { dataId: p.datasets[0].id, x: 'temperature_c', y: 'corrected_error_mm', xUnit: '°C', yUnit: 'mm' };
  store.update(state => { state.active = p.id; state.projects.push(p); });
  for (const stage of stages) {
    if (stage.id === 'archive') store.project(p.id, live => {
      const review = recordReviewDecision(live, { reviewId: live.selected.review,
        decision: 'approve', checked: 'on', reason: '已核对来源' });
      review.auto = automatic;
    });
    await runStage(store, p.id, stage.id, { autoPick: true }, { progress() {} }, new AbortController().signal);
  }
  const image = withImage ? { artifactId: store.active.selected.figure,
    png: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' } : null;
  const dir = exportProject(store, store.active, root, image);
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  function replace(name, data) {
    fs.writeFileSync(path.join(dir, name), data);
    const manifest = JSON.parse(read('manifest.json'));
    Object.assign(manifest.files.find(f => f.path === name), { sha256: hash(data), bytes: Buffer.byteLength(data) });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  }
  return { dir, read, replace, project: store.active };
}

test('automatic manuscript presents traceable numbered references, escaped text and the exported figure', async t => {
  const { dir, read } = await fixture(t, { withImage: true });
  assert.ok(verifyBundle(dir));
  const html = read('稿件.html'), md = read('稿件.md');
  for (const content of [html, md]) {
    assert.match(content, /自动初筛.*自动核验/);
    assert.match(content, /Lei Liu、A. Kim · 2021/);
    assert.match(content, /PDF 第 2 页/);
    assert.match(content, /恒速移动荷载下的跨中位移。/);
    assert.match(content, /https:\/\/doi.org\/10.1234\/beam%281%29/);
    assert.match(content, /evidence\/ev-1.pdf#page=2/);
    assert.doesNotMatch(content, /<script>|href="javascript:/);
  }
  assert.match(html, /href="#ref-1"/);
  assert.match(html, /id="ref-1"/);
  assert.match(html, /<img src="图件.png"/);
  assert.doesNotMatch(md, /\[link\]\(javascript:/);
  assert.match(md, /\(#ref-1\)/);
  assert.match(md, /\(图件.png\)/);
});

test('legacy guided manuscripts retain the previous rendering without referencing a missing figure', async t => {
  const { dir, read } = await fixture(t, { automatic: false });
  assert.ok(verifyBundle(dir));
  assert.match(read('稿件.md'), /## 证据索引/);
  assert.doesNotMatch(read('稿件.html'), /自动核验|图件.png/);
});

test('a rewritten file manifest cannot hide changed attachments, extractions, data or handoffs', async t => {
  const { dir, replace, read, project } = await fixture(t);
  assert.doesNotMatch(read('稿件.html'), /图件.png/);
  for (const [name, reason] of [
    ['evidence/ev-1.pdf', /证据附件/], ['evidence/ev-1.extract.txt', /证据正文/],
    ['data/' + project.datasets[0].id + '.csv', /CSV/], ['稿件.md', /归档稿件/],
  ]) {
    const before = read(name);
    replace(name, 'replaced');
    assert.throws(() => verifyBundle(dir), reason);
    replace(name, before);
  }
  const changed = structuredClone(project);
  changed.artifacts[0].body.summary += '改写';
  replace('研究记录.json', JSON.stringify(changed));
  assert.throws(() => verifyBundle(dir), /阶段产物/);
  const handoff = structuredClone(project);
  handoff.artifacts[1].inputs[0].checksum = 'stale';
  replace('研究记录.json', JSON.stringify(handoff));
  assert.throws(() => verifyBundle(dir), /上游交接/);
  project.evidence[0].locator = 'PDF 第 1 页 · 第 1 句';
  replace('研究记录.json', JSON.stringify(project));
  assert.throws(() => verifyBundle(dir), /摘录无法定位/);
});
