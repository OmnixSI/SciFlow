import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import JSZip from 'jszip';
import { paperSlides } from '../src/paper-slides.mjs';
import { bridgeTalk } from '../tools/bridge-talk.mjs';

test('talk keeps claims, editable equation runs, figure, data, and citations in manuscript order', async () => {
  const png = fs.readFileSync(new URL('../docs/bridge-study/speed.png', import.meta.url));
  const paper = {
    title: '列车过桥 <工况 A> & B',
    abstract: '动力系数随速度比非单调变化。',
    talk: { abstract: '采样网格上的峰值为 2.55137。', results: ['最大 DAF 为 2.55137。', '仿真结果 [1]。'] },
    sections: [
      { heading: '方法', paragraphs: ['均匀简支梁。'] },
      { key: 'results', heading: '结果', paragraphs: ['采样点有局部峰值。最大 DAF 为 2.55137。静力影响线叠加。数值来自仿真 [1]。'] },
      { heading: '结论', paragraphs: ['网格峰值受编组影响。'] },
    ],
    equations: [{ label: '速度比', terms: [{ text: 'η = v / (Df', sub: '1' }, { text: ')' }] }],
    tables: [{ caption: '网格最大值', headers: ['速度', 'DAF'], rows: [['361.44', '2.55137']] }],
    figures: [{ caption: '速度比与动力系数', png, notes: '定位曲线右侧的局部峰。' }], references: ['A & B. Example.'],
  };
  const buffer = await paperSlides(paper);
  assert.ok(Buffer.isBuffer(buffer));
  const zip = await JSZip.loadAsync(buffer);
  const xml = name => zip.file('ppt/' + name + '.xml').async('string');
  const slide = number => xml('slides/slide' + number);
  const notes = number => xml('notesSlides/notesSlide' + number);
  assert.match(await xml('presentation'), /<p:sldSz cx="12192000" cy="6858000"/);
  assert.match(await slide(1), /列车过桥 &lt;工况 A&gt; &amp; B/);
  assert.match(await slide(1), /采样网格上的峰值/);
  assert.match(await notes(1), /非单调变化/);
  assert.match(await slide(3), /baseline="-40000"/);
  assert.match(await slide(4), /2\.55137/);
  assert.match(await slide(4), /仿真结果 \[1\]/);
  assert.match(await notes(4), /静力影响线叠加。数值来自仿真 \[1\]/);
  assert.match(await slide(5), /<p:pic>[\s\S]+图 1　速度比与动力系数/);
  assert.match(await notes(5), /定位曲线右侧的局部峰/);
  assert.deepEqual(await zip.file(/^ppt\/media\/.*\.png$/)[0].async('nodebuffer'), png);
  assert.match(await slide(6), /表 1　网格最大值[\s\S]+<a:tbl>[\s\S]+361\.44/);
  assert.match(await slide(7), /网格峰值受编组影响/);
  assert.match(await slide(8), /\[1\] A &amp; B/);
});

test('fractions and radicals from the manuscript stay editable in slide equations and readable in notes', async () => {
  const fraction = { numerator: [{ text: 'k', sub: '1' }], denominator: [{ text: 'm' }] };
  const equation = { label: '圆频率', terms: [{ text: 'ω = ' }, { sqrt: [fraction] }] };
  const zip = await JSZip.loadAsync(await paperSlides({ equations: [equation] }));
  assert.match(await zip.file('ppt/slides/slide2.xml').async('string'), /√\([\s\S]+<a:t>k<\/a:t>[\s\S]+baseline="-40000"/);
  assert.match(await zip.file('ppt/notesSlides/notesSlide2.xml').async('string'), /ω = √\(\(k_1\)\/\(m\)\)/);
});

test('table continuations retain the row key and column headers with no source mutation', async () => {
  const headers = ['工况', 'A', 'B', 'C', 'D', 'E', 'F'];
  const rows = Array.from({ length: 6 }, (_, row) => headers.map(key => key + row));
  const paper = { title: '对照组', tables: [{ caption: '工况对照', headers, rows }] };
  const saved = structuredClone(paper);
  const zip = await JSZip.loadAsync(await paperSlides(paper));
  assert.deepEqual(paper, saved);
  const slides = zip.file(/^ppt\/slides\/slide\d+\.xml$/);
  assert.equal(slides.length, 5);
  const last = await zip.file('ppt/slides/slide5.xml').async('string');
  assert.match(last, /<a:t>工况<\/a:t>[\s\S]+<a:t>F<\/a:t>[\s\S]+工况5[\s\S]+F5/);
  await assert.rejects(paperSlides({ ...paper, figures: [{ png: Buffer.from('corrupt') }] }), /PNG/);
});

test('bridge defense puts each of seven figures beside its interpretation and includes the speaker script', async () => {
  const png = fs.readFileSync(new URL('../docs/bridge-study/speed.png', import.meta.url));
  const ids = ['scheme', 'span-frequency', 'car-bogie', 'axle-damping', 'map', 'branches', 'history'];
  const figures = ids.map(id => ({ id, caption: id, png }));
  const input = { title: '高速铁路简支梁动力系数的无量纲分析', figures, references: ['A', 'B', 'C'] };
  assert.throws(() => bridgeTalk({ ...input, figures: figures.toReversed() }), /原文顺序/);
  const zip = await JSZip.loadAsync(await paperSlides(bridgeTalk(input)));
  const slide = n => zip.file('ppt/slides/slide' + n + '.xml').async('string');
  const notes = n => zip.file('ppt/notesSlides/notesSlide' + n + '.xml').async('string');
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length, 13);
  assert.equal(zip.file(/^ppt\/notesSlides\/notesSlide\d+\.xml$/).length, 13);
  for (const [i, n] of [3, 5, 6, 7, 8, 9, 11].entries()) {
    assert.ok((await slide(n)).includes('图 ' + (i + 1) + '　' + ids[i]));
    assert.ok((await notes(n)).includes('。'));
  }
  assert.match(await slide(4), /2\.55137[\s\S]+1\.0034[\s\S]+2\.551406/);
  assert.match(await slide(5), /451\.80 km\/h/);
  assert.match(await slide(10), /30\.51–30\.52[\s\S]+20\.88–21\.01/);
  assert.match(await notes(11), /98 个工况/);
  assert.match(await slide(12), /先扫全域/);
  assert.match(await slide(13), /\[3\] C/);
});
