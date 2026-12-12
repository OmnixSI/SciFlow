import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { readOpenPaper, searchOpenAlex } from '../src/open-literature.mjs';

const title = 'Dynamic behaviour of railway bridges under moving loads';
const doi = '10.1234/article';
const url = 'https://journal.example/article';
const plan = { from: 1990, to: 2026, perRound: 6, titleFocus: 'railway bridges' };
const sentence = 'The bridge displacement was computed from the response to successive moving loads. ';
const article = '<article><h1>' + title + '</h1>' +
  '<section class="abstract"><p>Excluded abstract</p></section><h2>Methods</h2>' +
  ('<p>' + sentence.repeat(6) + '</p>').repeat(2) + '<h2>Results &amp; discussion</h2>' +
  ('<p>' + sentence.repeat(6) + '</p>').repeat(2) +
  '<h2>References</h2><p>' + 'Unrelated reference.'.repeat(5) + '</p></article>';
const html = text => new Response(text, { headers: { 'Content-Type': 'text/html;charset=utf-8' } });
const unavailable = () => new Response('', { status: 429, headers: { 'retry-after': '600' } });

test.beforeEach(t => {
  t.mock.method(dns, 'lookup', async host => [{ family: 4, address: host === 'local.example' ? '10.0.0.1' : '93.184.216.34' }]);
});

test('OpenAlex filters years and duplicates, and records explicit reference links', async () => {
  const row = { title, doi: 'https://doi.org/' + doi, publication_year: 2017, best_oa_location: { pdf_url: url },
    id: 'https://openalex.org/W42', referenced_works: ['https://openalex.org/W12'], authorships: [{ author: { display_name: 'A' } }] };
  const papers = await searchOpenAlex(async addr => {
    assert.match(new URL(addr).searchParams.get('filter'), /open_access.is_oa:true,publication_year:1990-2026/);
    return Response.json({ results: [row, { ...row, doi: doi.toUpperCase() }, { ...row, doi: '10.5678/example', publication_year: 1980 }] });
  }, 'railway bridge', plan);
  assert.equal(papers.length, 1);
  assert.deepEqual(papers[0].referencedWorks, row.referenced_works);
  assert.deepEqual(papers[0].openUrls, [url]);
  assert.deepEqual(papers[0].authors, ['A']);
  assert.equal(papers[0].titleMatch, true);
});

test('rate limits fall back to Semantic Scholar and licensed Crossref links, preserving provenance', async () => {
  const scholar = await searchOpenAlex(async addr => addr.includes('semanticscholar.org')
    ? Response.json({ data: [{ title, year: 2001, externalIds: { DOI: doi }, openAccessPdf: { url } }] })
    : unavailable(), 'moving loads', plan);
  assert.match(scholar[0].origin, /Semantic Scholar/);
  const crossref = await searchOpenAlex(async addr => addr.includes('crossref.org')
    ? Response.json({ message: { items: [{ title: [title], DOI: doi, published: { 'date-parts': [[2001]] },
      link: [{ URL: url }], reference: [{ DOI: '10.4321/E' }] }] } }) : unavailable(), 'railway bridge', plan);
  assert.match(crossref[0].origin, /Crossref CC BY/);
  assert.deepEqual(crossref[0].referencedDois, ['10.4321/e']);
  await assert.rejects(searchOpenAlex(unavailable, 'railway', plan), /OpenAlex.*429.*Semantic Scholar.*429.*Crossref.*429/);
});

test('article text excludes abstracts, navigation, scripts and references and retains its persistent source URL', async () => {
  const result = await readOpenPaper(async (addr, init) => {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'manual');
    if (addr === url) return Response.redirect(url + '?code=temporary');
    return html('<nav>Hidden</nav><script>Hidden</script>' + article);
  }, { title, url });
  assert.equal(result.url, url);
  assert.equal(result.format, 'html');
  assert.match(result.text, /bridge displacement/);
  assert.doesNotMatch(result.text, /Hidden|Excluded abstract|Unrelated reference/);
});

test('rejects abstracts, challenge pages, other papers, and conflicting DOI metadata', async () => {
  for (const body of ['<h1>' + title + '</h1><h2>Abstract</h2><p>' + sentence.repeat(50) + '</p>',
    '<title>Verify you are human</title>', article.replace(title, 'Other paper')]) {
    await assert.rejects(readOpenPaper(async () => html(body), { title, url }), /未取得可核验/);
  }
  await assert.rejects(readOpenPaper(async addr => addr === url
    ? html('<meta name="citation_doi" content="10.9999/wrong">' + article) : unavailable(), { title, doi, url }), /DOI 不符/);
});

test('checks every redirect, DNS resolution, credentials and response size before processing', async () => {
  let count = 0;
  for (const bad of ['http://127.0.0.1/a', 'https://[::1]/a', 'https://local.example/a',
    'https://user:password@journal.example/a', 'https://journal.example:8080/a', 'file:///tmp/a']) {
    await assert.rejects(readOpenPaper(async () => { count++; return html(article); }, { title, url: bad }));
    await assert.rejects(readOpenPaper(async () => { count++; return Response.redirect(bad); }, { title, url }));
    assert.equal(count, 1);
    count = 0;
  }
  await assert.rejects(readOpenPaper(async () => new Response(article, { headers: { 'content-length': '99000000' } }),
    { title, url }), /上限/);
});

