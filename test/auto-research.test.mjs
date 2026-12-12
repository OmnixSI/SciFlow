import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { adopt, hash, invalidate, selectedArtifact } from '../src/domain.mjs';
import { exportProject, verifyBundle } from '../src/files.mjs';
import { setKnowledgeArchived } from '../src/knowledge.mjs';
import { activeEvidenceDecision, activeReviewDecision, inspectResearchDraft, recordScreening, usableEvidence } from '../src/research-decisions.mjs';
import { recordFailure, registerPapers, screenAutomatically } from '../src/reading.mjs';
import { archiveCandidate, auditStage, checkClaims, readBatch, readFolder, trainProject, verifySources } from '../src/auto-research.mjs';
import { runStage, stageWait } from '../src/workflow.mjs';

const zh = '当高速列车以不同速度通过铁路简支梁时，桥梁的共振现象会受到车辆轴距与梁体阻尼的共同影响。';
const en = 'The moving load model predicts bridge resonance when trains cross a simply supported beam.';
const io = { progress() {}, fetch() { assert.fail('No network expected'); }, key() { assert.fail('No key expected'); } };
const signal = new AbortController().signal;

// Small ASCII text PDF. Build its own cross-reference table so the real PDF
// parser, page markers and extracted source are tested without external files.
function pdf(sentence, header = 'Research methods and assumptions.') {
  const content = text => {
    const stream = 'BT /F1 10 Tf 24 720 Td (' + text + ') Tj ET';
    return '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
  };
  const page = id => '<< /Type /Page /Parent 2 0 R /Contents ' + id + ' 0 R >>';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> >>',
    page(5),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    content(header),
    page(7),
    content(sentence),
  ];
  let doc = '%PDF-1.4\n';
  const xref = ['0000000000 65535 f '];
  for (const [i, object] of objects.entries()) {
    xref.push(String(doc.length).padStart(10, '0') + ' 00000 n ');
    doc += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const offset = doc.length;
  return Buffer.from(doc + 'xref\n0 ' + xref.length + '\n' + xref.join('\n') +
    '\ntrailer\n<< /Size ' + xref.length + ' /Root 1 0 R >>\nstartxref\n' + offset + '\n%%EOF\n');
}

function addProject(store, form = { points: 9 }) {
  const p = trainProject(store, form);
  store.update(s => { s.projects.push(p); s.active = p.id; });
  return p.id;
}

function fixture(t, form) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-auto-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  const id = addProject(store, form);
  const file = (name, content) => {
    const filename = path.join(dir, name);
    fs.writeFileSync(filename, content);
    return filename;
  };
  return { store, dir, id, file, txt: file('桥梁.txt', zh), paper: file('method.pdf', pdf(en)) };
}

async function stageAndAudit(store, id, stage) {
  assert.equal(stageWait(store.active, stage), '');
  const out = await runStage(store, id, stage, { autoPick: true }, io, signal);
  assert.equal(store.active.selected[stage], out.id);
  await auditStage(store, id, stage, null, signal);
  const receipt = store.active.audits[stage];
  assert.equal(receipt.artifactId, out.id);
  assert.ok(receipt.checks.length >= 3);
  return out;
}

