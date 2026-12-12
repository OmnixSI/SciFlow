import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../src/domain.mjs';
import { literatureAtlas, researchJourney } from '../ui/literature-atlas.mjs';

function example() {
  const project = newProject({ name: '移动荷载' });
  project.papers = [
    { id: 'new', year: 2023, title: '桥梁共振', doi: '10.1234/new', openAlexId: 'W2' },
    { id: 'unknown', title: '未标年份' },
    { id: 'old', year: 1997, title: '移动荷载', doi: '10.1234/old', openAlexId: 'https://openalex.org/W1' },
  ];
  project.evidence = [
    { id: 'a', paperId: 'new', tags: ['共振'], locator: '图一', excerpt: '轴距' },
    { id: 'b', doi: 'https://doi.org/10.1234/OLD', tags: ['共振', '简支梁'], locator: '第 2 页', excerpt: '车长' },
    { id: 'c', paperId: 'old', tags: ['共振'], locator: '第 4 页', excerpt: '列车' },
  ];
  return project;
}

test('atlas sorts known dates, associates legacy DOIs and counts distinct papers per tag', () => {
  const p = example();
  const before = structuredClone(p);
  const html = literatureAtlas(p);
  assert.deepEqual(p, before);
  assert.match(html, /P01 · 1997 · 移动荷载 · 2 张证据/);
  assert.match(html, /P02 · 2023 · 桥梁共振 · 1 张证据/);
  assert.match(html, /P03 · 年份待查 · 未标年份/);
  assert.match(html, /共振 · 2 篇/);
  assert.match(html, /暂无可核对的篇间引文/);
  assert.doesNotMatch(html, /data-edge=/);
});

test('only explicit DOI and OpenAlex references create directed edges, excluding self-links and duplicates', () => {
  const p = example();
  p.papers[0].referencedDois = ['10.1234/OLD', '10.1234/new', '10.1234/other'];
  p.papers[0].referencedWorks = ['W1', 'W2', 'https://openalex.org/W1'];
  const html = literatureAtlas(p);
  assert.equal(html.match(/data-edge=/g).length, 1);
  assert.match(html, /data-edge="p1 p0"/);
  assert.match(html, /被 P02 引用/);
  assert.match(html, /引用 P01/);
});

test('only a current draft marks evidence as cited, separately from stage inputs', () => {
  const p = example();
  p.selected.topic = 'result';
  p.artifacts.push({ id: 'result', stage: 'topic', evidenceIds: ['b'] });
  p.draft = { sections: [{ key: 'methods', refs: ['a', 'b', 'a', 'result'] }] };
  const html = literatureAtlas(p);
  assert.match(html, /2 张已入稿/);
  assert.match(html, /阶段输入 · 选题证据/);
  assert.match(html, /已引用 → 方法/);
  p.draft.stale = true;
  assert.match(literatureAtlas(p), /0 张已入稿/);
  assert.doesNotMatch(literatureAtlas(p), /已引用 →/);
});

test('standalone cards stay accessible, untrusted bibliographic text remains inert', () => {
  const p = newProject({ name: '新项目' });
  assert.equal(literatureAtlas(p), '');
  const unsafe = '"><img src=x onerror="boom">';
  p.evidence.push({ id: unsafe, title: unsafe, knowledgeId: unsafe, locator: unsafe,
    tags: [unsafe], url: 'javascript:evil()', excerpt: unsafe, auto: true, extraction: unsafe });
  const html = literatureAtlas(p);
  assert.match(html, /data-do="readEvidence"/);
  assert.match(html, /data-do="knowledgeDetail"/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img|javascript:|onclick=/);
});

test('journey connects only matching input versions and reports the first blocker', () => {
  const p = example();
  p.selected = { topic: 't', method: 'm' };
  p.artifacts = [{ stage: 'topic', id: 't', checksum: 'new' }, {
    stage: 'method', id: 'm', inputs: [{ id: 't', checksum: 'old' }],
  }];
  const html = researchJourney(p, null, { figure: '核对横轴和纵轴' });
  assert.equal(html.match(/data-do="navigate" data-id="(?:topic|method|figure|writing|review|archive)"/g).length, 7);
  assert.match(html, /核对横轴和纵轴/);
  assert.doesNotMatch(html, /journey-step linked/);
  p.artifacts[1].inputs[0].checksum = 'new';
  assert.match(researchJourney(p), /journey-step linked/);
  assert.match(researchJourney(p, { stage: 'figure' }), /运行中/);
});
