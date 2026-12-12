import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { readOpenPaper } from '../src/open-literature.mjs';

const title = 'Railway bridge vibrations under moving loads';
const doi = '10.1234/rail.17';
const url = 'https://repository.example/study.pdf';
const authors = ['J. Andreev', 'M. Kimura'];
const paper = { title, doi, authors, url };
test.beforeEach(t => t.mock.method(dns, 'lookup', async () => [{ family: 4, address: '93.184.216.34' }]));

// Small real PDFs, with each non-Latin heading mapped through a ToUnicode
// CMap. They exercise the same PDF.js reading path as downloaded originals.
function pdf(first, second = [], repeats = 15) {
  const rows = first.concat(second);
  const code = i => (192 + i).toString(16);
  const cmap = ['begincmap', '1 begincodespacerange', '<00> <FF>', 'endcodespacerange',
    rows.length + ' beginbfchar', ...rows.map((line, i) => '<' + code(i) + '> <' +
      Buffer.from(line, 'utf16le').swap16().toString('hex') + '>'), 'endbfchar', 'endcmap'].join('\n');
  const stream = data => '<< /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream';
  const body = '(The maximum bridge deflection depends on the vehicle speed and span length.) Tj T*\n'.repeat(repeats);
  const content = (lines, offset) => stream('BT /F1 9 Tf 25 765 Td 13 TL\n' +
    lines.map((_, i) => '<' + code(i + offset) + '> Tj T*\n').join('') + body + 'ET');
  const page = id => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents ' + id + ' 0 R >>';
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    page(6), page(7), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 8 0 R >>',
    content(first, 0), content(second, first.length), stream(cmap)];
  let file = '%PDF-1.4\n';
  let xref = 'xref\n0 9\n0000000000 65535 f \n';
  for (const [i, part] of parts.entries()) {
    xref += String(file.length).padStart(10, '0') + ' 00000 n \n';
    file += (i + 1) + ' 0 obj\n' + part + '\nendobj\n';
  }
  return Buffer.from(file + xref + 'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n' + file.length + '\n%%EOF\n');
}

function read(routes, overrides = {}) {
  return readOpenPaper(async addr => {
    if (!Object.hasOwn(routes, addr)) return new Response('', { status: 404 });
    const data = routes[addr];
    return typeof data === 'string' ? new Response(data, { headers: { 'Content-Type': 'text/html' } }) :
      Buffer.isBuffer(data) ? new Response(data) : Response.json(data);
  }, { ...paper, ...overrides });
}

test('Korean headings and fullwidth Japanese section numbers retain body and identity checks', async () => {
  for (const heading of ['1. 서론', '1   ．   緒   言', '1 ． は じ め に']) {
    const result = await read({ [url]: pdf([title, heading]) });
    assert.equal(result.format, 'pdf');
  }
  await assert.rejects(read({ [url]: pdf([title, '1. 서론', '참 고 문 헌']) }), /仅有摘要/);
  await assert.rejects(read({ [url]: pdf(['Different title', '1. 서론']) }), /题名或 DOI/);
});

test('J-STAGE OCR damage requires exact publisher translation, native title, DOI and PDF URL', async () => {
  const jp = 'https://www.jstage.jst.go.jp/article/j/4/1/xx/_pdf';
  const page = new URL('_article/-char/en', jp).href;
  const native = '226 高架橋の走行車両による振動の解析';
  const files = edits => ({
    [jp]: pdf([native, 'Railway brldge vibrations', '1．緒 言']),
    [page]: Object.entries({ citation_title: native, citation_doi: doi, citation_pdf_url: jp, title, ...edits })
      .map(([name, value]) => '<meta name="' + name + '" content="' + value + '">').join('')
  });
  assert.equal((await read(files(), { url: jp })).format, 'pdf');
  for (const field of ['citation_title', 'citation_doi', 'citation_pdf_url', 'title']) {
    await assert.rejects(read(files({ [field]: 'incorrect' }), { url: jp }), /题名或 DOI/);
  }
});

test('Russian translated summary must repeat the complete title beside DOI and author names', async () => {
  const first = ['Железнодорожные мосты', 'Аннотация', 'Введение'];
  const summary = ['Andreev Kimura ' + title, 'doi: ' + doi, title, 'Abstract'];
  assert.equal((await read({ [url]: pdf(first, summary) })).format, 'pdf');
  for (const i of [0, 1, 2, 3]) {
    const changed = summary.with(i, 'other');
    await assert.rejects(read({ [url]: pdf(first, changed) }), /题名或 DOI/);
  }
  await assert.rejects(read({ [url]: pdf(['doi: 10.8888/other', ...first], summary) }), /题名或 DOI/);
});

test('acronym expansion needs an explicit definition and matching named authors', async () => {
  const study = { title: 'Using LSTM networks for railway bridge response prediction' };
  const expanded = 'Using Long Short-Term Memory Networks for Railway Bridge Response Prediction';
  const document = pdf([expanded, 'Andreev and Kimura', 'Long short-term memory (LSTM)', '1. Introduction']);
  assert.equal((await read({ [url]: document }, study)).format, 'pdf');
  await assert.rejects(read({ [url]: document }, { ...study, authors: ['J. Andreev', 'N. Smith'] }), /题名或 DOI/);
  await assert.rejects(read({ [url]: pdf([expanded, 'Andreev and Kimura', '1. Introduction']) }, study), /题名或 DOI/);
});

test('an empty DSpace shell resolves only a matching original on the same host', async () => {
  const uuid = 'def56789-abcd-4321-8989-bcdabcdabcda';
  const landing = 'https://repository.example/bitstreams/' + uuid + '/download';
  const api = 'https://repository.example/server/api/core/bitstreams/' + uuid;
  const origin = api + '/content';
  const files = {
    [landing]: '<link title="DSpace Search"><ds-app></ds-app>',
    [api]: { uuid, type: 'bitstream', bundleName: 'ORIGINAL', _links: { content: { href: origin } } },
    [origin]: pdf([title, 'Introduction'])
  };
  assert.equal((await read(files, { url: landing })).url, origin);
  for (const changed of [{ uuid: 'other' }, { bundleName: 'LICENSE' }, { _links: { content: { href: url } } }]) {
    await assert.rejects(read({ ...files, [api]: { ...files[api], ...changed } }, { url: landing }), /DSpace/);
  }
  await assert.rejects(read({ ...files, [origin]: pdf(['Other title', 'Introduction']) }, { url: landing }), /题名或 DOI/);
});

test('EPrints keeps all citation PDF links and verifies each candidate separately', async () => {
  const page = 'https://repository.example/paper';
  const link = name => '<meta name="citation_pdf_url" content="' + name + '">';
  const licence = 'https://repository.example/licence.pdf';
  const files = { [url]: pdf([title, 'Introduction']), [licence]: pdf([title, 'Licence conditions']) };
  for (const links of [[url, licence], [licence, url]]) {
    const result = await read({ ...files, [page]: '<h1>' + title + '</h1>' + links.map(link).join('') }, { url: page });
    assert.equal(result.url, url);
  }
});