test('train study reads PDF and TXT, screens, audits all six stages, exports and reopens a local candidate', async t => {
  const { store, id, dir, txt, paper } = fixture(t, {});
  assert.equal(store.active.datasets[0].count, 501);
  assert.match(stageWait(store.active, 'topic'), /取舍/);
  const read = await readBatch(store, id, { files: [txt, paper] }, io, signal);
  assert.deepEqual(read, { total: 2, learned: 2 }, JSON.stringify(store.active.readLog));
  const [background, method] = verifySources(store, store.active);
  assert.equal(background.relation, '背景');
  assert.ok(background.excerpt.includes('桥梁的共振'));
  assert.equal(method.relation, '方法');
  assert.equal(method.excerpt, en);
  assert.match(method.locator, /PDF 第 2 页/);
  const wrongPage = structuredClone(store.active);
  wrongPage.evidence[1].locator = 'PDF 第 1 页 · 第 1 句';
  assert.throws(() => verifySources(store, wrongPage), /引用/);
  assert.deepEqual(store.getBlob(method.attachment.digest), fs.readFileSync(paper));
  assert.ok(store.active.papers.every(row => row.status === '纳入' && row.knowledgeId));
  assert.equal(store.state.knowledge.filter(e => e.origin === 'file').length, 2);

  store.project(id, screenAutomatically);
  store.project(id, screenAutomatically);
  const screen = activeEvidenceDecision(store.active);
  assert.ok(screen.auto);
  assert.deepEqual(screen.evidenceIds, [background.id, method.id]);
  assert.equal(store.active.evidenceDecisions.length, 1);
  await checkClaims(store, id, signal);
  await checkClaims(store, id, signal);
  assert.equal(store.active.claimTeams.length, 1);
  const team = store.active.claimTeams[0];
  assert.equal(team.status, 'completed');
  assert.deepEqual(team.roles.map(r => r.id), ['frame', 'evidence', 'method', 'skeptic']);
  assert.ok(team.deliveries.length && team.deliveries.every(d => d.state === 'done'));
  assert.deepEqual(new Set(team.entries.map(e => e.id)), new Set([background.knowledgeId, method.knowledgeId]));

  for (const stage of ['topic', 'method', 'figure', 'writing', 'review']) await stageAndAudit(store, id, stage);
  const fig = selectedArtifact(store.active, 'figure').body.figure;
  assert.equal(fig.count, 501);
  assert.equal(fig.dataHash, store.active.datasets[0].digest);
  assert.ok(Math.abs(fig.max - 2.5513661583) < 1e-8);
  const section = key => store.active.draft.sections.find(s => s.key === key);
  assert.ok(section('introduction').refs.includes(background.id));
  assert.ok(section('methods').refs.includes(method.id));
  assert.ok(section('results').text.includes(store.active.trainStudy.summary));
  assert.ok(section('results').refs.includes(store.active.selected.figure));
  assert.deepEqual(inspectResearchDraft(store.active), []);
  assert.match(stageWait(store.active, 'archive'), /内审/);

  const pending = structuredClone(store.active);
  delete pending.audits.figure;
  archiveCandidate(pending, {});
  assert.equal(activeReviewDecision(pending), null);
  store.project(id, archiveCandidate);
  assert.ok(activeReviewDecision(store.active)?.auto);
  await stageAndAudit(store, id, 'archive');
  const reopened = new Store(dir);
  assert.equal(reopened.active.selected.archive, store.active.selected.archive);
  assert.equal(verifySources(reopened, reopened.active).length, 2);
  const bundle = exportProject(reopened, reopened.active, dir);
  const bytes = name => fs.readFileSync(path.join(bundle, name));
  const json = name => JSON.parse(bytes(name));
  const manifest = json('manifest.json');
  assert.equal(verifyBundle(bundle), manifest.files.length);
  assert.equal(json('内审判断.json').active.auto, true);
  assert.equal(json('证据筛选.json').id, screen.id);
  assert.deepEqual(json('研究记录.json').selected, store.active.selected);
  assert.ok(bytes('稿件.md').toString().includes(method.id));
  const pdfName = 'evidence/' + method.id + '.pdf';
  assert.deepEqual(bytes(pdfName), fs.readFileSync(paper));
  const replace = (name, data) => fs.writeFileSync(path.join(bundle, name), data);
  const changed = pdf('The other paper lacks this citation.');
  replace(pdfName, changed);
  assert.throws(() => verifyBundle(bundle), /校验/);
  Object.assign(manifest.files.find(f => f.path === pdfName), { sha256: hash(changed), bytes: changed.length });
  replace('manifest.json', JSON.stringify(manifest));
  assert.throws(() => verifyBundle(bundle), /证据|附件|原文/);

  const first = store.active.selected.topic;
  store.project(id, p => { p.question += '改为另一列车。'; invalidate(p, 'topic', '题面变化'); });
  assert.deepEqual(store.active.selected, {});
  assert.equal(store.active.draft.stale, true);
  assert.equal(activeEvidenceDecision(store.active), null);
  assert.equal(activeReviewDecision(store.active), null);
  assert.throws(() => store.project(id, p => adopt(p, first)), /更新/);
  assert.throws(() => exportProject(store, store.active, dir), /归档/);
});

