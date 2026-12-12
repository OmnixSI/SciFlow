import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { approveClaimTeam, createClaimPlan, runClaimPlan } from '../src/claim-team.mjs';
import { newProject } from '../src/domain.mjs';
import { associateKnowledge, knowledgeList, readKnowledgeFile, saveKnowledge, setKnowledgeArchived } from '../src/knowledge.mjs';
import { makeSemanticSearch, semanticAvailable } from '../src/semantic.mjs';
import { Store } from '../src/store.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-desktop-test-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const store = new Store(root);
  const project = newProject({ name: '桥梁动力试验', question: '风速升高会改变桥面振动吗？', route: 'A' });
  store.update(state => { state.projects.push(project); state.active = project.id; });
  const id = store.update(state => saveKnowledge(state, {
    title: '桥梁风致振动监测', text: '强风引起跨中竖向振动。实测加速度记录用于比较结构响应。',
    methods: '均方根 RMS', data: '桥梁风速与加速度时程', formulas: 'RMS=sqrt(mean(x^2))', citation: '附件第 2 页',
    boundary: '同一传感器和采样时段',
  }));
  return { store, id };
}

test('knowledge search weights supplied dimensions, respects the threshold and archives reversibly', async t => {
  const { store, id } = fixture(t);
  store.update(state => saveKnowledge(state, { title: '非相关栽培资料', text: '苹果枝条养护记录。' }));
  const query = { topic: '桥梁跨中竖向振动', methods: 'RMS', data: '加速度', formulas: 'sqrt(mean(x^2))', threshold: 50 };
  const result = await associateKnowledge(store.state.knowledge, query);
  assert.equal(result.results[0].id, id);
  assert.equal(result.results[0].dimensions.formulas, 100);
  assert.equal(result.results[0].citation, '附件第 2 页');
  assert.equal(result.matched, 1);
  store.update(state => setKnowledgeArchived(state, id, true));
  assert.equal((await associateKnowledge(store.state.knowledge, query)).matched, 0);
  store.update(state => setKnowledgeArchived(state, id, false));
  assert.equal(knowledgeList(new Store(store.root).state).find(item => item.id === id).archived, false);
  assert.match(await readKnowledgeFile('实验.csv', Buffer.from('时间,加速度\n1,2\n')), /时间,加速度/);
});

test('on-device embeddings recover a paraphrased research problem and exclude an unrelated record', { skip: !semanticAvailable() }, async t => {
  const { store, id } = fixture(t);
  store.update(state => saveKnowledge(state, { title: '果树栽培笔记', text: '苹果树的养护和植株坐果记录。' }));
  const result = await associateKnowledge(store.state.knowledge, { topic: '大风时桥面抖动的响应强度', threshold: 55 },
    makeSemanticSearch(store.root));
  assert.equal(result.embedded, 2);
  assert.deepEqual(result.results.map(item => item.id), [id]);
  assert.ok(fs.existsSync(path.join(store.root, 'knowledge-vectors.json')));
});

test('S2 creates roles according to available data and traces every delivered result to its recipient', async t => {
  const { store, id } = fixture(t);
  const initial = createClaimPlan(store.active, store.state, { proposition: '细化研究对象', max: 4 });
  assert.deepEqual(initial.roles.map(role => role.id), ['frame', 'skeptic']);
  const plan = createClaimPlan(store.active, store.state, {
    proposition: '比较高低风速组的加速度 RMS', scope: '同一桥跨和同一频带', max: 4, knowledgeIds: [id, 'not-an-entry'],
  });
  assert.deepEqual(plan.roles.map(role => role.id), ['frame', 'evidence', 'method', 'skeptic']);
  assert.deepEqual(plan.entries.map(entry => entry.id), [id]);

  const states = [];
  const result = await runClaimPlan(plan, { provider: 'local', signal: new AbortController().signal,
    commit: state => states.push(state) });
  assert.ok(states.some(state => state.deliveries.some(packet => packet.state === 'working')));
  assert.equal(result.status, 'completed');
  assert.equal(result.deliveries.length, 6);
  assert.ok(result.deliveries.every(packet => packet.state === 'done' && packet.receivedAt && packet.output.summary));
  assert.equal(result.roles[0].output.claims.length, 3);
  assert.deepEqual(result.roles.at(-1).output.refs, [id]);
  const accepted = store.project(store.active.id, (p, state) => approveClaimTeam(p, state, result, {
    hypothesis: '在相同频带和窗口下，高风速组的 RMS 较高。',
    falsifier: '配对差反向或不超过仪器误差。',
    judgment: '使用同一桥跨传感器样本，排除缺测窗口。',
    boundary: 'Storm-Ole 示例采样的同一时段。',
  }));
  const copy = new Store(store.root);
  assert.equal(copy.active.claims.length, 3);
  assert.ok(copy.active.claims.every(item => item.status === 'proposed'));
  assert.equal(copy.active.contributions[0].artifactId, accepted.artifact);
  assert.ok(copy.state.knowledge.some(entry => entry.id === accepted.knowledge && entry.source.projectId === copy.active.id));
});

test('cancelling collaboration records an interruption, without promoting partial output', async t => {
  const { store } = fixture(t);
  const plan = createClaimPlan(store.active, store.state, { proposition: '区分题目中的两个条件' });
  let saved;
  const controller = new AbortController();
  await assert.rejects(runClaimPlan(plan, { provider: 'local', signal: controller.signal, commit: state => {
    saved = state;
    if (state.roles.some(role => role.status === 'done')) controller.abort();
  } }));
  assert.equal(saved.status, 'interrupted');
  assert.throws(() => store.project(store.active.id, (p, state) => approveClaimTeam(p, state, saved, {})), /重新运行/);
});
