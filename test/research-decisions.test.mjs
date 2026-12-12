import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hash, newProject } from '../src/domain.mjs';
import { datasetFromBytes, exportProject, verifyBundle } from '../src/files.mjs';
import { comparePairedColumns, comparisonResultLines } from '../src/group-comparison.mjs';
import { activeEvidenceDecision, activeReviewDecision, confirmEvidence, inspectResearchDraft,
  recordReviewDecision, recordScreening, usableEvidence } from '../src/research-decisions.mjs';
import { Store } from '../src/store.mjs';
import { stageWait } from '../src/workflow.mjs';

const csv = 'u,z\n1,1\n2,2\n3,3\n4,4\n5,5\n6,6\n7,7\n8,8\n9,9\n10,\n';
const plot = { x: 'u', xUnit: 'm/s', y: 'z', yUnit: 'm/s²', comparison: { minGroup: 3 } };
const grouped = comparePairedColumns(csv, plot);

function research() {
  const project = newProject({ name: '风致响应', guided: 'on', actor: '研究者',
    question: '响应是否较大？', hypothesis: '高组响应的中位数较大。' });
  project.searches.push({ query: 'Bridge observations', results: 2 });
  project.papers.push(
    { id: 'a', title: '保留的资料', doi: '10.1234/paper.a', status: '待精读' },
    { id: 'b', title: '范围外的资料', doi: '10.1234/paper.b', status: '待精读' },
  );
  project.evidence.push(
    { id: 'ea', doi: 'https://doi.org/10.1234/PAPER.A', locator: '表 1', excerpt: '方法与单位。', relation: '方法' },
    { id: 'eb', paperId: 'b', doi: '10.1234/paper.b', locator: '图 2', excerpt: '范围外。' },
  );
  return project;
}

const coverage = '保存自同一场风暴的配对观察，各组差异仅作描述。';
function decideEvidence(project) {
  recordScreening(project, { id: 'a', status: '纳入', reason: '用于核对测点和单位。' });
  recordScreening(project, { id: 'b', status: '排除', reason: '来源范围不同。' });
  return confirmEvidence(project, { criteria: '同一桥梁和可定位原文。', coverage });
}

function selected(project, stage, body) {
  const artifact = { id: stage + '-' + project.artifacts.length, stage, body, checksum: hash(JSON.stringify(body)) };
  project.artifacts.push(artifact);
  project.selected[stage] = artifact.id;
  return artifact;
}

function reviewed(project, dataset) {
  const figure = selected(project, 'figure', { figure: { ...plot, dataId: dataset.id, dataHash: dataset.digest,
    source: '实测', comparison: grouped } });
  project.draft = { id: 'draft-a', stale: false, sections: [
    { key: 'introduction', text: project.question, refs: [] },
    { key: 'methods', text: '测点与单位。', refs: ['ea'] },
    { key: 'results', text: comparisonResultLines(figure.body.figure).join('\n'), refs: [figure.id] },
    { key: 'discussion', text: coverage, refs: [] },
  ] };
  project.journal = '内部科研记录';
  project.journalGuide = '四节，记录来源。';
  return selected(project, 'review', { issues: inspectResearchDraft(project) });
}

test('guided screening binds decisions to source details and archives a screen history', () => {
  const project = research();
  assert.match(stageWait(project, 'topic'), /文献取舍/);
  assert.throws(() => recordScreening(project, { id: 'a', status: '纳入' }), /判断依据/);
  recordScreening(project, { id: 'a', status: '纳入', reason: '提供测点。' });
  assert.throws(() => confirmEvidence(project, { criteria: '原件', coverage }), /待精读/);
  const decision = decideEvidence(project);
  assert.deepEqual(usableEvidence(project).map(item => item.id), ['ea']);
  assert.deepEqual(decision.evidenceIds, ['ea']);
  assert.equal(project.papers[0].screening.length, 2);
  assert.equal(decision.actor, '研究者');
  assert.equal(stageWait(project, 'topic'), '');
  project.evidence[0].locator = '表 2';
  assert.equal(activeEvidenceDecision(project), null);
  assert.match(stageWait(project, 'topic'), /文献取舍/);
});

