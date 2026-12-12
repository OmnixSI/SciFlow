import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { demoProject } from '../src/files.mjs';
import { addArtifact, addSession, computeFigure, hash, saveDraft } from '../src/domain.mjs';
import { readSource, sourcePage } from '../src/sources.mjs';
import { addClip, clipImpact, reviewClip, linkPassage, clipStatus, relinkClip, markRevision } from '../src/clips.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-clips-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  const p = demoProject(store);
  const a = addArtifact(p, addSession(p, 'figure', '试验'), { provider: 'local', inputs: [],
    request: '最大的误差是多少？', body: { title: '图 1', summary: '温度。条件不同，温度。',
      figure: computeFigure(store.getBlob(p.datasets[0].digest).toString(), p.datasets[0], p.plot) } });
  store.update(s => { s.projects.push(p); s.active = p.id; });
  return { dir, p, a, store };
}

test('v0.6 workspace is snapshotted before the first write, and an interrupted attempt cannot replace a finished one', t => {
  const { dir, p, store } = fixture(t);
  p.discussions = [{ status: 'running', stage: 'figure', branches: [
    { status: 'done', messages: [{ text: '原有回答' }] }, { status: 'running', messages: [] }] }];
  p.investigations = [{ status: 'running', records: [{ title: '已有材料' }] }];
  const old = JSON.stringify({ schema: 1, active: p.id, projects: [p], settings: {} });
  fs.writeFileSync(store.file, old);
  const resumed = new Store(dir);
  assert.equal(resumed.active.discussions[0].branches[0].status, 'done');
  assert.equal(resumed.active.discussions[0].branches[1].status, 'interrupted');
  assert.equal(resumed.active.investigations[0].status, 'interrupted');
  assert.equal(resumed.active.investigations[0].records.length, 1);
  assert.equal(resumed.active.artifacts[0].id, p.artifacts[0].id);
  const backups = path.join(dir, 'backups');
  const files = fs.readdirSync(backups);
  assert.equal(hash(fs.readFileSync(path.join(backups, files[0]))), hash(old));
  assert.deepEqual(new Store(dir).state, JSON.parse(fs.readFileSync(store.file)));
  assert.equal(fs.readdirSync(backups).length, 1);
});

test('highlights resolve verified selections including duplicate strings and reject unsourced AI evidence', async t => {
  const { store, p, a } = fixture(t);
  const src = await readSource(store, p, { kind: 'response', id: a.id });
  assert.throws(() => addClip(p, src, { quote: '温度' }), /重复|多处/);
  assert.throws(() => addClip(p, src, { quote: '不存在' }), /选区|原文/);
  const form = { start: src.text.lastIndexOf('温度'), quote: '温度', type: 'idea' };
  assert.throws(() => addClip(p, src, { ...form, type: 'evidence' }), /原文/);
  const clip = addClip(p, src, form);
  assert.equal(clip.before, '温度。条件不同，');
  assert.equal(clip.status, 'saved');
  assert.equal(addClip(p, src, form).id, clip.id);
  assert.throws(() => reviewClip(p, { id: clip.id, status: 'adopted' }), /理由|依据/);
  await assert.rejects(readSource(store, p, { kind: 'response', id: 'unknown' }), /当前项目|找不到/);
});

test('CSV row and figure point use the stored original bytes, including when an older figure was selected', async t => {
  const { store, p, a } = fixture(t);
  const d = p.datasets[0];
  const row = await readSource(store, p, { kind: 'row', id: d.id, row: 2 });
  assert.equal(row.digest, d.digest);
  assert.match(row.text,/temperature_c = 10/);
  const point = await readSource(store, p, { kind: 'point', id: a.id, row: 2 });
  assert.equal(point.text, row.text);
  assert.equal(point.ref.row, 2);
  assert.equal(point.version === row.version, false);
  await assert.rejects(readSource(store, p, { kind: 'row', id: d.id, row: 22 }), /行/);
  const clip = addClip(p, point, { type: 'result', quote: point.text });
  assert.equal(clipStatus(p, clip), 'saved');
  fs.writeFileSync(store.blobPath(d.digest), 'unverified');
  await assert.rejects(readSource(store, p, point.ref),/校验/);
});

test('statement-level links preserve two-way anchors, show exact impact, and never silently relocate outdated evidence', async t => {
  const { p, store } = fixture(t);
  const ev = p.evidence[0];
  const source = await readSource(store, p, { kind: 'evidence', id: ev.id });
  const clip = addClip(p, source, { type:'evidence', quote:'两类误差采用同一传感器参照与毫米单位。' });
  saveDraft(p,{ sections: [{ key:'methods',text:'对齐条件。两组误差采用相同单位。' },{key:'results',text:'没有使用这条摘录。'}] });
  const adoption = { id:clip.id, status:'adopted', reason:'本人核过单位与参照', claim:'两组误差口径一致' };
  reviewClip(p, adoption);
  const link = linkPassage(p, { clipId:clip.id, section:'methods', quote:'两组误差采用相同单位。' });
  assert.equal(link.draftId, p.draft.id);
  assert.deepEqual(clipImpact(p, clip.id).sections, ['methods']);
  assert.throws(() => reviewClip(p, { id:clip.id, status:'withdrawn',reason:'修正' }), /影响/);
  ev.excerpt = '更新。' + ev.excerpt;
  assert.equal(clipStatus(p, clip),'stale');
  assert.throws(()=>reviewClip(p,adoption), /变化|版本/);
  const updated = await readSource(store,p,clip.ref);
  relinkClip(p, clip.id, updated);
  assert.equal(clip.status,'saved');
  assert.equal(clip.history[0].version,source.version);
  assert.equal(clipImpact(p, clip.id).links[0].state,'stale');
  reviewClip(p,adoption);
  linkPassage(p,{clipId:clip.id,section:'methods',quote:'两组误差采用相同单位。'});
  assert.equal(clipImpact(p,clip.id).links[0].state,'current');
  const impact=clipImpact(p,clip.id);
  reviewClip(p,{id:clip.id,status:'withdrawn',reason:'范围调整',impact:impact.checksum});
  assert.equal(clipStatus(p,clip),'withdrawn');
  assert.equal(clipImpact(p,clip.id).links[0].state,'withdrawn');
  assert.equal(p.draft.stale,false);
});

test('source reader preserves page and position and rejects a text selection spanning pages', async t => {
  const { store,p }=fixture(t);
  const ev = p.evidence[0];
  ev.attachment = { name:'源文.md', digest:store.putBlob(Buffer.from('第 1 页\n前言\n\n第 2 页\n第二段。')), extension:'.md' };
  const source = await readSource(store,p,{kind:'original',id:ev.id});
  const range=sourcePage(source.text,source.text.indexOf('第二'));
  assert.equal(range.page,2);
  const c=addClip(p,source,{type:'evidence',quote:'第二段。'});
  assert.equal(c.page,2);
  assert.throws(()=>addClip(p,source,{type:'evidence',quote:'前言\n\n第 2 页\n第二段。'}),/跨页/);
  const old=p.datasets[0];
  const later={...old,id:'csv-later',digest:hash('another file')};
  p.datasets.push(later);
  markRevision(p,old.id,later.id,'新增观测');
  assert.equal(clipStatus(p,c),'saved');
  assert.throws(()=>markRevision(p,later.id,old.id,'循环'),/循环|已有|版本/);
});
