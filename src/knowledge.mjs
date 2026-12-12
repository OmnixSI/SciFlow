import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean, hash, newId, now, requireText } from './domain.mjs';

export const knowledgeFormats = ['pdf', 'md', 'txt', 'csv', 'tsv', 'json', 'tex', 'bib'];
export const knowledgeTextLimit = 300000;
const limit = knowledgeTextLimit;

export function saveKnowledge(state, form, provenance = null) {
  const entries = state.knowledge ??= [];
  const previous = form.id ? entries.find(item => item.id === form.id) : null;
  if (form.id && !previous) throw new Error('知识条目已经变更。');
  const source = previous?.source ?? provenance;
  const duplicate = source?.key && entries.find(item => item.source?.key === source.key);
  if (!previous && duplicate) return duplicate.id;
  const entry = {
    id: previous?.id ?? newId('knowledge'),
    title: requireText(form.title, '标题', 180),
    text: requireText(form.text, '摘录或工作记录', limit),
    methods: clean(form.methods, 1800),
    data: clean(form.data, 1800),
    formulas: clean(form.formulas, 1500),
    boundary: clean(form.boundary, 1800),
    citation: clean(form.citation, 500),
    origin: source ? source.kind : 'note',
    source,
    createdAt: previous?.createdAt ?? now(),
    updatedAt: now(),
    archived: previous?.archived ?? false,
  };
  if (previous) entries[entries.indexOf(previous)] = entry;
  else entries.unshift(entry);
  return entry.id;
}

export function setKnowledgeArchived(state, id, archived) {
  const entry = state.knowledge?.find(item => item.id === id);
  if (!entry) throw new Error('找不到知识条目。');
  entry.archived = archived;
}

export function knowledgeList(state) {
  return (state.knowledge ?? []).map(({ id, title, citation, source, origin, archived, updatedAt }) =>
    ({ id, title, citation, source, origin, archived, updatedAt }));
}

