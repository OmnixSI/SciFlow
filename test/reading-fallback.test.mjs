import test from 'node:test';
import assert from 'node:assert/strict';
import { versionWarning, extractPassage, matchesLocation, paperForFile } from '../src/reading.mjs';

const paper = { id:'paper-a', doi:'10.5555/1234', title: 'High speed train resonance and response of bridge decks' };
const project = { papers:[paper], question:'铁路桥梁共振与列车速度', scope:'移动荷载', searchPlan:{} };

test('match last-page translated heading only with an author line and no conflicting DOI', () => {
  const title = paper.title.toUpperCase().replace('AND RESPONSE', 'AND\nRESPONSE');
  const pages = '第 1 页\n鉄道橋の共振\n第 2 页\n' + title;
  const match = text => paperForFile(project,'test.pdf',text,'digest').id === paper.id;
  // Keep the translation outside the first-page scan.
  const text = pages.replace('鉄道橋の共振', '本文。'.repeat(1800));
  assert.equal(match(text + '\nJo BRIDGE and A. COAUTHOR'),true);
  assert.equal(match(text + '\nJournal of Engineering, 2003.'),false);
  assert.equal(match('10.5555/other\n' + text + '\nJo BRIDGE'),false);
});

test('ignore keyword lists and Russian bibliography while matching complete statements', async () => {
  const statement = 'Резонанс возникает при высокой скорости движения поезда по мосту.';
  const body = '第 1 页\nKey Words : railway bridge, resonance, train speed, modal response, moving loads.\n第 2 页\n' +
    statement + '\n' + 'Материал. '.repeat(60) + '\nБиблиографический список\nA study of bridge resonance due to high speed trains and moving loads.';
  const result = await extractPassage(project, body);
  assert.equal(result.excerpt,statement);
  assert.ok(matchesLocation(body,result));
  assert.ok(result.tags.includes('共振'));
});

test('small-cap headings end body text before a reference list, without discarding the last result', async () => {
  const line = 'Bridge vibration increased as the moving load speed increased over the examined range.';
  const text = '第 1 页\n' + 'No match. '.repeat(70) + line + '\n第 2 页\nR EFERENCES \n' +
    '[1] Authors A. Railway bridge resonance and train speed effects on the dynamic amplification factor of simply supported beams.';
  assert.equal((await extractPassage(project, text)).excerpt, line);
});

test('separate preprints and conflicting printed DOIs from automatic citation candidates', () => {
  assert.match(versionWarning(paper,'第 1 页\nCite this: DOI: 10.5555/1235 \nOther text'), /不一致/);
  assert.match(versionWarning(paper,'第 1 页\nDOI: https://doi.org/10.5555/preprint\nVersion of Record'), /预印本/);
  assert.equal(versionWarning(paper,'第 1 页\nDOI: 10.5555/1234, Volume 1\n第 2 页\nDOI: 10.5555/other'), '');
});

test('local imports recover wrapped DOI and checked title but never reconcile two unrelated DOI by guesswork', () => {
  const read = (text, metadata) => paperForFile({papers:[]},'file.pdf','第 1 页\n' + text,'hash',metadata);
  const title = 'Moving trains on a single railway bridge';
  assert.equal(read(title + '\n10.5555/\nabc444\n第 2 页\n10.7777/other',{title}).title,title);
  assert.equal(read(title + '\n10.5555/\nabc444\n第 2 页\n10.7777/other').doi,'10.5555/abc444');
  assert.equal(read('doi.org/10.5555/abc\n444\nFooter 10.5555/abc444').doi,'10.5555/abc444');
  assert.equal(read('doi:10.1234 / bridge / 24').doi,'10.1234/bridge/24');
  assert.equal(read('10.1234/10.1234/train.42').doi,'10.1234/train.42');
  assert.equal(read('10.5555/aaa12 10.7777/other',{title}).doi,'');
  assert.equal(read('10.5555/aaa12 10.7777/other',{title,doi:'10.7777/other'}).doi,'10.7777/other');
  assert.equal(read('10.5555/a111',{title,doi:'10.1111/b222'}).title,'file.pdf');
  assert.equal(read('10.5555/a111',{title,doi:'10.1111/b222'}).doi,'');
});

