import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { addSession, adopt, invalidate, parseCsv, selectedArtifact } from '../src/domain.mjs';
import { stages } from '../src/flow.mjs';
import { demoProject, exportProject, verifyBundle, beamSimulation } from '../src/files.mjs';
import { catalog, instructions } from '../src/modules.mjs';
import { claudeHandoffPrompt, importClaudeHandoff, prepareClaudeHandoff, runStage, stageWait } from '../src/workflow.mjs';
import { checkProvider, localCliDirectories } from '../src/providers.mjs';
import { nextQuery, searchCrossref } from '../src/research.mjs';

const io = { progress() {}, key() {}, fetch: () => { throw new Error('unexpected network'); } };

test('multi-session workflow preserves selected inputs, original CSV and exported revisions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-verify-'));
  const store = new Store(dir);
  const demo = demoProject(store);
  store.update(state => { state.projects.push(demo); state.active = demo.id; });
  const signal = new AbortController().signal;
  const first = await runStage(store, demo.id, 'topic', { autoPick: true }, io, signal);
  const branch = store.project(demo.id, p => addSession(p, 'topic', '独立分支', first.sessionId, 'summary'));
  const other = await runStage(store, demo.id, 'topic', { sessionId: branch.id }, io, signal);
  assert.notEqual(first.id, other.id);
  assert.equal(branch.inherited.artifactId, first.id);
  assert.match(stageWait(store.active, 'method'), /S5/);
  store.project(demo.id, p => {
    p.links.push({ from: p.methods[0].id, to: p.methods[1].id, reason: '工况一致', test: '留出独立组' });
    p.protocol = { id: 'plan-test', plan: '使用同组数据和预先指定的基线' };
  });
  for (const stage of stages.slice(1)) await runStage(store, demo.id, stage.id, { autoPick: true }, io, signal);
  assert.equal(selectedArtifact(store.active, 'method').inputs[0].id, first.id);
  assert.equal(selectedArtifact(store.active, 'figure').body.figure.source, '教学合成');
  assert.equal(selectedArtifact(store.active, 'figure').body.figure.count, 21);
  assert.equal(store.active.draft.sections[2].refs[0], store.active.selected.figure);
  assert.equal(selectedArtifact(store.active, 'review').body.issues.length, 0);
  const bundle = exportProject(store, store.active, dir);
  assert.ok(verifyBundle(bundle) >= 6);
  assert.ok(fs.existsSync(path.join(bundle, '绘图.py')));
  assert.equal(new Store(dir).active.selected.archive, store.active.selected.archive);
  store.project(demo.id, p => adopt(p, other.id));
  assert.equal(store.active.selected.method, undefined);
  assert.equal(store.active.draft.stale, true);
  store.project(demo.id, p => { p.question += ' 新问题'; invalidate(p, 'topic', '试验编辑'); });
  assert.throws(() => store.project(demo.id, p => adopt(p, first.id)), /更新/);
});

test('CSV parsing, source types and six pinned SKILL files', () => {
  assert.deepEqual(parseCsv('\ufeff"name",speed\r\n"a,b",4\r\n"b""c",6\r\n').rows, [['a,b', '4'], ['b"c', '6']]);
  assert.throws(() => parseCsv('x,y\n1'), /列数/);
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-modules-')));
  const dataset = beamSimulation(store, { length: 10, elasticGpa: 30, inertia: 0.08, load: 9000 });
  assert.equal(dataset.kind, 'simulation');
  assert.equal(dataset.count, 31);
  assert.ok(store.getBlob(dataset.digest).toString().startsWith('position_m,deflection_mm'));
  assert.equal(catalog.cases.length, 262);
  for (const stage of stages) assert.match(instructions(store, stage.id).text, /^---/);
});

test('bounded literature query and DeepSeek provider contract', async () => {
  const signal = new AbortController().signal;
  const plan = { queries: 'bridge\ndeflection\nwind', from: 2020, to: 2026, rounds: 2, perRound: 5 };
  assert.equal(nextQuery({ searchPlan: plan, searches: [] }), 'bridge');
  const rows = await searchCrossref(async url => {
    assert.equal(url.hostname, 'api.crossref.org');
    assert.equal(url.searchParams.get('rows'), '5');
    return new Response(JSON.stringify({ message: { items: [{ DOI: '10.0000/fixture', title: ['Fixture'] }] } }));
  }, 'bridge', plan, signal);
  assert.equal(rows[0].status, '待精读');
  const status = await checkProvider('deepseek', async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer fixture-key-only');
    assert.equal(JSON.parse(init.body).response_format.type, 'json_object');
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"sciflow":"ready"}' } }] }));
  }, { model: 'deepseek-flash' }, 'fixture-key-only', signal);
  assert.match(status, /已验证/);
});

test('Crossref retries a throttled query once and retains the search contract', async () => {
  let attempts = 0;
  const result = await searchCrossref(async () => {
    attempts++;
    if (attempts === 1) return new Response('', { status: 429, headers: { 'Retry-After': '0' } });
    return new Response(JSON.stringify({ message: { items: [{ DOI: '10.0000/retry', title: ['Retry fixture'] }] } }));
  }, 'bridge', { from: 2020, to: 2026, perRound: 3 }, new AbortController().signal);
  assert.equal(attempts, 2);
  assert.equal(result[0].doi, '10.0000/retry');
});

test('macOS app launches can discover native user-local and Homebrew CLIs with a Finder PATH', () => {
  const dirs = localCliDirectories('darwin', { PATH: '/usr/bin:/bin' }, '/Users/researcher');
  assert.equal(dirs[0], '/usr/bin');
  assert.ok(dirs.includes('/Users/researcher/.local/bin'));
  assert.ok(dirs.includes('/opt/homebrew/bin'));
  assert.ok(dirs.includes('/usr/local/bin'));
  assert.ok(!localCliDirectories('win32', { Path: 'C:\\Windows;.' }, 'C:\\Users\\researcher').includes('.'));
});

test('Claude handoff stores a scoped prompt and imports candidates once against their original inputs', () => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-claude-')));
  const demo = demoProject(store);
  store.update(state => { state.projects.push(demo); state.active = demo.id; });
  const taskId = prepareClaudeHandoff(store, demo.id, 'topic', { kind: 'product', request: '轮到你独立查新。' });
  const prompt = claudeHandoffPrompt(store, store.active, taskId);
  assert.match(prompt, /轮到你独立查新|可证伪论断/);
  assert.match(prompt, /桥梁监测/);
  assert.doesNotMatch(prompt, /temperature_c,baseline_error_mm,corrected_error_mm/);
  const candidateId = importClaudeHandoff(store, demo.id, taskId, '{"summary":"待核对原文的近邻清单","points":["比较基线"]}');
  const result = store.active.artifacts.find(item => item.id === candidateId);
  assert.equal(result.provider, 'claude-handoff');
  assert.equal(result.body.product, true);
  assert.equal(result.module.name, 'literature-review');
  assert.equal(store.active.selected.topic, undefined);
  assert.throws(() => importClaudeHandoff(store, demo.id, taskId, '{"summary":"重复"}'), /已回填/);
  store.project(demo.id, project => adopt(project, candidateId));
  assert.equal(selectedArtifact(store.active, 'topic').id, candidateId);
  const stale = prepareClaudeHandoff(store, demo.id, 'topic', { request: '再次查新。' });
  store.project(demo.id, project => { project.question += ' 条件更新。'; });
  assert.throws(() => importClaudeHandoff(store, demo.id, stale, '{"summary":"过期"}'), /已有更新/);
});
