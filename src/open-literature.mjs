// Only public full texts qualify for extraction. Metadata and search snippets stay out of the evidence path.
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { parse } from 'parse5';
import { clean, newId, now } from './domain.mjs';
import { knowledgeTextLimit, readKnowledgeFile } from './knowledge.mjs';
import { matchesTitle } from './research.mjs';

const MiB = 1024 * 1024;
const list = x => Array.isArray(x) ? x : x == null ? [] : [x];
const unique = items => [...new Set(items.filter(Boolean))];
const deadline = (signal, ms) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
const doiOf = value => {
  const doi = clean(value, 300).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
  return /^10\.\d{4,9}\/[^\s?#]+$/i.test(doi) && !doi.split('/').includes('..') ? doi.toLowerCase() : '';
};
const pdfLike = value => /(?:[?&]pdf=render\b|\.pdf\b|\/_?pdf(?:\/|\?|$)|\/downloadpdf\/)/i.test(value);
const preferPdf = values => unique(values.filter(v => typeof v === 'string' && /^https?:\/\//i.test(v)))
  .sort((a, b) => Number(pdfLike(b)) - Number(pdfLike(a))).slice(0, 8);

// Check every redirect and publisher-supplied download link before fetching. Never send browser cookies.
const privateNetworks = new BlockList();
for (const range of ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15',
  '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3']) {
  const [address, bits] = range.split('/');
  privateNetworks.addSubnet(address, Number(bits));
}

// A proxy can resolve a public publisher even when the OS lookup timed
// out. Recheck through the configured DNS resolver, including private ranges.
async function resolvePublicHost(name) {
  try { return await dns.lookup(name, { all: true }); }
  catch (error) {
    if (!['ENOTFOUND', 'EAI_AGAIN'].includes(error.code) ||
        !(process.env.HTTPS_PROXY || process.env.https_proxy)) throw error;
    const results = await Promise.allSettled([dns.resolve4(name), dns.resolve6(name)]);
    const records = results.flatMap((res, i) => res.status === 'fulfilled'
      ? res.value.map(address => ({ address, family: i ? 6 : 4 })) : []);
    if (!records.length) throw error;
    return records;
  }
}

async function publicUrl(input, signal) {
  const url = new URL(input);
  const name = url.hostname.replace(/\.$/, '');
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.href.length > 4096 ||
      !name.includes('.') || isIP(name) || /(?:^|\.)(?:localhost|local|internal|home|lan)$/i.test(name)) {
    throw new Error('拒绝非公开或不安全的地址');
  }
  signal.throwIfAborted();
  let rejectLookup;
  const timeout = new Promise((_, reject) => { rejectLookup = () => reject(signal.reason); });
  signal.addEventListener('abort', rejectLookup, { once: true });
  const records = await Promise.race([resolvePublicHost(name), timeout])
    .finally(() => signal.removeEventListener('abort', rejectLookup));
  if (!records.length || records.some(({ address, family }) => family === 4 ? privateNetworks.check(address) :
    !/^[23][0-9a-f]{3}:/i.test(address) || /^(?:2002:|2001:(?:db8:|0*:))/i.test(address))) {
    throw new Error('拒绝非公开网络地址');
  }
  url.hash = '';
  return url;
}

async function receive(response, max, signal) {
  const tooLarge = () => new Error('正文或元数据超出读取上限');
  if (Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (!response.body) throw new Error('空响应');
  const parts = [];
  let length = 0;
  for await (const part of response.body) {
    signal.throwIfAborted();
    length += part.length;
    if (length > max) throw tooLarge();
    parts.push(part);
  }
  return Buffer.concat(parts, length);
}

async function request(fetcher, address, parent, json = false) {
  const signal = deadline(parent, json ? 11000 : 30000);
  let retried = false;
  let source;
  for (let hop = 0; hop <= 4; hop++) {
    const url = await publicUrl(address, signal);
    source ??= url.href;
    signal.throwIfAborted();
    const res = await fetcher(url.href, {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'manual', signal,
      headers: { Accept: json ? 'application/json' : 'application/pdf,text/html,application/xhtml+xml' },
    });
    if (res.status !== 200) {
      await res.body?.cancel();
      const location = res.headers.get('location');
      if (location && [301, 302, 303, 307, 308].includes(res.status)) {
        address = new URL(location, url).href;
        continue;
      }
      const after = res.headers.get('retry-after');
      const wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
      if (!retried && [429, 503].includes(res.status) && wait >= 0 && wait <= 3000) {
        retried = true;
        await delay(Math.max(500, wait), undefined, { signal });
        continue;
      }
      throw new Error('HTTP ' + res.status + (res.status === 429 ? ' 限流' : ''));
    }
    const type = res.headers.get('content-type') || '';
    const max = json ? 6 * MiB : /html/i.test(type) ? 5 * MiB : 32 * MiB;
    const bytes = await receive(res, max, signal);
    if (json) return JSON.parse(bytes.toString('utf8'));
    // Publishers often redirect through a temporary signed URL. Cite the persistent source.
    return { url: url.href, source, bytes, type };
  }
  throw new Error('重定向次数超限');
}

function alexLinks(row) {
  const locations = list(row.locations).filter(item => item?.is_oa);
  // Mirror a declared open PubMed Central article through Europe PMC.
  // Both the metadata DOI and the retrieved document must still match.
  const archive = locations.flatMap(item => {
    const id = /^https?:\/\/(?:pmc\.ncbi\.nlm\.nih\.gov\/articles|www\.ncbi\.nlm\.nih\.gov\/pmc\/articles)\/(PMC\d+)\/?$/i.exec(item.landing_page_url)?.[1];
    return id ? ['https://europepmc.org/articles/' + id.toUpperCase() + '?pdf=render'] : [];
  });
  return preferPdf([...archive, row.best_oa_location?.pdf_url, row.open_access?.oa_url,
    ...locations.map(item => item.pdf_url), row.best_oa_location?.landing_page_url,
    ...locations.map(item => item.landing_page_url)]);
}

function alexRefs(row) {
  return {
    openAlexId: clean(row.id, 100),
    referencedWorks: list(row.referenced_works).filter(id => /^https:\/\/openalex\.org\/W\d+$/.test(id)).slice(0, 500),
  };
}

function alexPaper(row) {
  return {
    doi: row.doi, title: row.title, alternateTitles: list(row.alternate_titles).slice(0, 8), year: row.publication_year, openUrls: alexLinks(row),
    authors: list(row.authorships).map(a => a?.author?.display_name),
    venue: row.primary_location?.source?.display_name, ...alexRefs(row),
  };
}

function scholarPaper(row) {
  return {
    doi: row.externalIds?.DOI, title: row.title, year: row.year, openUrls: scholarLinks(row),
    authors: list(row.authors).map(a => a?.name), venue: row.venue,
  };
}

function crossrefPaper(row) {
  return {
    doi: row.DOI, title: row.title?.[0], alternateTitles: list(row.title).slice(1, 9), year: row.published?.['date-parts']?.[0]?.[0],
    openUrls: preferPdf(list(row.link).map(l => l.URL)),
    authors: list(row.author).map(a => [a.given, a.family].filter(Boolean).join(' ')),
    venue: row['container-title']?.[0], referencedDois: unique(list(row.reference).map(r => doiOf(r.DOI))).slice(0, 500),
  };
}

function normalizeRows(rows, keyword, plan, origin) {
  const papers = new Map();
  for (const row of rows) {
    const doi = doiOf(row.doi);
    const title = clean(row.title, 650);
    const year = Number(row.year);
    if (!doi || !title || !Number.isInteger(year) || year < plan.from || year > plan.to || papers.has(doi)) continue;
    if (!row.openUrls.length) continue;
    papers.set(doi, {
      ...row, id: newId('paper'), doi, title, year, url: 'https://doi.org/' + doi,
      authors: row.authors.slice(0, 8).map(a => clean(a, 100)).filter(Boolean),
      venue: clean(row.venue, 250), origin: origin + ' 开放元数据',
      addedAt: now(), status: '待精读', titleMatch: matchesTitle(title, plan.titleFocus),
    });
  }
  const tokens = keyword.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const rank = p => (p.titleMatch ? tokens.length + 1 : 0) +
    tokens.filter(t => p.title.toLowerCase().includes(t)).length + (p.openUrls.some(pdfLike) ? 0.5 : 0);
  return [...papers.values()].sort((a, b) => rank(b) - rank(a)).slice(0, plan.perRound);
}

export async function searchOpenAlex(fetcher, keyword, plan, signal = new AbortController().signal) {
  const query = new URLSearchParams({
    search: keyword, filter: 'open_access.is_oa:true,publication_year:' + plan.from + '-' + plan.to,
    per_page: String(plan.perRound),
    select: 'id,doi,title,alternate_titles,publication_year,authorships,primary_location,best_oa_location,open_access,locations,referenced_works',
  });
  // Bulk search returns up to 1000 items. Filter the year range locally, then rank title matches.
  const terms = keyword.trim().split(/\s+/).join(' + ');
  const scholar = 'https://api.semanticscholar.org/graph/v1/paper/search/bulk?query=' + encodeURIComponent(terms) +
    '&fields=title,year,openAccessPdf,externalIds,authors,isOpenAccess&openAccessPdf';
  const crossref = new URLSearchParams({
    'query.title': keyword,
    filter: 'license.url:https://creativecommons.org/licenses/by/4.0/,type:journal-article,' +
      'from-pub-date:' + plan.from + '-01-01,until-pub-date:' + plan.to + '-12-31',
    rows: String(Math.min(60, plan.perRound * 4)), select: 'DOI,title,author,published,container-title,link,reference',
  });
  const indexes = [
    ['OpenAlex', 'https://api.openalex.org/works?' + query, result => result.results.map(alexPaper)],
    ['Semantic Scholar', scholar, result => result.data.map(scholarPaper)],
    ['Crossref CC BY', 'https://api.crossref.org/works?' + crossref, result => result.message.items.map(crossrefPaper)],
  ];
  const errors = [];
  for (const [name, url, map] of indexes) {
    try {
      const result = await request(fetcher, url, signal, true);
      signal.throwIfAborted();
      const found = normalizeRows(map(result), keyword, plan, name);
      if (found.length) return found;
    } catch (error) {
      signal.throwIfAborted();
      errors.push(name + ' ' + clean(error.message, 90));
    }
  }
  if (errors.length === indexes.length) throw new Error(errors.join('，'));
  return [];
}

const compact = s => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const bodyHeading = /\b(?:introduction|methods?|materials|methodology|model(?:ling|ing)?|theory|results?|experiments?|discussion|conclusions?)\b|引言|绪论|方法|模型|试验|分析|结果|讨论|结论|はじめに|まとめ|考察|緒\s*言|서\s*론|연구\s*방법|결\s*론|Введение|Методы|Результаты|Обсуждение|Заключение/iu;
const references = /^(?:references|bibliography|参\s*考\s*文\s*献|引用文献|참\s*고\s*문\s*헌|Библиографический список|Список литературы)\s*$/iu;

function verifyIdentity(paper, header, suppliedDoi) {
  const expected = doiOf(paper.doi);
  if (suppliedDoi && expected && suppliedDoi !== expected) throw new Error('原文 DOI 不符');
  const lead = compact(header);
  const titleMatch = [paper.title, ...list(paper.alternateTitles)].map(compact)
    .some(title => title.length >= 5 && lead.includes(title));
  const doiMatch = expected && (suppliedDoi === expected ||
    header.slice(0, 1800).toLowerCase().split(/[\s"'<>{}]+/u)
      .some(token => doiOf(token.replace(/[.,;]+$/, '')) === expected));
  if (!titleMatch && !doiMatch) throw new Error('未核对到题名或 DOI');
}

function checkBody(text) {
  const end = text.split('\n').findIndex(line => references.test(line.trim()));
  const body = end < 0 ? text : text.split('\n').slice(0, end).join('\n');
  if ((body.match(/\p{L}/gu) ?? []).length < 1000) throw new Error('仅有摘要或未识别到论文正文');
}

// Parse markup as data, without loading resources, executing scripts, or accepting search descriptions as body text.
function htmlArticle(html, paper, url, source) {
  const meta = Object.create(null);
  const skip = new Set(['script', 'style', 'noscript', 'svg', 'nav', 'footer', 'aside', 'form', 'template']);
  const headings = [], paragraphs = [], titles = [], pdfUrls = [];
  const content = node => node.nodeName === '#text' ? node.value :
    skip.has(node.tagName) ? '' : list(node.childNodes).map(content).join('');
  const stack = [parse(html)];
  const reader = /^https:\/\/www\.semanticscholar\.org\/reader\/[0-9a-f]{40}\b/.test(url);
  let ended = false;
  while (stack.length) {
    const node = stack.pop();
    const tag = node.tagName;
    if (reader && tag === 'script' && node.attrs.some(a => a.name === 'type' && a.value === 'application/ld+json')) {
      let schema;
      try { schema = JSON.parse(node.childNodes[0]?.value); } catch { continue; }
      for (const item of list(schema?.['@graph'] ?? schema).flat(2)) {
        if (item?.mainEntityOfPage && item.mainEntityOfPage !== new URL(url).pathname) continue;
        if (/^https:\/\/pdfs\.semanticscholar\.org\/[\da-f]{4}\/[\da-f]{36}\.pdf$/.test(item?.mainEntity)) {
          // Follow the public link only. The PDF must independently pass all identity and content checks.
          return { pdfUrl: item.mainEntity };
        }
      }
    }
    if (skip.has(tag)) continue;
    const attrs = Object.fromEntries(list(node.attrs).map(a => [a.name, a.value]));
    if (tag === 'meta') {
      const name = String(attrs.name || attrs.property).toLowerCase();
      if (name === 'citation_pdf_url' && attrs.content && URL.canParse(attrs.content, url)) {
        pdfUrls.push(new URL(attrs.content, url).href);
      }
      meta[name] = attrs.content;
      continue;
    }
    if ('hidden' in attrs || attrs['aria-hidden'] === 'true' ||
        /(?:^|[\s_-])(?:references|abstract|related|recommendations|bibliography|advertisement)(?:[\s_-]|$)/i.test(
          [attrs.id, attrs.class].join(' '))) continue;
    if (tag === 'title' || /^h[1-6]$/.test(tag) || tag === 'p') {
      const value = content(node).replace(/\s+/g, ' ').trim();
      if (tag === 'title' || tag === 'h1') titles.push(value);
      else if (tag !== 'p') {
        if (references.test(value)) ended = true;
        if (!ended && bodyHeading.test(value)) headings.push(value);
      } else if (!ended && headings.length && value.length >= 30) paragraphs.push(value);
      continue;
    }
    const nodes = node.childNodes || [];
    for (let i = nodes.length - 1; i >= 0; i--) stack.push(nodes[i]);
  }
  verifyIdentity(paper, meta.citation_title || meta['dc.title'] || titles.join('\n'), doiOf(meta.citation_doi || meta['dc.identifier']));
  const text = paragraphs.join('\n\n');
  try {
    if (headings.length < 2 || paragraphs.length < 4) throw new Error('网页缺少正文分节，可能只有摘要');
    checkBody(text);
    return { text: text.slice(0, knowledgeTextLimit), url: source, format: 'html', truncated: text.length > knowledgeTextLimit };
  } catch (err) {
    // EPrints lists the manuscript and the licence as separate PDF links.
    if (pdfUrls.length) return { pdfUrls: preferPdf(pdfUrls) };
    throw err;
  }
}

// Accept a bilingual abstract sheet only when the same DOI, repeated full
// title and multiple author names all appear together above its abstract.
function translatedSummary(paper, pages, surnames) {
  const title = compact(paper.title);
  if (!paper.doi || title.length < 30 || surnames.length < 2 ||
      !/Аннотация/iu.test(pages[0]) || !/Введение/iu.test(pages.join('\n'))) return false;
  return pages.slice(1).some(page => {
    const start = page.slice(0, 1300).split(/^Abstract\s*$/im);
    if (start.length < 2) return false;
    const header = compact(start[0]);
    const doi = start[0].match(/^doi:\s*(10\.\S+)\s*$/im)?.[1];
    return doiOf(doi) === paper.doi && header.split(title).length >= 3 &&
      surnames.every(name => header.includes(name));
  });
}

// Some proceedings expand an acronym in the title and define it in the
// abstract. Require an exact definition, full expanded title and author match.
function expandedTitle(paper, header, surnames) {
  if (!paper.doi || surnames.length < 2 || compact(paper.title).length < 30) return false;
  const lead = compact(header.slice(0, 1800));
  if (!surnames.every(name => lead.includes(name))) return false;
  for (const match of header.matchAll(/((?:[A-Za-z]+[\s-]+){2,7}[A-Za-z]+)\s+\(([A-Z]{3,8})\)/g)) {
    const words = match[1].split(/[\s-]+/).slice(-match[2].length);
    if (words.map(word => word[0]).join('').toUpperCase() !== match[2]) continue;
    const expanded = paper.title.replace(new RegExp('\\b' + match[2] + '\\b'), words.join(' '));
    if (expanded !== paper.title && lead.includes(compact(expanded))) return true;
  }
  return false;
}

// J-STAGE translations can occur on the last page or be damaged by OCR.
// Always require the publisher's DOI, exact PDF URL and first-page native title.
async function verifyPdfIdentity(fetcher, signal, url, paper, text) {
  const pages = text.split(/\n第 \d+ 页\n/);
  const header = pages[0].slice(0, 6000);
  try {
    verifyIdentity(paper, header);
  } catch (error) {
    const surnames = unique(list(paper.authors).map(a => compact(String(a ?? '').trim().split(/\s+/).at(-1))))
      .filter(name => name.length >= 4).slice(0, 3);
    const printed = header.slice(0, 1800).match(/(?:\bdoi:\s*|doi\.org\/)(10\.\d{4,9}\/\S+)/i)?.[1];
    if ((!printed || doiOf(printed) === paper.doi) &&
        (translatedSummary(paper, pages, surnames) || expandedTitle(paper, header, surnames))) return;
    const pdf = new URL(url);
    const title = compact(paper.title);
    if (pdf.origin !== 'https://www.jstage.jst.go.jp' || !pdf.pathname.endsWith('/_pdf') ||
        !paper.doi || title.length < 10) throw error;
    const article = new URL('_article/-char/en', pdf);
    const result = await request(fetcher, article.href, signal);
    if (new URL(result.url).origin !== pdf.origin || result.bytes.length > 5 * MiB) throw error;
    const root = parse(result.bytes.toString('utf8')).childNodes.find(n => n.tagName === 'html');
    const head = root?.childNodes.find(n => n.tagName === 'head');
    const fields = Object.create(null);
    for (const node of head?.childNodes || []) {
      if (node.tagName !== 'meta') continue;
      const attr = Object.fromEntries(node.attrs.map(a => [a.name, a.value]));
      fields[attr.name] = attr.content;
    }
    if (doiOf(fields.citation_doi) !== paper.doi || fields.citation_pdf_url !== pdf.href) throw error;
    if (fields.title ? compact(fields.title) !== title : !compact(pages.at(-1)).includes(title)) throw error;
    verifyIdentity({ title: fields.citation_title }, header);
  }
}

// A DSpace 7 download can return an empty Angular shell. Resolve just this
// bitstream through its public REST record, checking the UUID and content URL.
async function dspaceContent(fetcher, signal, url, html) {
  const page = new URL(url);
  const id = /^\/bitstreams\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\/download\/?$/i.exec(page.pathname)?.[1];
  if (!id || !/<ds-app>\s*<\/ds-app>/i.test(html) || !/title=["']DSpace Search["']/i.test(html)) return;
  const api = page.origin + '/server/api/core/bitstreams/' + id;
  const row = await request(fetcher, api, signal, true);
  if (row?.type !== 'bitstream' || row.uuid !== id || row.bundleName !== 'ORIGINAL' ||
      row._links?.content?.href !== api + '/content') throw new Error('未核实 DSpace 原件地址');
  return row._links.content.href;
}

async function extract({ url, source, bytes, type }, paper, fetcher, signal) {
  if (bytes.subarray(0, 1024).includes('%PDF-')) {
    const text = await readKnowledgeFile('paper.pdf', bytes);
    if (!/\n第 \d+ 页\n/.test(text)) throw new Error('未核实多页正文，可能仅有摘要');
    await verifyPdfIdentity(fetcher, signal, url, paper, text);
    const lines = text.split('\n').map(line => line.trim());
    const start = lines.findIndex(line => line.length <= 110 &&
      /^(?:[\d.\s]+|[IVX]+[.\s]+)?(?:introduction\b|methods?\b|materials and methods|experimental (?:design|setup|methods|procedure)\b|data (?:description|collection|analysis)\b|methodology\b|results\b|引言|绪论|研究方法|实验方法|试验方法|数值模型|结果|は\s*じ\s*め\s*に|緒\s*言|序\s*論|(?:서\s*론|연구\s*방법|Введение|Материалы и методы|Методы исследования|Результаты исследования)(?:$|[.:]))/iu.test(line.normalize('NFKC')));
    if (start < 0) throw new Error('未识别到 PDF 正文分节');
    checkBody(lines.slice(start).join('\n'));
    return { text, bytes, url: source, format: 'pdf', truncated: text.endsWith('[正文已截断]') };
  }
  if (bytes.length <= 5 * MiB && (/html/i.test(type) || /<html\b/i.test(bytes.subarray(0, 512).toString()))) {
    const charset = type.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] || 'utf-8';
    const html = new TextDecoder(charset).decode(bytes);
    const pdfUrl = await dspaceContent(fetcher, signal, url, html);
    return pdfUrl ? { pdfUrl } : htmlArticle(html, paper, url, source);
  }
  throw new Error('未返回 PDF 或 HTML 正文');
}

function scholarLinks(row) {
  const id = row.paperId;
  const publicLinks = row.isOpenAccess === true && /^[a-f\d]{40}$/.test(id) ? [
    'https://pdfs.semanticscholar.org/' + id.slice(0, 4) + '/' + id.slice(4) + '.pdf',
    'https://www.semanticscholar.org/reader/' + id,
  ] : [];
  return preferPdf([row.openAccessPdf?.url, ...publicLinks]);
}

function repositoryLinks(data, doi) {
  const rows = list(data.response?.results?.result).map(r => r.metadata?.['oaf:entity']?.['oaf:result']);
  const row = rows.find(item => list(item?.pid).some(pid => doiOf(pid.$) === doi));
  return preferPdf(list(row?.children?.instance).filter(item => item.accessright?.['@classid'] === 'OPEN')
    .flatMap(item => list(item.url).map(u => u.$)));
}

async function download(fetcher, url, signal, attempts) {
  try {
    return await request(fetcher, url, signal);
  } catch (error) {
    signal.throwIfAborted();
    const transient = error.name === 'TimeoutError' ||
      ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(error.cause?.code || error.code);
    if (!transient) throw error;
    attempts.push('连接中断，重试一次');
    await delay(500, undefined, { signal });
    return request(fetcher, url, signal);
  }
}

export async function readOpenPaper(fetcher, paper, parent = new AbortController().signal) {
  const signal = deadline(parent, 65000);
  const attempts = [];
  const refs = {};
  const doi = doiOf(paper.doi) || doiOf(paper.url);
  const identity = { title: paper.title, doi, alternateTitles: paper.alternateTitles, authors: paper.authors };
  const seen = new Set();
  const initial = preferPdf([...list(paper.openUrls), paper.url].filter(u => !doi || !/^https?:\/\/(?:dx\.)?doi\.org\//i.test(u)));
  const groups = [async () => initial];
  const json = url => request(fetcher, url, signal, true);
  if (doi) {
    groups.push(async () => {
      const row = await json('https://api.openalex.org/works/https://doi.org/' + doi);
      if (doiOf(row.doi) !== doi) throw new Error('OpenAlex DOI 不符');
      identity.title ||= row.title;
      identity.alternateTitles = unique([...list(identity.alternateTitles), ...list(row.alternate_titles)]).slice(0, 12);
      Object.assign(refs, alexRefs(row));
      return alexLinks(row);
    }, async () => {
      const row = await json('https://api.semanticscholar.org/graph/v1/paper/DOI:' + doi +
        '?fields=externalIds,openAccessPdf,isOpenAccess,references.externalIds');
      if (doiOf(row.externalIds?.DOI) !== doi) throw new Error('Semantic Scholar DOI 不符');
      refs.referencedDois = unique(list(row.references).map(r => doiOf(r?.externalIds?.DOI))).slice(0, 500);
      return scholarLinks(row);
    }, async () => repositoryLinks(await json('https://api.openaire.eu/search/publications?format=json&doi=' +
      encodeURIComponent(doi)), doi), async () => {
      const { message } = await json('https://api.crossref.org/works/' + doi);
      if (doiOf(message?.DOI) !== doi) throw new Error('Crossref DOI 不符');
      identity.title ||= message.title?.[0];
      identity.alternateTitles = unique([...list(identity.alternateTitles), ...list(message.title)]).slice(0, 12);
      refs.referencedDois = unique(list(message.reference).map(r => doiOf(r.DOI))).slice(0, 500);
      return preferPdf(list(message.link).map(item => item.URL).filter(pdfLike));
    }, async () => ['https://doi.org/' + doi]);
  }
  for (const group of groups) {
    signal.throwIfAborted();
    if (seen.size >= 10) break;
    let urls;
    try { urls = await group(); }
    catch (error) {
      signal.throwIfAborted();
      attempts.push('索引 ' + clean(error.message, 90));
      continue;
    }
    while (urls.length && seen.size < 10) {
      signal.throwIfAborted();
      const url = urls.shift();
      if (seen.has(url)) continue;
      seen.add(url);
      try {
        const paperText = await extract(await download(fetcher, url, signal, attempts), identity, fetcher, signal);
        signal.throwIfAborted();
        if (paperText.pdfUrl || paperText.pdfUrls) {
          urls.unshift(...(paperText.pdfUrls || [paperText.pdfUrl]));
          continue;
        }
        return { ...paperText, ...refs, attempts };
      } catch (error) {
        signal.throwIfAborted();
        attempts.push(clean(error.message, 100));
      }
    }
  }
  const failure = new Error('未取得可核验的开放正文。' + (unique(attempts).slice(0, 4).join(' · ') || '缺少可用网址或 DOI'));
  failure.attempts = attempts;
  throw failure;
}

// The discovery matrix also needs records without a downloadable full text.
// Share source parsers and bounded byte reads without treating metadata as evidence.
export { alexPaper, scholarPaper, crossrefPaper, doiOf, receive };