test('duplicate files, repeated DOI and cross-project library reads do not duplicate source entries', async t => {
  const { store, id, file } = fixture(t);
  const text = 'DOI 10.0000/BRIDGE. ' + en;
  const first = file('original.txt', text);
  const same = file('renamed.txt', text);
  const byDoi = file('revision.txt', text.replace('BRIDGE', 'bridge') + ' Additional details.');
  const result = await readBatch(store, id, { files: [first, same, byDoi] }, io, signal);
  assert.deepEqual(result, { total: 3, learned: 1 });
  assert.equal(store.active.papers.length, 1);
  const original = store.active.evidence[0];
  assert.equal(original.doi, '10.0000/bridge');
  const second = addProject(store);
  const read = () => readBatch(store, second, { library: true }, io, signal);
  assert.deepEqual(await read(), { total: 1, learned: 1 });
  assert.deepEqual(await read(), { total: 1, learned: 0 });
  const [reused] = verifySources(store, store.active);
  assert.notEqual(reused.id, original.id);
  assert.equal(reused.knowledgeId, original.knowledgeId);
  assert.equal(reused.attachment.digest, original.attachment.digest);
  assert.equal(store.state.knowledge.length, 1);
  assert.equal(store.active.readLog[0].channel, '知识库');
  // A newly searched DOI must resolve to the local original before any HTTP request.
  const third = addProject(store);
  const metadata = { id: 'known', doi: '10.0000/BRIDGE', title: 'Known work', status: '待精读' };
  store.project(third, p => registerPapers(p, [metadata], 'bridge'));
  const cached = await readBatch(store, third, { fresh: true }, io, signal);
  assert.deepEqual(cached, { total: 1, learned: 1 });
  assert.equal(store.active.evidence[0].paperId, metadata.id);
  assert.equal(store.active.evidence[0].knowledgeId, original.knowledgeId);
  assert.equal(store.active.readLog[0].channel, '知识库');
  store.update(s => setKnowledgeArchived(s, reused.knowledgeId, true));
  assert.throws(() => verifySources(store, store.active), /引用|归档/);
  assert.deepEqual(await read(), { total: 0, learned: 0 });
});

test('cancelled extraction and stage execution persist no partial card or adopted output, then allow retry', async t => {
  const { store, id, txt } = fixture(t);
  const stop = new AbortController();
  const semantic = async () => { stop.abort(); return new Map(); };
  await assert.rejects(readBatch(store, id, { files: [txt] }, { ...io, semantic }, stop.signal), { name: 'AbortError' });
  assert.equal(store.active.evidence.length, 0);
  assert.equal(store.active.papers.length, 0);
  assert.equal(store.state.knowledge?.length ?? 0, 0);
  assert.equal((await readBatch(store, id, { files: [txt] }, io, signal)).learned, 1);
  store.project(id, screenAutomatically);
  await assert.rejects(checkClaims(store, id, stop.signal), { name: 'AbortError' });
  assert.equal(store.active.claimTeams[0].status, 'interrupted');
  await checkClaims(store, id, signal);
  await assert.rejects(runStage(store, id, 'topic', { autoPick: true }, io, stop.signal), { name: 'AbortError' });
  assert.equal(store.active.sessions.at(-1).status, 'interrupted');
  assert.equal(store.active.selected.topic, undefined);
  const out = await runStage(store, id, 'topic', { autoPick: true }, io, signal);
  await assert.rejects(auditStage(store, id, 'topic', null, stop.signal), { name: 'AbortError' });
  assert.equal(store.active.audits?.topic, undefined);
  await auditStage(store, id, 'topic', null, signal);
  assert.equal(store.active.audits.topic.artifactId, out.id);
});

