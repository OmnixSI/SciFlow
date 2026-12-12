import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readBatch, trainProject } from '../src/auto-research.mjs';
import { calculateColumn } from '../src/csv-calculation.mjs';
import { parseCsv } from '../src/domain.mjs';
import { datasetFromBytes, demoProject } from '../src/files.mjs';
import { screenAutomatically } from '../src/reading.mjs';
import { previewSessionFile, readSessionFile, saveSessionFile, sessionFiles } from '../src/session-files.mjs';
import { Store } from '../src/store.mjs';
import { runStage } from '../src/workflow.mjs';

function fixture(t, train = false) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-session-files-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = new Store(directory);
  const project = train ? trainProject(store, {}) : demoProject(store);
  if (!train) {
    project.protocol = { id: 'demo-plan', plan: '相同温度下比较' };
    project.links.push({ from: project.methods[0].id, to: project.methods[1].id, reason: '配对', test: '同温度' });
  }
  store.update(state => {
    state.projects.push(project);
    state.active = project.id;
  });
  const stage = id => runStage(store, project.id, id, { autoPick: true }, { progress() {} }, new AbortController().signal);
  return { store, stage, project, directory };
}

test('teaching CSV stays pinned across sessions, registration changes and reloads', async t => {
  const { store, stage, project, directory } = fixture(t);
  const topic = await stage('topic');
  assert.deepEqual(sessionFiles(store.active, topic), []);
  const method = await stage('method');
  const legacy = structuredClone(method);
  delete legacy.body.datasetRefs;
  const [file] = sessionFiles(store.active, method);
  assert.equal(file.label, '教学合成');
  assert.equal(file.count, 21);
  assert.equal(file.name, '桥梁合成监测.csv');
  assert.deepEqual(sessionFiles(store.active, legacy), [file]);
  const preview = await previewSessionFile(store, method.id, file.id);
  assert.match(preview.text, /^temperature_c,baseline_error_mm,corrected_error_mm/);
  assert.equal(preview.truncated, false);
  assert.ok(!('bytes' in preview));
  const branch = await stage('method');
  assert.throws(() => readSessionFile(store, branch.id, file.id), /不属于/);
  const other = datasetFromBytes(store, '新增.csv', Buffer.from('x,y\n1,2\n3,4'), 'field', '补充');
  store.project(project.id, p => p.datasets.push(other));
  assert.deepEqual(sessionFiles(store.active, legacy), []);
  const reopened = new Store(directory);
  assert.deepEqual(sessionFiles(reopened.active, method), [file]);
  assert.deepEqual(readSessionFile(reopened, method.id, file.id).bytes, store.getBlob(project.datasets[0].digest));
  assert.throws(() => readSessionFile(reopened, method.id, other.digest), /不属于/);
});

test('train sessions preview a bounded CSV sample, save all 501 rows and retain cited evidence', async t => {
  const { store, directory, stage, project } = fixture(t, true);
  const file = path.join(directory, '桥梁.txt');
  const text = '当高速列车以不同速度通过铁路简支梁时，桥梁的共振现象会受到车辆轴距与梁体阻尼的共同影响。';
  fs.writeFileSync(file, text);
  await readBatch(store, project.id, { files: [file] }, {}, new AbortController().signal);
  store.project(project.id, screenAutomatically);
  const topic = await stage('topic');
  const [paper] = sessionFiles(store.active, topic);
  assert.equal(paper.kind, 'evidence');
  assert.equal((await previewSessionFile(store, topic.id, paper.id)).text, text);
  await stage('method');
  const figure = await stage('figure');
  const [csv] = sessionFiles(store.active, figure);
  assert.equal(csv.name, '列车过桥动力系数.csv');
  const remote = { ...figure, provider: 'codex', evidenceIds: topic.evidenceIds };
  assert.deepEqual(sessionFiles(store.active, remote), [csv]);
  const advice = { ...remote, body: { product: false, sections: [{ refs: topic.evidenceIds }] } };
  assert.deepEqual(sessionFiles(store.active, advice).map(f => f.name), [paper.name]);
  const preview = await previewSessionFile(store, figure.id, csv.id);
  assert.ok(preview.truncated && preview.text.length <= 16000);
  assert.equal(preview.table.rows.length, 12);
  assert.equal(preview.table.columns[1], 'DAF');
  const { bytes } = readSessionFile(store, figure.id, csv.id);
  const output = path.join(directory, csv.name);
  assert.equal(await saveSessionFile(store, figure.id, csv.id, () => null), false);
  assert.equal(fs.existsSync(output), false);
  assert.equal(await saveSessionFile(store, figure.id, csv.id, file => path.join(directory, file.name)), true);
  assert.deepEqual(fs.readFileSync(output), bytes);
  assert.equal(preview.size, bytes.length);
  assert.equal(parseCsv(bytes.toString()).rows.length, 501);
  assert.deepEqual(bytes, store.getBlob(project.datasets[0].digest));
  const writing = await stage('writing');
  assert.deepEqual(sessionFiles(store.active, writing).map(f => f.name), [csv.name, paper.name]);
  const revised = structuredClone(writing);
  revised.body.draft.sections.forEach(section => { section.refs = []; });
  assert.deepEqual(sessionFiles(store.active, revised), []);
  revised.body.draft.sections[0].refs.push(figure.id);
  revised.inputs.find(input => input.stage === 'figure').checksum = 'invalid';
  assert.deepEqual(sessionFiles(store.active, revised), []);
});

