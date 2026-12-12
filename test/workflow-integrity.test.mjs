import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { inspectDraft, selectedArtifact } from '../src/domain.mjs';
import { demoProject } from '../src/files.mjs';
import { trainProject } from '../src/auto-research.mjs';
import { chooseSkill, activeSkill } from '../src/modules.mjs';
import { adoptCandidate, claudeHandoffPrompt, importClaudeHandoff, prepareClaudeHandoff, runStage } from '../src/workflow.mjs';

const signal = new AbortController().signal;
const io = { progress() {} };
const reply = JSON.stringify({ summary: '核对材料。' });

function fixture(t, create = demoProject) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-handoff-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  const project = create(store);
  store.update(state => { state.projects.push(project); state.active = project.id; });
  return { store, id: project.id };
}

test('stale conversation identifiers are rejected and interrupted requests survive reopening until retried', async t => {
  const { store, id } = fixture(t);
  const options = { adviceOnly: true, sessionId: 'unrelated', request: '保留这一段复算建议。' };
  assert.throws(() => prepareClaudeHandoff(store, id, 'topic', options), /会话与当前项目/);
  await assert.rejects(runStage(store, id, 'topic', options, io, signal), /会话与当前项目/);
  assert.equal(store.active.sessions.length, 0);
  delete options.sessionId;
  await assert.rejects(runStage(store, id, 'topic', options, io, AbortSignal.abort()), /aborted/);
  const reopened = new Store(store.root);
  const [session] = reopened.active.sessions;
  assert.equal(session.status, 'interrupted');
  assert.equal(session.pendingRequest, options.request);
  await runStage(reopened, id, 'topic', { ...options, sessionId: session.id }, io, signal);
  assert.equal(reopened.active.sessions[0].pendingRequest, undefined);
  assert.equal(reopened.active.sessions[0].messages[0].request, options.request);
});

function context(store, task) {
  const prompt = claudeHandoffPrompt(store, store.active, task);
  const line = prompt.split('\n').find(line => line.startsWith('本阶段输入：'));
  return JSON.parse(line.slice('本阶段输入：'.length));
}

test('writing and review use the selected train simulation without sending the full curve', async t => {
  const { store, id } = fixture(t, store => trainProject(store, {}));
  store.project(id, p => { p.guidedReview = false; });
  for (const stage of ['topic', 'method', 'figure']) await runStage(store, id, stage, { autoPick: true }, io, signal);
  const task = prepareClaudeHandoff(store, id, 'writing', { kind: 'product' });
  const input = context(store, task);
  assert.match(input.trainStudy.summary, /2\.55137.+361\.44 km\/h/);
  assert.match(input.trainStudy.discussion, /车桥耦合/);
  assert.equal(input.figureSummary.maximumPoint.x, 1.004);
  assert.equal(input.figureSummary.maximumPoint.y, input.figureSummary.max);
  assert.equal(input.figureSummary.points, undefined);
  const conclusion = input.trainStudy.lockedFinding + '建议在相邻车速加密采样。';
  const candidate = importClaudeHandoff(store, id, task, JSON.stringify({ summary: '完成。', abstract: '实测显示峰值为 10。', conclusion }));
  store.project(id, p => adoptCandidate(store, p, candidate));
  assert.ok(store.active.draft.abstract.includes(input.trainStudy.lockedFinding));
  assert.equal(store.active.draft.conclusion, conclusion);
  assert.match(selectedArtifact(store.active, 'writing').body.notes[0], /摘要/);
  const review = context(store, prepareClaudeHandoff(store, id, 'review', {}));
  assert.deepEqual(review.trainStudy, input.trainStudy);
  assert.match(review.plan.plan, /速度/);
  store.project(id, p => { p.plot.y = 'impact_ratio'; });
  await runStage(store, id, 'figure', { autoPick: true }, io, signal);
  const changed = context(store, prepareClaudeHandoff(store, id, 'writing', {}));
  assert.equal(changed.trainStudy, undefined);
});