test('irrelevant text, unreadable files, deferred and excluded records cannot supply automatic evidence', async t => {
  const { store, id, txt, file } = fixture(t);
  const other = file('unrelated.txt', 'The geographical catalogue contains historical maps and colorful pictures of small villages.');
  const empty = file('empty.txt', '');
  const excluded = { id: 'blocked', digest: hash(fs.readFileSync(txt)), title: 'excluded', status: '排除' };
  const held = { id: 'later', doi: '10.0000/later', title: 'later', status: '暂缓' };
  store.project(id, p => registerPapers(p, [excluded, held], 'known decisions'));
  const later = file('hold.txt', 'DOI 10.0000/later. ' + en);
  const files = [txt, later, empty, other, file('abstract.txt', 'Abstract: ' + en + ' ' + en),
    file('index.bib', en), file('index.csv', en), file('index.json', JSON.stringify({ text: en }))];
  assert.deepEqual(await readBatch(store, id, { files }, io, signal), { total: files.length, learned: 0 });
  assert.deepEqual(store.active.papers.map(p => p.status), ['排除', '暂缓']);
  assert.ok(store.active.readLog.some(log => log.read && !log.learned && log.error));
  assert.ok(store.active.readLog.some(log => !log.read && !log.learned && log.error));
  store.project(id, screenAutomatically);
  assert.equal(activeEvidenceDecision(store.active), null);
  assert.equal(usableEvidence(store.active).length, 0);
  assert.match(stageWait(store.active, 'topic'), /取舍/);
});

test('low semantic relevance and manual screening mode preserve candidates without citing them', async t => {
  const { store, id, txt, file } = fixture(t);
  const english = file('model.txt', en);
  const semantic = async (_query, items) => new Map(items.map(item => [item.key, 0.1]));
  assert.equal((await readBatch(store, id, { files: [txt] }, { ...io, semantic }, signal)).learned, 1);
  assert.equal(store.active.evidence[0].similarity, 0.1);
  assert.equal((await readBatch(store, id, { files: [english], screen: false }, io, signal)).learned, 1);
  assert.equal(store.active.evidence.length, 2);
  assert.deepEqual(store.active.papers.map(p => p.status), ['待精读', '待精读']);
  store.project(id, screenAutomatically);
  assert.equal(activeEvidenceDecision(store.active), null);
  assert.deepEqual(usableEvidence(store.active), []);
});

test('stopping after a completed import preserves that card and retry skips it', async t => {
  const { store, id, txt, file } = fixture(t);
  const files = [txt, file('model.txt', en)];
  const controller = new AbortController();
  const progress = () => controller.abort();
  await assert.rejects(readBatch(store, id, { files }, { ...io, progress }, controller.signal), { name: 'AbortError' });
  const [first] = store.active.evidence;
  assert.equal(store.active.evidence.length, 1);
  const semantic = async () => { throw new Error('model unavailable'); };
  assert.deepEqual(await readBatch(store, id, { files }, { ...io, semantic }, signal), { total: 2, learned: 1 });
  assert.equal(store.active.evidence[0].id, first.id);
  assert.equal(store.active.evidence[1].extraction, '关键词排序');
  assert.equal(verifySources(store, store.active).length, 2);
});

test('a changed quotation, mismatched attachment, missing citation or corrupt blob fails verification', async t => {
  const { store, id, txt, file } = fixture(t);
  await readBatch(store, id, { files: [txt, file('model.txt', en)] }, io, signal);
  const p = store.active;
  assert.equal(verifySources(store, p).length, 2);
  for (const patch of [{ excerpt: '虚构引文' }, { knowledgeId: p.evidence[1].knowledgeId },
    { attachment: p.evidence[1].attachment }]) {
    const changed = structuredClone(p);
    Object.assign(changed.evidence[0], patch);
    assert.throws(() => verifySources(store, changed), /引|原文|附件/);
  }
  store.project(id, screenAutomatically);
  await checkClaims(store, id, signal);
  for (const stage of ['topic', 'method', 'figure', 'writing']) await stageAndAudit(store, id, stage);
  const changed = structuredClone(store.active);
  recordScreening(changed, { id: changed.papers[0].id, status: '排除', reason: '不再适用' });
  assert.ok(inspectResearchDraft(changed).some(issue => issue.severity === '冲突'));
  assert.equal(activeEvidenceDecision(changed), null);
  store.project(id, live => { for (const section of live.draft.sections) section.refs = ['missing-citation']; });
  await assert.rejects(auditStage(store, id, 'writing', null, signal), /引文|引用/);
  store.project(id, live => { selectedArtifact(live, 'figure').body.figure.max += 1; });
  await assert.rejects(auditStage(store, id, 'figure', null, signal), /哈希/);
  fs.writeFileSync(store.blobPath(p.evidence[0].attachment.digest), 'modified');
  assert.throws(() => verifySources(store, store.active), /校验/);
});

