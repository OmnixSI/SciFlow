import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { demoProject } from '../src/files.mjs';
import { addArtifact, addSession, computeFigure, hash, saveDraft } from '../src/domain.mjs';
import { currentDatasets } from '../src/revisions.mjs';
import { archiveSnapshot, stateMarkdown } from '../src/handoff.mjs';
import { addressedExperts } from '../src/expert-roles.mjs';
import { exhibitArtifacts } from '../src/publication-links.mjs';
import { readSource, sourcePage } from '../src/sources.mjs';
import { addClip, clipImpact, reviewClip, linkPassage, clipStatus, relinkClip, markRevision, revisionImpact } from '../src/clips.mjs';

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

test('a replaced input follows derived columns and figures while unrelated clips, drafts and decisions survive', async t => {
  const { p, store, a } = fixture(t);
  const src = p.datasets[0];
  const alt = { ...src, id:'replacement', digest:hash('new-condition') };
  const other = { ...src, id:'unrelated' };
  const calc = { ...src, id:'derived', calculation:{ inputId:src.id } };
  const calc2 = { ...src, id:'final', calculation:{ inputId:calc.id } };
  p.datasets.push(alt, other, calc2, calc);
  p.selected.figure = a.id;
  saveDraft(p,{ sections:[{key:'results',text:'原数据。',refs:[a.id]},{key:'discussion',text:'留出组。'}] });
  const paper=addArtifact(p,addSession(p,'writing','当前报告'),{inputs:[{id:a.id}],provider:'local',
    body:{title:'稿件',summary:'已核对',draft:p.draft}});
  p.selected.writing=paper.id;
  const clip = async d => {
    const s = await readSource(store,p,{kind:'row',id:d.id,row:2});
    return addClip(p,s,{type:'result',quote:s.text});
  };
  const stable = await clip(other);
  const c = await clip(calc2);
  reviewClip(p,{id:c.id,status:'adopted',claim:'该点可复现',reason:'比对原始行'});
  linkPassage(p,{clipId:c.id,section:'results',quote:'原数据。'});
  const preview = revisionImpact(p,src.id);
  assert.deepEqual(preview.materials,[src.id,calc.id,calc2.id]);
  assert.deepEqual(preview.sections,['results']);
  assert.deepEqual(preview.figures,[a.id]);
  assert.throws(()=>markRevision(p,src.id,calc.id,'循环'),/派生/);
  assert.equal(p.revisions.length,0);
  p.discussions = [{id:'check',references:[{clipId:c.id}]}];
  assert.throws(()=>markRevision(p,src.id,alt.id,'重新标定',preview.checksum),/影响范围/);
  const impact = markRevision(p,src.id,alt.id,'重新标定',revisionImpact(p,src.id).checksum);
  assert.deepEqual(impact.discussions,['check']);
  assert.equal(p.selected.figure,undefined);
  assert.equal(p.plot,null);
  assert.equal(p.draft.stale,true);
  assert.equal(p.draft.sections.find(s=>s.key==='discussion').text,'留出组。');
  assert.equal(clipStatus(p,c),'stale');
  assert.equal(clipStatus(p,stable),'saved');
  assert.match(stateMarkdown(p),/本人采用 0 条/);
  assert.deepEqual(currentDatasets(p).map(d=>d.id),['replacement','unrelated']);
  p.selected.figure=a.id;
  assert.throws(()=>exhibitArtifacts(p),/主图/);
  delete p.selected.figure;
  const corrected={...calc2,id:'v2',calculation:{inputId:alt.id}};
  p.datasets.push(corrected);
  markRevision(p,calc2.id,corrected.id,'重新运行计算式');
  const source=await readSource(store,p,{kind:'row',id:corrected.id,row:2});
  relinkClip(p,c.id,source);
  assert.equal(clipStatus(p,c),'saved');
  assert.equal(c.history[0].ref.id,calc2.id);
});

test('new versions of unused CSVs preserve the active graph, manual approvals and reversibility', t=>{
  const {p,a}=fixture(t);
  p.selected.figure=a.id;
  p.datasets.push({id:'A',name:'A.csv'}, {id:'B',name:'B.csv'});
  const before=structuredClone(p.selected);
  const impact=markRevision(p,'A','B','更新附表');
  assert.deepEqual(impact.stages,[]);
  assert.deepEqual(p.selected,before);
  assert.equal(exhibitArtifacts(p)[0].id,a.id);
});

test('expert addresses are explicit and private copies cannot leak through the archive thread', t=>{
  const {p,a}=fixture(t);
  assert.deepEqual(addressedExperts('＠数值复核 @反证审查 @数值复核：核对 a@example.com'),
    {roles:['data','skeptic'],question:'核对 a@example.com'});
  assert.deepEqual(addressedExperts('我的疑问 @数值复核').roles,[]);
  assert.deepEqual(addressedExperts('@database').roles,[]);
  const session=p.sessions[0];
  const privateCopy=addArtifact(p,session,{inputs:[],provider:'local',request:'私下讨论的原句',
    body:{summary:'未采纳的分支',discussionId:'discussion-1'}});
  const other=addSession(p,'figure','下一回合',session.id,'summary');
  const snapshot=archiveSnapshot(p);
  assert.ok(snapshot.artifacts.find(x=>x.id===a.id));
  assert.equal(snapshot.sessions.find(s=>s.id===other.id).inherited,null);
  assert.doesNotMatch(JSON.stringify(snapshot),/私下讨论的原句|未采纳的分支/);
  assert.ok(p.artifacts.find(x=>x.id===privateCopy.id));
});