// A figure can embed a full draft page, even when the displayed region is
// cropped. Prefer text fonts used outside such XObjects on ordinary article pages.
async function pageText(page, OPS, layout) {
  const { items } = await page.getTextContent();
  const combine = words => words.map(item => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('').trim();
  const full = combine(items);
  function complete(words, text) {
    if (!layout) return text;
    const raw = words.map(item => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('');
    let start = raw.trimStart().length - raw.length;
    for (const item of words) {
      if (item.str?.trim() && item.transform) {
        const [a,b,,,x,y] = item.transform;
        layout.push({ start, end: start + item.str.length, x, y, width:item.width, height:item.height, angle:Math.atan2(b,a) });
      }
      start += (item.str || '').length + 1;
    }
    return text;
  }
  if (!/\d+\s+of\s+\d+\b|FOR PEER REVIEW/i.test(full)) return complete(items, full);
  const { fnArray, argsArray } = await page.getOperatorList();
  const inside = new Set(), outside = new Set();
  let depth = 0;
  for (const [index, op] of fnArray.entries()) {
    if (op === OPS.paintFormXObjectBegin) depth++;
    if (op === OPS.paintFormXObjectEnd) depth--;
    if (op === OPS.setFont) (depth > 0 ? inside : outside).add(argsArray[index][0]);
  }
  const visible = items.filter(item => !inside.has(item.fontName) || outside.has(item.fontName));
  const body = combine(visible);
  return body.length >= 200 ? complete(visible, body) : complete(items, full);
}

export async function readKnowledgeFile(relativeName, bytes, identity = null, layout = null) {
  const format = path.extname(relativeName).slice(1).toLowerCase();
  if (!knowledgeFormats.includes(format)) throw new Error('请选择 PDF、文本、CSV、JSON、TeX 或 BibTeX 文件。');
  if (format !== 'pdf') {
    let text;
    try {
      const utf16 = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
        : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
      text = new TextDecoder(utf16, { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
    }
    return requireText(text, '文件内容', limit);
  }
  if (!globalThis.DOMMatrix) globalThis.DOMMatrix = (await import('@thednp/dommatrix')).default;
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loader = getDocument({
    // pdf.js checks the trailing slash on all platforms, including Windows.
    cMapUrl: fileURLToPath(new URL('../../cmaps/', import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))).split(path.sep).join('/'),
    cMapPacked: true, maxImageSize: 12000000,
    data: Uint8Array.from(bytes), verbosity: 0, useSystemFonts: false, useWasm: false, isEvalSupported: false,
    disableFontFace: true, enableXfa: false, stopAtErrors: true,
  });
  try {
    const doc = await loader.promise;
    if (identity) {
      // Do not trust a PDF title or identifier until the first page agrees.
      const meta = await doc.getMetadata().catch(() => null);
      identity.title = meta?.info?.Title || meta?.metadata?.get('dc:title') || '';
      identity.doi = meta?.metadata?.get('prism:doi') || meta?.metadata?.get('crossmark:doi') || '';
    }
    const parts = [];
    let size = 0;
    for (let index = 1; index <= Math.min(doc.numPages, 300) && size < limit; index++) {
      const page = await doc.getPage(index);
      const boxes = layout ? [] : null;
      const text = await pageText(page, OPS, boxes);
      if (text) {
        if (layout) layout.push({ page:index, view:page.view, rotate:page.rotate, boxes });
        parts.push('第 ' + index + ' 页\n' + text);
        size += text.length;
      }
      page.cleanup();
    }
    if (!parts.length) throw new Error('这份 PDF 只有扫描图像。可保留原件并手工填写待索引的工作摘要。');
    const text = parts.join('\n\n');
    const truncated = text.length > limit || doc.numPages > 300 || size >= limit;
    return truncated ? text.slice(0, limit - 12) + '\n[正文已截断]' : text;
  } finally {
    await loader.destroy();
  }
}

export function knowledgeQuery(form) {
  const number = (value, fallback, min, max) =>
    value === '' || value == null || !Number.isFinite(Number(value)) ? fallback : Math.max(min, Math.min(max, Math.round(Number(value))));
  return {
    topic: requireText(form.topic, '当前课题或检索问题', 1200),
    methods: clean(form.methods, 500), data: clean(form.data, 500), formulas: clean(form.formulas, 500),
    threshold: number(form.threshold, 60, 0, 100), count: number(form.count, 6, 1, 16),
  };
}

const aliases = [
  ['rms', '均方根', 'root mean square'],
  ['桥梁', 'bridge', '桥跨', '桥面'],
  ['风致振动', 'wind-induced vibration', 'buffeting', '抖振'],
  ['缺测', 'missing data', '缺失值', '缺测率'],
  ['bootstrap', '自助法', '重采样'],
  ['wer', 'cer', '词错误率', '字符错误率', '字错误率'],
  ['asr', '语音识别', 'automatic speech recognition'],
  ['量化', 'quantization', '低比特'],
  ['对照', '基线', 'control group', 'baseline'],
  ['消融', 'ablation', 'ablative'],
  ['预注册', 'preregistration', '事前计划'],
  ['室外实测', '实测', '现场观测', 'field measurement'],
  ['结构响应', '振动响应', 'structural response'],
];

const normalized = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/\s+/g, ' ').trim();

function terms(value) {
  const text = normalized(value);
  const words = text.match(/[a-z0-9][a-z0-9_.-]*/gu) ?? [];
  for (const phrase of text.match(/\p{Script=Han}+/gu) ?? []) {
    const chars = Array.from(phrase);
    if (chars.length === 1) words.push(phrase);
    for (let i = 0; i + 1 < chars.length; i++) words.push(chars.slice(i, i + 2).join(''));
  }
  for (const [index, group] of aliases.entries()) {
    if (group.some(word => /^[a-z]/.test(word)
      ? text.split(/[^a-z0-9-]+/).includes(word) || (word.includes(' ') && text.includes(word))
      : text.includes(word))) words.push('concept-' + index);
  }
  return new Set(words);
}

function wordMatch(left, right) {
  const query = terms(left), text = terms(right);
  let covered = 0, weight = 0;
  for (const term of query) {
    const value = term.startsWith('concept-') ? 3 : 1;
    weight += value;
    if (text.has(term)) covered += value;
  }
  return weight ? covered / weight : 0;
}

function columnMatch(query, supplied, fallback) {
  if (!query) return null;
  if (normalized(supplied).includes(normalized(query))) return 1;
  return Math.max(wordMatch(query, supplied), wordMatch(query, fallback) * 0.75);
}

function closestExcerpt(text, query) {
  const paragraphs = text.split(/\n{2,}/).filter(Boolean);
  let part = '', score = -1;
  for (const paragraph of paragraphs) {
    const candidate = wordMatch(query, paragraph);
    if (candidate > score) {
      score = candidate;
      part = paragraph;
    }
  }
  return clean(part, 650);
}

export function semanticInput(entry) {
  return [entry.title, entry.methods, entry.data, entry.formulas, entry.text.slice(0, 900)].filter(Boolean).join('\n');
}

export async function associateKnowledge(entries, form, matchSemantics) {
  const query = knowledgeQuery(form);
  const active = entries.filter(item => !item.archived);
  const indexed = active.map(entry => ({
    entry,
    key: hash(semanticInput(entry)),
    text: semanticInput(entry),
    words: wordMatch(query.topic, entry.title + '\n' + entry.text),
  }));
  // Bring the most promising text matches forward for the slower embedding pass.
  indexed.sort((a, b) => b.words - a.words || b.entry.updatedAt.localeCompare(a.entry.updatedAt));
  const candidates = indexed.slice(0, 48);
  const semantic = candidates.length && matchSemantics ? await matchSemantics(query.topic, candidates) : null;
  const weights = { topic: 0.48, methods: 0.23, data: 0.17, formulas: 0.12 };
  const results = indexed.map(({ entry, words, key }) => {
    const cosine = semantic?.get(key);
    const value = cosine == null ? null : Math.max(0, Math.min(1, (cosine - 0.30) / 0.44));
    const exact = normalized(entry.title + ' ' + entry.text).includes(normalized(query.topic));
    const dimensions = {
      topic: exact ? 1 : value == null ? words : 0.8 * value + 0.2 * words,
      methods: columnMatch(query.methods, entry.methods, entry.text),
      data: columnMatch(query.data, entry.data, entry.text),
      formulas: columnMatch(query.formulas, entry.formulas, entry.text),
    };
    const selected = Object.keys(weights).filter(key => dimensions[key] != null);
    const score = Math.round(100 * selected.reduce((n, key) => n + weights[key] * dimensions[key], 0) /
      selected.reduce((n, key) => n + weights[key], 0));
    return {
      id: entry.id, title: entry.title, score, source: entry.source, citation: entry.citation, boundary: entry.boundary,
      excerpt: closestExcerpt(entry.text, query.topic), model: value != null,
      dimensions: Object.fromEntries(selected.map(key => [key, Math.round(dimensions[key] * 100)])),
    };
  }).filter(item => item.score >= query.threshold && item.score > 0)
    .sort((a, b) => b.score - a.score || b.dimensions.topic - a.dimensions.topic);
  return { query, searched: active.length, embedded: semantic?.size ?? 0, matched: results.length, results: results.slice(0, query.count) };
}