test('exclude singular numbered Reference headings and bullet bibliography fragments', async () => {
  const body = 'Material. '.repeat(72);
  const citation = 'Journal of Structural Engineering, 116(7), 1751-1771. • Yu L. (2002), Bridge resonance and moving loads.';
  for (const section of ['', '\n7.   Reference \n']) {
    await assert.rejects(extractPassage(project,body + section + citation), /未找到/);
  }
});

test('explicit preprint declarations require version checks even when a DOI is known', () => {
  for (const declaration of ['∗ Preprint of an article accepted for publication','A PREPRINT','Preprint submitted to Bridges','arXiv:2309.12345v3']) {
    assert.match(versionWarning(paper,'第 1 页\n' + declaration), /预印本/);
  }
  assert.equal(versionWarning(paper,'Our method extends a previous preprint and tests it on railway bridges.'), '');
});

test('exclude article-title footers and references joined to the heading by PDF extraction', async () => {
  const body = 'Material. '.repeat(70);
  const title = 'Active Control of Nonlinear Vibrations in Railway Bridges due to Vertical Moving Loads';
  const line = 'A moving load increases bridge vibration when the train approaches the resonance speed.';
  const page = '第 1 页\n' + body + line + '\n第 2 页\nCitation: Author. ' + title +
    '.\nReferences: 31   [1] Bridge resonance and vibration due to speed of train and moving loads at different frequencies.';
  const { excerpt } = await extractPassage(project,page,undefined,undefined,title);
  assert.equal(excerpt,line);
});

test('skip a contents page and an OCR keyword list before the dissertation body', async () => {
  const line = 'In the experiment, the bridge vibration increased with train speed near resonance.';
  const text = '第 1 页\nTABLE OF CONTENTS\n' + 'Title 4\n'.repeat(80) +
    'REFERENCES   126\n第 2 页\nKey Merds : Railway Bridge, Vibration, Resonance, Train Speed, Moving Load.\n' + line;
  assert.equal((await extractPassage(project,text)).excerpt,line);
});

test('Korean body statements and spaced Japanese headings retain the original page and text', async () => {
  for (const line of ['주행하중 시험에서 교량 구조물의 변위와 진동 응답을 계측하고 열차의 속도에 따른 변화를 비교하였다.',
    '本 研 究 で は , 走 行 車 両 に よ る 動 的 荷 重 を 受 け る 高 架 橋 の 振 動 を モ ー ド 解 析 を 用 い て 解 析 し た .']) {
    const text = '第 2 页\n' + line;
    const passage = await extractPassage(project,text);
    assert.equal(passage.excerpt,line);
    assert.ok(matchesLocation(text,passage));
    assert.ok(passage.tags.includes('桥梁'));
  }
});

test('prefer self-contained statements over detached table cells, vague promises and numbered headings', async () => {
  const line = 'The simulation provides bridge vibration estimates for a range of moving loads.';
  const text = '第 6 页\nIt is widely used for checking bridge vibration, train speed and railway bridge resonance. ' +
    'When this novel technology is applied to moving loads and train speed for bridge vibrations, it shows excellent potential.\n' +
    '3.2. Numerical Results\n' + line;
  const item = await extractPassage(project, text);
  assert.equal(item.excerpt,line);
  assert.ok(matchesLocation(text,item));
});

test('a detached demonstrative should not stand for unmentioned forces', async () => {
  const line = 'Bridge vibrations can be measured using sensors on the railway bridge deck.';
  const text = 'These dynamic effects can modify the response of railway bridges near resonance. ' + line;
  assert.equal((await extractPassage(project,text)).excerpt,line);
});
