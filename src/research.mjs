import { clean, newId, now, requireText } from './domain.mjs';
import { setTimeout as delay } from 'node:timers/promises';

export function normalizeSearch(form) {
  const queries = clean(form.queries, 2000).split('\n').map(value => value.trim()).filter(Boolean);
  const year = new Date().getFullYear();
  const from = Number(form.from), to = Number(form.to);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1600 || to < from || to > year + 1) {
    throw new Error('请填写有效的起止年份。');
  }
  return {
    queries: [...new Set(queries)].slice(0, 6).join('\n'), from, to,
    titleFocus: clean(form.titleFocus, 180),
    rounds: Math.min(6, Math.max(1, Math.floor(Number(form.rounds) || 2))),
    perRound: Math.min(20, Math.max(2, Math.floor(Number(form.perRound) || 8))),
    stopReason: clean(form.stopReason, 1500),
  };
}

const crossrefHeaders = { Accept: 'application/json', 'User-Agent': 'SciFlow/0.3 (local research workspace)' };

export function matchesTitle(title, focus) {
  const words = text => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const anchors = words(focus ?? '');
  const titleWords = new Set(words(title));
  return anchors.length > 0 && anchors.every(word => titleWords.has(word));
}

export async function searchCrossref(fetcher, keyword, plan, signal) {
  const url = new URL('https://api.crossref.org/works');
  url.search = new URLSearchParams({
    'query.bibliographic': keyword,
    ...(plan.titleFocus ? { 'query.title': plan.titleFocus } : {}),
    filter: 'from-pub-date:' + plan.from + '-01-01,until-pub-date:' + plan.to + '-12-31',
    rows: String(plan.perRound), select: 'DOI,title,author,published,container-title,type,link',
  }).toString();
  const request = () => fetcher(url, { headers: crossrefHeaders, redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]) });
  let response = await request();
  if (response.status === 429) {
    const header = response.headers.get('retry-after');
    const seconds = header && /^\d+$/.test(header) ? Number(header) : header ? (Date.parse(header) - Date.now()) / 1000 : 3;
    if (seconds <= 12 || !Number.isFinite(seconds)) {
      await delay(Math.max(1.5, Number.isFinite(seconds) ? seconds : 3) * 1000, undefined, { signal });
      response = await request();
    }
  }
  if (response.status === 429) throw new Error('Crossref 暂时限流。已保存成功轮次，稍后可从剩余检索词继续。');
  if (!response.ok) throw new Error('Crossref 检索失败（HTTP ' + response.status + '）。已保存成功轮次。');
  const document = await response.json();
  return (document.message?.items ?? []).filter(row => row.DOI && row.title?.[0]).map(row => ({
    id: newId('paper'), doi: clean(row.DOI, 300), title: clean(row.title[0], 650),
    venue: clean(row['container-title']?.[0], 250), year: row.published?.['date-parts']?.[0]?.[0] ?? null,
    authors: (row.author ?? []).slice(0, 8).map(a => clean([a.given, a.family].filter(Boolean).join(' '), 100)),
    openUrls: (row.link ?? []).map(item => item.URL).filter(url => typeof url === 'string' && url.startsWith('https://')).slice(0, 5),
    url: 'https://doi.org/' + row.DOI, addedAt: now(), origin: 'Crossref 元数据', status: '待精读',
    titleMatch: matchesTitle(row.title[0], plan.titleFocus),
  }));
}

export function nextQuery(project) {
  const plan = project.searchPlan;
  if (plan.stopReason) return null;
  const queries = plan.queries.split('\n').map(value => value.trim()).filter(Boolean).slice(0, plan.rounds);
  const prior = project.searches.filter(search => search.from === plan.from && search.to === plan.to &&
    (search.titleFocus ?? '') === (plan.titleFocus ?? '') &&
    queries.includes(search.query));
  if (prior.slice(-2).length === 2 && prior.slice(-2).every(search => !search.added)) return null;
  return queries.find(query => !prior.some(search => query === search.query)) || null;
}

export function evidenceCard(form) {
  const url = clean(form.url, 1200);
  if (url) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('链接需为 HTTP 或 HTTPS。');
  }
  return {
    id: newId('ev'), title: requireText(form.title, '来源标题', 500), url,
    doi: clean(form.doi, 300), locator: requireText(form.locator, '页码、图号或段落', 180),
    excerpt: requireText(form.excerpt, '可核对的原文片段', 8000),
    relation: ['支持', '反证', '方法', '背景'].includes(form.relation) ? form.relation : '背景',
    at: now(),
  };
}