// Only the dedicated subdirectory is selected. The project database, blobs
// and fixtures used for other imports live outside the folder scan.
function folderFixture(t, records) {
  const { store, id, dir } = fixture(t);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(dir, 'selected-')));
  store.project(id, p => registerPapers(p, records.map(([key, title]) => ({
    id: key, title: title ?? 'Test railway study ' + key, doi: '10.0000/' + key, status: '待精读',
  })), 'local bibliography'));
  function add(name, bytes) {
    const filename = path.join(root, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, bytes);
  }
  const read = (options = {}, services = io, token = signal) => readFolder(store, id, root, options, services, token);
  return { store, id, root, read, add };
}

test('folder import counts renamed copies once, preserves screening and skips unrecognized or ambiguous titles', async t => {
  const title = 'Bridge resonance and dynamic deflection under moving railway loads';
  const { store, id, read, add } = folderFixture(t, [
    ['first1', title], ['second2', title], ['hold3'], ['omit4'],
  ]);
  store.project(id, p => {
    recordScreening(p, { id: 'hold3', status: '暂缓', reason: '等待复核' });
    recordScreening(p, { id: 'omit4', status: '排除', reason: '不符合本轮问题' });
  });
  const protectedRows = structuredClone(store.active.papers.slice(2));
  const exact = pdf(en, title + ' DOI: 10.0000/second2');
  const unknown = pdf(en, 'Unknown study. DOI: 10.0000/other5');
  const ambiguous = pdf(en, title);
  add('a-ambiguous.pdf', ambiguous);
  add('b-exact.pdf', exact);
  add('archive/renamed.PDF', exact);
  add('c-other.pdf', unknown);
  add('held.pdf', pdf(en, 'DOI: 10.0000/hold3'));
  add('excluded.pdf', pdf(en, 'DOI: 10.0000/omit4'));
  add('notes.txt', en);
  const first = await read();
  assert.deepEqual(first, { total: 6, learned: 1, duplicate: 1, unmatched: 2, excluded: 2, failed: 0, skipped: 1, limited: false });
  assert.equal(store.active.papers.length, 4);
  assert.deepEqual(store.active.papers.slice(2), protectedRows);
  assert.equal(store.active.papers[0].knowledgeId, undefined);
  assert.equal(store.active.evidence.length, 1);
  const [card] = verifySources(store, store.active);
  assert.equal(card.paperId, 'second2');
  assert.equal(card.attachment.digest, hash(exact));
  for (const original of [unknown, ambiguous]) {
    assert.ok(!fs.existsSync(store.blobPath(hash(original))));
  }
  const next = await read();
  assert.deepEqual(next, { ...first, learned: 0, duplicate: 2 });
  assert.equal(store.active.evidence[0].id, card.id);
  assert.equal(store.state.knowledge.filter(k => k.origin === 'file').length, 1);
});

test('a damaged PDF can be replaced after an online failure without changing a prior screening decision', async t => {
  const { store, id, read, add } = folderFixture(t, [['late1'], ['known2']]);
  store.project(id, p => {
    recordFailure(p, p.papers[0], new Error('Unavailable'), '在线');
    recordScreening(p, { id: 'known2', status: '排除', reason: '已人工判断' });
  });
  const prior = structuredClone(store.active.papers[1]);
  add('protected.pdf', pdf(en, 'DOI: 10.0000/known2'));
  add('late.pdf', 'unreadable PDF');
  for (let i = 0; i < 2; i++) {
    const result = await read();
    assert.equal(result.failed, 1);
    assert.equal(result.learned, 0);
    assert.equal(result.excluded, 1);
    assert.deepEqual(store.active.papers[1], prior);
    assert.equal(store.active.evidence.length, 0);
  }
  add('late.pdf', pdf(en, 'DOI: 10.0000/late1'));
  const repaired = await read();
  assert.equal(repaired.failed, 0);
  assert.equal(repaired.learned, 1);
  assert.equal(store.active.papers.length, 2);
  assert.deepEqual(store.active.papers[1], prior);
  assert.equal(store.active.papers[0].readStatus, '已入库');
  assert.equal(store.active.papers[0].readError, '');
  assert.equal(verifySources(store, store.active)[0].paperId, 'late1');
  const history = store.active.readLog.filter(entry => entry.paperId === 'late1');
  assert.equal(history[0].learned, false);
  assert.equal(history.at(-1).learned, true);
});

