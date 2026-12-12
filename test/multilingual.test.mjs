import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { readOpenPaper } from '../src/open-literature.mjs';

const title = 'Resonance in railway bridges under moving loads';
const url = 'https://www.jstage.jst.go.jp/article/example/1/1/1_1/_pdf';
const doi = '10.1234/railway';
const native = '鉄道橋の共振現象';
test.beforeEach(t => t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]));

// Use a small ToUnicode map so the native title and headings pass through PDF.js.
function fixture(localTitle, introduction, translated = title) {
  const unicode = value => Buffer.from(value, 'utf16le').swap16().toString('hex');
  const stream = value => '<< /Length ' + value.length + ' >>\nstream\n' + value + '\nendstream';
  const map = ['begincmap', '1 begincodespacerange', '<00> <FF>', 'endcodespacerange', '2 beginbfchar',
    '<F1> <' + unicode(localTitle) + '>', '<F2> <' + unicode(introduction) + '>', 'endbfchar', 'endcmap'].join('\n');
  const body = '(Response depends on train speed, span length and natural frequency.) Tj T*\n'.repeat(15);
  const page = id => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents ' + id + ' 0 R >>';
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>', page(6), page(7),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 8 0 R >>',
    stream('BT /F1 9 Tf 25 765 Td 13 TL <F1> Tj T* <F2> Tj T*\n' + body + 'ET'),
    stream('BT /F1 9 Tf 25 765 Td 13 TL\n' + body + '(' + translated + ') Tj ET'), stream(map)];
  let file = '%PDF-1.4\n';
  let index = 'xref\n0 9\n0000000000 65535 f \n';
  for (const [i, part] of parts.entries()) {
    index += String(file.length).padStart(10, '0') + ' 00000 n \n';
    file += (i + 1) + ' 0 obj\n' + part + '\nendobj\n';
  }
  return Buffer.from(file + index + 'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n' + file.length + '\n%%EOF\n');
}

test('Russian introduction and alternate title from the same DOI permit repository recovery', async () => {
  const russian = 'Резонанс железнодорожных мостов';
  const pdf = fixture(russian, 'Введение');
  const repository = 'https://repository.example/paper.pdf';
  const fetcher = async addr => addr.includes('api.openalex.org')
    ? Response.json({ doi, title, alternate_titles: [russian], locations: [{ is_oa: true, pdf_url: repository }] })
    : new Response(pdf);
  const source = await readOpenPaper(fetcher, { title, doi });
  assert.equal(source.url, repository);
  assert.match(source.text, /Введение/);
});

function reader(pdf, fields = {}) {
  return async addr => {
    if (addr === url) return new Response(pdf);
    if (addr === new URL('_article/-char/en', url).href) {
      const meta = { citation_doi: doi, citation_title: native, citation_pdf_url: url, ...fields };
      return new Response(Object.entries(meta).map(([name, content]) => '<meta name="' + name + '" content="' + content + '">').join(''));
    }
    return new Response('', { status: 404 });
  };
}

test('J-STAGE verifies local and translated titles against publisher DOI and PDF metadata', async () => {
  const pdf = fixture(native, 'はじめに');
  const result = await readOpenPaper(reader(pdf), { title, doi, url });
  assert.equal(result.url, url);
  assert.match(result.text, /はじめに/);
  for (const mismatch of [{ citation_title: '異なる日本語題名' }, { citation_doi: '10.1234/different' }, { citation_pdf_url: url + '/other' }]) {
    await assert.rejects(readOpenPaper(reader(pdf, mismatch), { title, doi, url }), /题名或 DOI/);
  }
  await assert.rejects(readOpenPaper(reader(fixture(native, 'はじめに', 'Unrelated paper')), { title, doi, url }), /题名或 DOI/);
});