test('derived figures follow the original input digest and reject unrelated datasets, projects and damaged blobs', async t => {
  const { store, project, stage } = fixture(t);
  const input = project.datasets[0];
  const { csv, ...recipe } = calculateColumn(store.getBlob(input.digest).toString(),
    { column: 'gain', formula: '[baseline_error_mm] - [corrected_error_mm]' });
  const derived = datasetFromBytes(store, '计算结果.csv', Buffer.from(csv), 'teaching', '差值');
  derived.calculation = { ...recipe, inputId: input.id, inputDigest: input.digest };
  const unrelated = datasetFromBytes(store, '无关.csv', Buffer.from('x,y\n1,2\n2,3'), 'field', '其他');
  store.project(project.id, p => {
    p.datasets.push(derived, unrelated);
    p.plot = { dataId: derived.id, x: 'temperature_c', xUnit: '°C', y: 'gain', yUnit: 'mm', mark: 'line' };
  });
  await stage('topic');
  await stage('method');
  await stage('figure');
  await stage('writing');
  await stage('review');
  const archive = await stage('archive');
  const files = sessionFiles(store.active, archive);
  assert.deepEqual(files.map(f => f.name), [derived.name, input.name]);
  store.project(project.id, p => { p.datasets[0].digest = unrelated.digest; });
  assert.throws(() => readSessionFile(store, archive.id, files[1].id), /不属于/);
  fs.writeFileSync(store.blobPath(derived.digest), 'corrupted');
  await assert.rejects(previewSessionFile(store, archive.id, files[0].id), /校验失败/);
  const another = demoProject(store);
  store.update(s => { s.projects.push(another); s.active = another.id; });
  assert.throws(() => readSessionFile(store, archive.id, files[0].id), /不属于/);
});

test('suggested attachment names are safe leaf names and a raw file path is never a selector', async t => {
  const { store, project, stage } = fixture(t);
  const digest = store.putBlob(Buffer.from('研究材料'));
  store.project(project.id, p => {
    p.evidence[0].attachment = { name: '..\\unsafe/..\\CON.txt', digest, extension: '.txt' };
    p.evidence.push({ ...p.evidence[0], id: 'ev-unsafe', attachment: { name: 'run.exe', digest, extension: '.exe' } });
  });
  const topic = await stage('topic');
  const files = sessionFiles(store.active, topic);
  assert.deepEqual(files.map(f => f.name), ['附件.txt']);
  assert.throws(() => readSessionFile(store, topic.id, store.blobPath(digest)), /不属于/);
  const replacement = store.putBlob(Buffer.from('另一份材料'));
  store.project(project.id, p => { p.evidence[0].attachment.digest = replacement; });
  assert.throws(() => readSessionFile(store, topic.id, files[0].id), /不属于/);
});
