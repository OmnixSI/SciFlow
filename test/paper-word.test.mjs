import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import JSZip from 'jszip';
import { paperWord } from '../src/paper-word.mjs';

test('Word manuscript keeps editable equations, tables, figures and numeric citations with the corresponding sections', async () => {
  const png = readFileSync(new URL('../docs/bridge-study/speed.png', import.meta.url));
  const bytes = await paperWord({
    title: '车速与动力系数', abstract: '动力响应受工况影响。', keywords: ['桥梁', '动力响应'],
    sections: [
      { key: 'methods', heading: '模型', paragraphs: ['以 f₁ 为基频［1， 2］。'] },
      { key: 'results', heading: '响应', paragraphs: ['采样区间 [72, 432] km/h。'] },
      { heading: '讨论', paragraphs: ['x < 3 & y > 1。'] },
    ],
    equations: [{ label: '频率', terms: [{ text: 'f', sub: 'n' }, { text: ' = ' },
      { text: 'n', sup: '2' }, { text: 'f', sub: '1' }] }],
    tables: [{ caption: '峰值工况', headers: ['速度 / (km·h⁻¹)', '动力系数'], rows: [['361.44', '2.55137']] }],
    figures: [{ caption: '速度比与动力系数', png }], references: ['文献甲', '文献乙'],
  });
  assert.ok(Buffer.isBuffer(bytes));
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const xml = await zip.file('word/document.xml').async('string');
  const styles = await zip.file('word/styles.xml').async('string');
  const positions = ['1　模型', '<m:oMath>', '(1)', '2　响应', '表 1', '<w:tbl>', '<w:drawing>', '图 1　',
    '3　讨论', '参考文献', '文献甲', '文献乙'].map(part => xml.indexOf(part));
  assert.ok(positions.every((value, i) => value > (i ? positions[i - 1] : -1)));
  assert.match(xml, /<m:sSub>.*?<m:sSup>/);
  assert.match(styles, /Cambria Math/);
  assert.match(xml, /w:eastAsia="黑体"/);
  assert.match(xml, /w:ascii="Times New Roman"[^>]+w:eastAsia="宋体"/);
  assert.doesNotMatch(xml + styles, /<w:color w:val="(?!000000)/);
  assert.equal(xml.match(/<w:shd [^>]*w:fill="FFFFFF"/g).length, 4);
  assert.equal(xml.match(/w:val="single" w:color="000000"/g).length, 6);
  assert.match(xml, /<w:vertAlign w:val="subscript"\/><\/w:rPr><w:t[^>]*>1</);
  assert.match(xml, /<w:vertAlign w:val="superscript"\/><\/w:rPr><w:t[^>]*>\[1,2\]</);
  assert.match(xml, /\[72, 432\]/);
  assert.match(xml, /x &lt; 3 &amp; y &gt; 1/);
  assert.deepEqual(await zip.file(/^word\/media\/.+\.png$/)[0].async('nodebuffer'), png);
  assert.match(await zip.file('word/footer1.xml').async('string'), /PAGE/);
});

test('Word export escapes source text, supports drafts without graphics and rejects malformed exhibits', async () => {
  const zip = await JSZip.loadAsync(await paperWord({ title: '研究\0题目<w:instrText> & "稿件"' }));
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /研究题目&lt;w:instrText&gt; &amp;/);
  assert.doesNotMatch(xml, /<w:instrText>|<w:drawing>|<w:tbl>|参考文献/);
  await assert.rejects(paperWord({ title: '图件', figures: [{ png: Buffer.from('txt') }] }), /PNG/);
  await assert.rejects(paperWord({ title: '表格', tables: [{ headers: ['A'], rows: [[1, 2]] }] }), /列数/);
});

test('manual Word layout places each numbered exhibit once, keeps nested math editable and respects page starts', async () => {
  const png = readFileSync(new URL('../docs/bridge-study/speed.png', import.meta.url));
  const paper = {
    title: '列车过桥', sectionPerPage: true, titlePage: true, referencesPageBreak: true,
    sections: [
      { heading: '方法', paragraphs: ['速度定义。', '沿车速扫描。'], blocks: [{ after: 1, equation: 1 }] },
      { heading: '结果', paragraphs: ['峰值工况。'], blocks: [{ after: 0, figure: 1 }, { after: 1, table: 1 }] },
      { heading: '讨论', pageBreakBefore: false, blocks: [{ figure: 2, pageBreakBefore: true }] },
    ],
    equations: [
      { label: '速度比', terms: [{ text: 'η = ' }, { numerator: [{ text: 'v' }],
        denominator: [{ sqrt: [{ text: 'u', sub: 'i', sup: '2' }] }] }] },
      { label: '推导', lines: [[{ text: 'p = a' }], [{ text: '+ b' }]] },
    ],
    tables: [{ caption: '峰值', headers: ['速度'], rows: [['361.44']] }],
    figures: [{ caption: '速度变化', png, widthCm: 10 }, { caption: '对照曲线', png }],
    references: ['甲'],
  };
  const zip = await JSZip.loadAsync(await paperWord(paper));
  const xml = await zip.file('word/document.xml').async('string');
  const order = ['速度定义。', '<m:f>', '<m:rad>', '<m:sSubSup>', '(1)', '沿车速扫描。', '推导', '(2)',
    '2　结果', '图 1　', '峰值工况。', '表 1　', '3　讨论', '图 2　', '参考文献'].map(tag => xml.indexOf(tag));
  assert.ok(order.every((pos, index) => pos > (index ? order[index - 1] : -1)));
  assert.equal(xml.match(/<w:pageBreakBefore\/>/g).length, 4);
  assert.equal(xml.match(/<w:drawing>/g).length, 2);
  assert.equal(xml.match(/<w:tbl>/g).length, 1);
  assert.equal(xml.match(/<m:oMath>/g).length, 3);
  assert.equal(xml.match(/\(2\)/g).length, 1);
  const figureWidth = Number(xml.match(/<wp:extent cx="(\d+)"/)[1]);
  assert.ok(Math.abs(figureWidth / 360000 - 10) < 0.02);
  for (const blocks of [[{ figure: 3 }], [{ table: 1, after: 2 }], [{ equation: 1 }, { equation: 1 }]]) {
    await assert.rejects(paperWord({ ...paper, sections: [{ heading: '试验', blocks }] }), /图表或公式/);
  }
});