test('source conflicts in the abstract, results and conclusion survive manual edits and legacy drafts', t => {
  const { store } = fixture(t);
  const project = store.active;
  const figure = { source: '仿真' };
  project.artifacts.push({ id: 'figure-a', stage: 'figure', body: { figure } });
  project.selected.figure = 'figure-a';
  const draft = { abstract: '实测数据显示动力系数增加。', conclusion: '现场实测结果表明存在峰值。',
    sections: [{ key: 'results', text: '实测显示响应非单调。', refs: ['figure-a'] }] };
  const conflicts = draft => inspectDraft(project, draft).filter(issue => issue.severity === '冲突').map(issue => issue.section);
  assert.deepEqual(conflicts(draft), ['abstract', 'results', 'conclusion']);
  assert.deepEqual(conflicts({ sections: draft.sections }), ['results']);
  figure.source = '实测';
  assert.deepEqual(conflicts(draft), []);
});

test('group comparisons remain locked and an upstream checksum change expires a candidate even under the same id', async t => {
  const { store, id } = fixture(t);
  store.project(id, p => {
    p.links.push({ reason: '同一工况', test: '比较高低组' });
    p.protocol = { id: 'plan', plan: '三分位比较。' };
    p.plot.mark = 'line';
    delete p.plot.compareY;
    p.plot.comparison = { minGroup: 3 };
  });
  for (const stage of ['topic', 'method', 'figure']) await runStage(store, id, stage, { autoPick: true }, io, signal);
  const task = prepareClaudeHandoff(store, id, 'writing', { kind: 'product' });
  const { verifiedResults } = context(store, task);
  assert.match(verifiedResults, /高减低的中位数差/);
  const response = { summary: '候选', sections: [{ key: 'results', text: '结果改变', refs: [store.active.selected.figure] }] };
  const candidate = importClaudeHandoff(store, id, task, JSON.stringify(response));
  const draft = store.active.artifacts.find(a => a.id === candidate).body.draft;
  assert.equal(draft.sections.find(s => s.key === 'results').text, verifiedResults);
  store.project(id, p => { selectedArtifact(p, 'figure').checksum = '0'.repeat(64); });
  assert.throws(() => store.project(id, p => adoptCandidate(store, p, candidate)), /输入版本已变化/);
});

test('old handoffs and candidates require the original primary and ordered supplementary Skills', t => {
  const { store, id } = fixture(t);
  const primary = activeSkill(store, 'topic').id;
  const task = prepareClaudeHandoff(store, id, 'topic', { kind: 'product' });
  store.project(id, p => { delete p.claudeHandoffs[0].module.supplements; });
  chooseSkill(store, 'academic-paper-deep-note', 'primary');
  assert.throws(() => importClaudeHandoff(store, id, task, reply), /Skill/);
  chooseSkill(store, primary, 'primary');
  const candidate = importClaudeHandoff(store, id, task, reply);
  chooseSkill(store, 'academic-paper-deep-note', 'supplement');
  chooseSkill(store, 'academic-idea-novelty-auditor', 'supplement');
  assert.throws(() => store.project(id, p => adoptCandidate(store, p, candidate)), /Skill/);
  const orderedTask = prepareClaudeHandoff(store, id, 'topic', { kind: 'product' });
  store.project(id, p => { p.claudeHandoffs.at(-1).module.supplements.reverse(); });
  assert.throws(() => claudeHandoffPrompt(store, store.active, orderedTask), /Skill/);
  assert.throws(() => importClaudeHandoff(store, id, orderedTask, reply), /Skill/);
  store.project(id, p => {
    const list = p.claudeHandoffs.at(-1).module.supplements.reverse();
    list[1].digest = '0'.repeat(64);
  });
  assert.throws(() => importClaudeHandoff(store, id, orderedTask, reply), /Skill/);
  chooseSkill(store, 'academic-paper-deep-note', 'supplement');
  chooseSkill(store, 'academic-idea-novelty-auditor', 'supplement');
  store.project(id, p => adoptCandidate(store, p, candidate));
  assert.equal(store.active.selected.topic, candidate);
});

test('a Skill change during an asynchronous model request cannot select an outdated candidate', async t => {
  const { store, id } = fixture(t);
  store.project(id, p => { p.provider = 'deepseek'; });
  const provider = { ...io, key: () => 'fixture', fetch: async () => {
    chooseSkill(store, 'academic-idea-novelty-auditor', 'supplement');
    return Response.json({ choices: [{ message: { content: reply } }] });
  } };
  await assert.rejects(runStage(store, id, 'topic', { autoPick: true }, provider, signal), /Skill/);
  assert.equal(store.active.selected.topic, undefined);
  assert.equal(store.active.artifacts.length, 0);
  assert.equal(store.active.sessions.at(-1).status, 'failed');
});