test('uses repository links only for the requested DOI and recovers after publisher denial', async () => {
  const repository = 'https://repository.example/paper';
  const result = await readOpenPaper(async addr => {
    if (addr === url) return new Response('', { status: 403 });
    if (addr === repository) return html(article);
    if (!addr.includes('api.openaire.eu')) return unavailable();
    const row = { pid: { $: doi }, children: { instance: { accessright: { '@classid': 'OPEN' }, url: { $: repository } } } };
    return Response.json({ response: { results: { result: [{ metadata: { 'oaf:entity': { 'oaf:result': row } } }] } } });
  }, { title, doi, openUrls: [url] });
  assert.equal(result.url, repository);
  assert.match(result.attempts[0], /403/);
});

test('a cancelled job never retries another index or returns a partial article', async () => {
  const controller = new AbortController();
  let calls = 0;
  const fetcher = async () => {
    calls++;
    controller.abort();
    return html(article);
  };
  await assert.rejects(readOpenPaper(fetcher, { title, doi, url }, controller.signal), { name: 'AbortError' });
  await assert.rejects(searchOpenAlex(fetcher, 'railway', plan, controller.signal), { name: 'AbortError' });
  assert.equal(calls, 1);
});

// Build a small, self-contained two-page document. No network, test files, or third-party text required.
function pdfBytes() {
  const lines = [title, '1. Introduction', ...Array(15).fill(sentence)];
  const stream = 'BT /F1 9 Tf 25 765 Td 13 TL\n' + lines.map(s => '(' + s + ') Tj T*').join('\n') + '\nET';
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>';
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>', page, page,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'];
  let file = '%PDF-1.4\n';
  let index = 'xref\n0 7\n0000000000 65535 f \n';
  for (const [i, part] of parts.entries()) {
    index += String(file.length).padStart(10, '0') + ' 00000 n \n';
    file += (i + 1) + ' 0 obj\n' + part + '\nendobj\n';
  }
  return Buffer.from(file + index + 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + file.length + '\n%%EOF\n');
}

test('verified PDFs retain page boundaries and original bytes, and unrelated documents are rejected', async () => {
  const pdf = pdfBytes();
  const fetcher = async () => new Response(pdf);
  const result = await readOpenPaper(fetcher, { title, url });
  assert.equal(result.format, 'pdf');
  assert.equal(result.truncated, false);
  assert.match(result.text, /第 2 页/);
  assert.deepEqual(result.bytes, pdf);
  await assert.rejects(readOpenPaper(fetcher, { title: 'Unrelated science article', url }), /题名/);
});

test('a discovery page may supply a PDF link but does not itself count as text', async () => {
  const pdf = pdfBytes();
  const reader = 'https://www.semanticscholar.org/reader/' + 'a'.repeat(40);
  const linked = 'https://pdfs.semanticscholar.org/bbbb/' + 'b'.repeat(36) + '.pdf';
  const schema = { '@graph': [[{ mainEntityOfPage: new URL(reader).pathname, mainEntity: linked }]] };
  const fetcher = async addr => addr === linked ? new Response(pdf)
    : addr === reader ? html('<script type="application/ld+json">' + JSON.stringify(schema) + '</script>')
    : html('<meta name="citation_pdf_url" content="' + linked + '"><title>' + title + '</title>');
  for (const source of [url, reader]) {
    const result = await readOpenPaper(fetcher, { title, url: source });
    assert.equal(result.format, 'pdf');
    assert.equal(result.url, linked);
  }
});

test('a temporary disconnect retries once, while partial responses never become evidence', async () => {
  let tries = 0;
  const result = await readOpenPaper(async () => {
    if (++tries === 1) throw Object.assign(new Error('Disconnected'), { code: 'ECONNRESET' });
    return html(article);
  }, { title, url });
  assert.equal(tries, 2);
  assert.match(result.attempts[0], /重试/);
  await assert.rejects(readOpenPaper(async () => new Response(article, { status: 206 }), { title, url }), /HTTP 206/);
});

test('a DOI URL can resolve a matching OpenAlex record when no title was supplied', async () => {
  const row = { title, doi, best_oa_location: { pdf_url: url }, id: 'https://openalex.org/W42' };
  const result = await readOpenPaper(async addr => addr === url ? html(article) : Response.json(row),
    { url: 'https://doi.org/' + doi });
  assert.equal(result.openAlexId, row.id);
  assert.equal(result.url, url);
});

test('resolve Europe PMC from a declared open article and retain the DOI check', async () => {
  const record = {doi, title, locations:[{is_oa:true,landing_page_url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC12345/'}]};
  const fetcher = async addr => addr.includes('api.openalex.org') ? Response.json(record) :
    addr === 'https://europepmc.org/articles/PMC12345?pdf=render' ? html(article) : unavailable();
  const result = await readOpenPaper(fetcher,{doi,title});
  assert.equal(result.url,'https://europepmc.org/articles/PMC12345?pdf=render');
  record.locations[0].is_oa = false;
  await assert.rejects(readOpenPaper(fetcher,{doi,title}),/未取得可核验/);
});