test('unmatched folder files leave no raw or extracted object until import is requested', async t => {
  const { store, read, add, root } = folderFixture(t, [['other1']]);
  const objects = () => fs.readdirSync(path.join(store.root, 'objects')).sort();
  const before = objects();
  add('unrelated.pdf', pdf(en, 'DOI: 10.0000/fresh2'));
  assert.equal((await read()).unmatched, 1);
  assert.deepEqual(objects(), before);
  const saved = fs.readFileSync(store.file, 'utf8');
  assert.ok(!saved.includes('10.0000/fresh2') && !saved.includes('unrelated.pdf'));
  assert.ok(!saved.includes(JSON.stringify(root)));
  assert.equal(store.active.papers.length, 1);
  assert.equal(store.state.knowledge?.length ?? 0, 0);
  assert.equal((await read({ matchedOnly: false, screen: false })).learned, 1);
  assert.equal(store.active.papers.length, 2);
  assert.equal(store.active.papers[1].status, '待精读');
  assert.equal(store.active.evidence.length, 1);
  assert.equal(usableEvidence(store.active).length, 0);
});

test('cancelling a folder read during scoring leaves the current PDF available for retry', async t => {
  const { store, read, add } = folderFixture(t, [['retry1']]);
  add('cancel.pdf', pdf(en, 'DOI: 10.0000/retry1'));
  const ctrl = new AbortController();
  const semantic = async () => { ctrl.abort(); return new Map(); };
  await assert.rejects(read({}, { ...io, semantic }, ctrl.signal), { name: 'AbortError' });
  assert.equal(store.active.evidence.length, 0);
  assert.equal(store.active.papers[0].knowledgeId, undefined);
  assert.equal((await read()).learned, 1);
  assert.equal(verifySources(store, store.active).length, 1);
});

test('a unique normalized title fills a missing record and invalidates only when new evidence arrives', async t => {
  const { store, id, read, add } = folderFixture(t, [
    ['one1'], ['two2', 'Vibration of railway bridges under a moving-load model'],
  ]);
  add('first.pdf', pdf(en, 'DOI: 10.0000/one1'));
  await read();
  store.project(id, screenAutomatically);
  const screen = activeEvidenceDecision(store.active);
  assert.equal(screen.pending, 1);
  await checkClaims(store, id, signal);
  const adopted = await stageAndAudit(store, id, 'topic');
  add('incomplete.pdf', 'broken PDF');
  const retry = await read();
  assert.equal(retry.duplicate, 1);
  assert.equal(retry.failed, 1);
  assert.equal(activeEvidenceDecision(store.active).id, screen.id);
  assert.equal(store.active.selected.topic, adopted.id);

  add('incomplete.pdf', pdf(en, 'Vibration of Railway Bridges under a Moving Load Model'));
  const result = await read();
  assert.equal(result.learned, 1);
  assert.equal(result.duplicate, 1);
  assert.equal(store.active.selected.topic, undefined);
  assert.equal(activeEvidenceDecision(store.active), null);
  assert.deepEqual(verifySources(store, store.active).map(card => card.paperId), ['one1', 'two2']);
  store.project(id, screenAutomatically);
  assert.equal(activeEvidenceDecision(store.active).pending, 0);
  assert.notEqual(activeEvidenceDecision(store.active).id, screen.id);
});

test('choose a separate Europe PMC registry with no preloaded evidence or credentials', t => {
  const {store}=fixture(t,{points:9,online:'on',corpus:'pmc'});
  const p=store.active;
  assert.equal(p.papers.length,50);
  assert.equal(new Set(p.papers.map(r=>r.doi)).size,50);
  assert.ok(p.papers.every(r=>r.openUrls[0]==='https://europepmc.org/articles/'+r.pmcid+'?pdf=render'));
  assert.equal(p.evidence.length,0);
  assert.equal(p.readOnline,true);
  assert.equal(trainProject(store,{points:9,online:'on'}).papers.length,22);
  assert.equal(trainProject(store,{points:9,corpus:'pmc'}).papers.length,0);
});