test('paired quantiles report excluded rows, refuse tied cuts and describe weak groups', () => {
  assert.deepEqual([grouped.paired, grouped.omitted, grouped.primary.low.count, grouped.primary.high.count], [9, 1, 3, 3]);
  assert.deepEqual(grouped.primary.low.sampleRows, [1, 2, 3]);
  assert.deepEqual(grouped.primary.high.sampleRows, [7, 8, 9]);
  assert.equal(grouped.primary.ratio, 4);
  assert.equal(comparePairedColumns('u,z\n1,2\n1,3\n1,4\n', plot).primary.ready, false);
  assert.equal(comparePairedColumns(csv, { ...plot, comparison: { minGroup: 5 } }).primary.ready, false);
  assert.equal(comparePairedColumns(csv.replace('1,1\n2,2\n3,3', '1,-1\n2,0\n3,0'), plot).primary.ratio, null);
});

test('unknown evidence and a contradictory result prevent review approval', () => {
  const project = research();
  decideEvidence(project);
  const dataset = { id: 'windows', digest: hash(csv) };
  const first = reviewed(project, dataset);
  assert.deepEqual(first.body.issues, []);
  assert.match(stageWait(project, 'archive'), /内审结论/);
  project.draft.sections[1].refs.push('eb', 'made-up');
  project.draft.sections[2].text += '\n高低组中位数之比为 9.99。';
  const second = selected(project, 'review', { issues: inspectResearchDraft(project) });
  assert.equal(second.body.issues.filter(issue => issue.severity === '冲突').length, 3);
  assert.throws(() => recordReviewDecision(project, { reviewId: first.id, decision: 'approve' }), /已有更新/);
  assert.throws(() => recordReviewDecision(project, { reviewId: second.id, decision: 'approve' }), /冲突/);
  assert.equal(recordReviewDecision(project, { reviewId: second.id, decision: 'revise', reason: '更正引用和倍率。' }).approved, false);
});

test('the archived decision and grouped result must agree with their adopted sources', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-evidence-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(path.join(root, 'workspace'));
  const project = research();
  decideEvidence(project);
  const dataset = datasetFromBytes(store, 'example.csv', Buffer.from(csv), 'field', '测试夹具');
  project.datasets.push(dataset);
  const review = reviewed(project, dataset);
  const form = { reviewId: review.id, decision: 'approve', checked: 'on', reason: '核对配对计算、数据来源和单场风暴边界。' };
  project.comments.push({ text: '需回看实验边界。', response: '' });
  assert.throws(() => recordReviewDecision(project, form), /尚未回复/);
  project.comments[0].response = '范围已复核。';
  assert.equal(recordReviewDecision(project, form).approved, true);
  assert.equal(stageWait(project, 'archive'), '');
  selected(project, 'archive', {});
  const exported = exportProject(store, project, root);
  assert.equal(verifyBundle(exported), 10);
  assert.ok(fs.existsSync(path.join(exported, "STATE.md")));

  const decisionPath = path.join(exported, '内审判断.json');
  const incorrect = JSON.parse(fs.readFileSync(decisionPath, 'utf8'));
  incorrect.active.reason = '改写了已采用的依据。';
  const bytes = Buffer.from(JSON.stringify(incorrect));
  fs.writeFileSync(decisionPath, bytes);
  const manifestPath = path.join(exported, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  Object.assign(manifest.files.find(item => item.path === '内审判断.json'), { bytes: bytes.length, sha256: hash(bytes) });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.throws(() => verifyBundle(exported), /内审判断与归档版本不一致/);
  project.comments[0].response = '有新的范围说明。';
  assert.equal(activeReviewDecision(project), null);
  assert.throws(() => exportProject(store, project, root), /通过的内审决定/);
});
