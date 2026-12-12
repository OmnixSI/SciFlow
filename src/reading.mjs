import { addEvent, clean, hash, invalidate, newId, now } from './domain.mjs';
import { saveKnowledge } from './knowledge.mjs';
import { evidenceCard } from './research.mjs';
import { activeEvidenceDecision, confirmEvidence, usableEvidence } from './research-decisions.mjs';

// Use the same concept label for Chinese questions and English-language sources.
const concepts = [
  ['移动荷载', /移動荷重|走行車両|(?:주행|이동)\s*하중|移动[荷载力]+|moving (?:point |concentrated |train )?(?:loads?|forces?)/i],
  ['共振', /共振|공진|resonan|резонанс/i], ['简支梁', /简支|simply[ -]supported|simple beam/i],
  ['动力系数', /动力系数|动载系数|\bdynamic (?:coefficient|amplification|impact)|\bDAF\b/i],
  ['铁路桥', /铁路|列车|鉄道|列車|열차|철도|поезд|железнодорож|railway|train(s|[- ])|railroad/i], ['桥梁', /桥|橋|교량|мост|bridge/i],
  ['消振', /消振|cancell?ation/i], ['轴距', /轴距|軸間隔|台車間隔|axle|bogie/i], ['车长', /车长|車両間隔|длин[ауы] (?:вагона|экипажа)|car length|wagon length/i],
  ['振动响应', /振动|振動|진동|동적|колебани|динамическ|动力响应|vibrat|\bdynamic (?:response|performance|behaviou?r|loads?|interactions?|effects?)|impact (?:coefficient|factor)/i],
  ['加速度', /加速度|가속도|ускорени|acceleration/i], ['速度', /(?<!加)速度|속도|скорост[ьиноея]|(?<!wind )\bspeeds?\b|velocity|km\s*\/\s*h\b/i], ['阻尼', /阻尼|減衰|감쇠|damping/i], ['挠度', /挠度|변위|たわみ|displacement|deflection/i],
  ['模态', /模态|固有振動数|モード|собственн\p{L}+ частот|modal|natural frequenc/iu], ['车桥耦合', /车桥耦合|interaction/i],
  ['试验', /试验|experiment|measured/i], ['数值仿真', /数值|仿真|simulat|numerical/i],
];
const flat = text => String(text ?? '').normalize('NFKC').replace(/\s+/gu,' ').trim();
const labels = text => {
  const normalized = text.replace(/(?<=[\u3040-\u30ff\u4e00-\u9fa5]) +(?=[\u3040-\u30ff\u4e00-\u9fa5])/gu, '');
  return concepts.filter(([, re]) => re.test(normalized)).map(([key]) => key);
};
const ignore = new Set('and for from this that with how using under into during based study analysis their was were these has been due are the'.split(' '));
function terms(text) {
  const lower = flat(text).toLowerCase();
  const words = (lower.match(/[a-z][a-z0-9]{2,}/g) ?? []).filter(w => !ignore.has(w));
  for (const phrase of lower.match(/\p{Script=Han}+/gu) ?? []) {
    for (let i = 1; i < phrase.length; i++) words.push(phrase.slice(i-1, i+1));
  }
  return new Set([...words, ...labels(lower)]);
}

// Keep first-page identifiers distinct from DOIs in a reference list.
// Rejoin wrap points after the slash, and prefer the longest printed form
// when an identifier appears again unbroken in a footer.
function localDoi(text, metadata) {
  const header = text.split(/\n第 \d+ 页\n/,1)[0].slice(0,11000).split(/\n\s*(?:references|参考文献|bibliography)\b/i,1)[0];
  const extract = value => [...new Set((flat(value).replace(/(10\.\d{4,9}) *\/ */g,'$1/')
    .replace(/(10\.\d{4,9}\/[a-z0-9.-]+) +\/ *(?=\d)/ig,'$1/')
    .match(/10\.\d{4,9}\/[-._;()/:a-z0-9]+/ig) ?? []).map(s => s.toLowerCase()
    .replace(/[.;]+$/,'').replace(/^(10\.\d{4,9}\/)\1/,'$1')))];
  const found = extract(header);
  const ids = found.filter(id => !found.some(other => other !== id && other.startsWith(id) && /^\d+$/.test(other.slice(id.length))));
  const primary = extract(metadata?.doi);
  if (primary.length === 1 && ids.includes(primary[0])) return primary[0];
  if (ids.length !== 1 || primary.length && !primary.includes(ids[0])) return '';
  // A bare alphabetic suffix followed by an explicit line continuation
  // may be only a prefix. Do not invent the missing part.
  if (/\/[a-z]+$/i.test(ids[0]) && header.toLowerCase().includes(ids[0]+'\n')) return '';
  return ids[0];
}

export function paperForFile(p, name, text, digest, metadata = {}) {
  const lead = flat(text.slice(0, 3800)).toLowerCase();
  const doi = localDoi(text, metadata);
  const key = s => flat(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const title = key(metadata.title).length >= 18 && key(lead).includes(key(metadata.title)) ? flat(metadata.title) : name;
  // Some journals print an English translation as a heading on the last
  // page. Require an entire uppercase title on its own lines, followed by
  // author names. A match inside a reference list is insufficient.
  const last = text.split(/\n第 \d+ 页\n/).at(-1);
  function translatedTitle(item) {
    if (last === text || item.title.length < 40 || !/[a-z]/i.test(item.title)) return false;
    const heading = flat(item.title).toUpperCase();
    const lines = last.split('\n').map(flat);
    return lines.some((line, i) => line && heading.startsWith(line) &&
      [1,2,3,4].some(n => lines.slice(i, i+n).join(' ') === heading &&
        /^[A-Z][a-z]+\s+[A-Z]{2,}/.test(lines[i+n] || '')));
  }
  const exact = p.papers.find(item => digest && item.digest === digest) ??
    p.papers.find(item => doi && item.doi?.toLowerCase() === doi);
  const normalized = key(lead);
  const candidates = exact ? [] : p.papers.filter(item => !(doi && item.doi) &&
    ((key(item.title).length >= 24 && normalized.includes(key(item.title))) || (!doi && translatedTitle(item))));
  // A title shared by multiple versions cannot identify a specific record.
  const found = exact ?? (candidates.length === 1 ? candidates[0] : undefined);
  return found ?? { id: newId('paper'), digest, doi, url: '',
    title: clean(title, 180), origin: '本地文献库', authors: [], year: null, status: '待精读', addedAt: now() };
}

export function registerPapers(p, rows, query, plan = {}) {
  const known = new Set(p.papers.flatMap(r => [r.id, r.doi?.toLowerCase(), r.digest]).filter(Boolean));
  const additions = rows.filter(r => {
    const keys = [r.id, r.doi?.toLowerCase(), r.digest].filter(Boolean);
    if (keys.some(k => known.has(k))) return false;
    keys.forEach(k => known.add(k));
    return true;
  });
  p.papers.push(...additions);
  p.searches.push({ query, titleFocus: plan.titleFocus ?? '', from: plan.from, to: plan.to,
    results: rows.length, added: additions.length, foundDois: rows.map(item => item.doi).filter(Boolean), at: now() });
  invalidate(p, 'topic', '补充文献检索记录');
  addEvent(p, '完成一轮检索', query + ' · 新增 ' + additions.length + ' 条记录', 'topic');
  return additions.length;
}

// Keep verbatim spans in the original extracted text, including page and line breaks.
function rankSentences(text, query, sourceTitle) {
  const key = s => flat(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const titleKey = key(sourceTitle);
  const anchors = terms(query);
  let page = 0;
  const rows = [];
  const section = text.search(/\n\s*(?:\d+\.?\s*)?(?:r[ \t]*e[ \t]*f[ \t]*e[ \t]*r[ \t]*e[ \t]*n[ \t]*c[ \t]*e[ \t]*s?|bibliography|参考文献|참고\s*문헌|文献一覧|список литературы|библиографический список|литература)[ \t]*[:：]?[ \t]*(?:\n|$|(?=\d*[ \t]*\[\d+\]))/i);
  const body = section > 500 ? text.slice(0, section) : text;
  for (const chunk of body.split(/(?:^|\n)第 (\d+) 页\n/)) {
    if (/^\d+$/.test(chunk)) { page = Number(chunk); continue; }
    // Some PDFs embed a clipped draft from a different page inside a figure.
    // The text layer of those pages cannot establish the printed location.
    if (/TABLE\s+O[FP]\s+CONTENTS/i.test(chunk) || /FOR\s+PEER\s+REVIEW/i.test(chunk) && /\d+\s+of\s+\d+/i.test(chunk)) continue;
    // PDF extraction flattens headings into the following sentence. Trim a
    // heading only if the text layer places it alone on a numbered line.
    const headings = chunk.split('\n').map(line =>
      flat(line).match(/^(?:[A-Z]|\d+(?:\.\d+)*)\.\s+([A-Z][a-zA-Z -]{3,65})$/)?.[1]).filter(Boolean);
    const paragraph = flat(chunk).replace(/(\p{L})- (\p{Ll})/gu, '$1$2');
    const lines = paragraph.split(/(?<=[.!?。！？])(?:\s+(?=[A-ZА-ЯЁ\uac00-\ud7a3\u3040-\u30ff\u4e00-\u9fa5]|\d+(?:\.\d+)*\.?\s)|(?=[\u3040-\u30ff\u4e00-\u9fa5]))/u);
    for (const [index, sentence] of lines.entries()) {
      const heading = headings.find(h => sentence.startsWith(h + ' ') && /^[A-Z]/.test(sentence[h.length + 1] || ''));
      const s = (heading ? sentence.slice(heading.length + 1) : sentence).trim().replace(/^.{4,80}?\s+(?=This (?:section|paper|study) )/, '').replace(/^(?:Conclusions?|Results and Discussion|Introduction)\s+(?=[A-Z])/i, '')
        .replace(/(?<=[.!?])\s+\d+(?:\.\d+)*\.$/,'');
      if (s.length < (/[\u4e00-\u9fa5]/.test(s) ? 18 : 54) || s.length > 520 ||
        /@|https?:|copyright|all rights reserved|received (on |in )?\d|abstract[:. ]|key\s*(?:[wm][oe]rds?|[a-z]{3,8}\s*:)|요\s*약\s|ключевые слова|references:|发表日期|关键词[:：]/i.test(s) ||
        (s.match(/\p{L}/gu)?.length ?? 0) / (/[\u3040-\u30ff]/.test(s) ? s.replace(/ /g,'').length : s.length) < .55) continue;
      if (/\p{Script=Cyrillic}/u.test(s) && (!/^[А-ЯЁ]/.test(s) || !/[.!?]$/.test(s) || /[:@]|Рис\.|\b\d+\s*[–-]\s*\d+\b/.test(s))) continue;
      if (/[\u3040-\u30ff]/.test(s) && (/[a-zA-Z]\s+[\u3040-\u30ff]|[^\x00-\x7f]\s+[A-Za-z]\s+[^\x00-\x7f]/.test(s) || !/[.。!?]$/.test(s) || /図[-\s\d]|表[-\s\d]|\d\)\s/.test(s))) continue;
      // A numbered subsection embedded in a line often follows a figure caption.
      if (/\b\d+\.\d+(?:\.\d+)*\s+[A-Z][a-z]{3,}\s+[a-z]/.test(s)) continue;
      if (/\p{Script=Hangul}/u.test(s) && (!/^[가-힣].*다[.!?]$/.test(s) || /\b\d[.)]/.test(s))) continue;
      if (/\bfig\s*[,.\d]|\b(?:published|entitled) [“"]|[a-z]{3,} \d{1,2} [a-z]{3,}|\b(?:this section|this chapter|the next section)\b/i.test(s)) continue;
      if (/published in the following|accepted for publication|the above (?:results|parameters)|same as (?:the )?(?:above|previous)|as (?:shown|given) (?:above|below)/i.test(s)) continue;
      if ((titleKey && ((key(s) === titleKey || (titleKey.length > 30 && key(s).includes(titleKey))) || (key(s).length > 30 && titleKey.startsWith(key(s))))) || /,\s*J\.$|,\s*(?:Proc|Int|Eng|Struct|Trans)\.$/.test(s)) continue;
      // A detached table cell or a claim about an unnamed technology
      // cannot be used as a self-contained statement.
      if (/^(?:These|Those|Such) (?:dynamic |static |adverse )?(?:effects|forces|loads|factors)\b/i.test(s) ||
          /^(?:It|They) (?:is|are|was|were) (?:widely |often |commonly )?(?:used|employed|applied)\b/i.test(s) ||
          /\b(?:this|that|the) (?:novel |new |proposed )?(?:technology|technique|method|approach)\b.*\b(?:shows?|has|offers?) (?:\w+ ){0,2}potential\b/i.test(s)) continue;
      const latin = s.match(/[a-z]/gi)?.length ?? 0;
      if (/[\p{Cc}\u0327\u0304]|\((?:19|20)\d\d[a-z]?\)\.\s*["“]|\b[A-Z]{4,} [A-Z]{4,}\b/u.test(s)) continue;
      if (/©|[•●]|\((?:19|20)\d\d[a-z]?\),|\d+\(\d+\),\s*\d+\s*[-–]\s*\d+|[\uE000-\uF8FF\uFFFD]|\bdoi\b|\b(?:figures?|tables?)\s*\d|\bvol\.|\bissn\b|[=^\\]|\b\d+\s+of\s+\d+\b/i.test(s)) continue;
      if (latin > 35 && ((s.match(/[A-Z]/g)?.length ?? 0) > latin * .3 ||
          (s.match(/\b[a-z]\b/gi)?.length ?? 0) > 5 || !/^[A-Z]/.test(s) || !/[.!?]$/.test(s))) continue;
      // A repeated sentence start in one page is often the hidden, cropped copy
      // of a chart. Only consider its first occurrence and skip caption fragments.
      if (paragraph.indexOf(s.slice(0, 35)) !== paragraph.lastIndexOf(s.slice(0, 35)) ||
          /\b[a-z] [!#"] [a-z]|\b(?:the|and|of) (?:the )?and\b|[a-z]{4,}\. [a-z]|\(\s*a\s*\).*\(\s*b\s*\)/.test(s)) continue;
      const numbers = s.match(/\b\d{2,3}\b/g) ?? [];
      if (numbers.some((n, k) => Number(n) + 1 === Number(numbers[k+1]))) continue;
      const excerpt = s;
      const tags = labels(excerpt);
      const matches = [...terms(excerpt)].filter(word => anchors.has(word));
      if (!matches.length) continue;
      const noise = /\bet al\s*\.|(?:(?:[A-Z][a-z]+) ){4}|\s\d{3}\s[A-Za-z]|\b[Ff]ig\.|[a-z] " [a-z]|\[\d/.test(s);
      const dynamic = tags.some(t => ['振动响应','动力系数','共振','移动荷载','消振','挠度','阻尼','模态','加速度'].includes(t));
      const dynamicsQuestion = ['振动响应','动力系数','共振','移动荷载'].some(t => anchors.has(t));
      const boost = dynamicsQuestion ? Number(dynamic) * 3 + Number(/train speeds?|km\s*\/\s*h\b/i.test(s)) * 2 : 0;
      const score = boost + (noise ? -4 : 0) + matches.length + tags.filter(tag => anchors.has(tag)).length +
        2 * Number(page > 1) + 2 * Number(s.length < 280) + Number(/\b(increases?|decreases?|indicates?|when|causes?|found|depends?|higher|lower|results?|predicts?|observed|occurs?)\b|增大|降低|表明/i.test(s)) - Number(/\b(fig|table)\b/i.test(s));
      const relevant = (matches.length >= 2 || (anchors.size <= 2 && matches.length === anchors.size)) &&
        (!dynamicsQuestion || dynamic);
      rows.push({ excerpt, tags, relevant, locator: (page ? 'PDF 第 ' + page + ' 页' : '正文') + ' · 第 ' + (index + 1) + ' 句', score });
    }
  }
  return rows.sort((a,b) => b.score-a.score);
}

export const canonical = text => flat(text).replace(/(\p{L})- (\p{Ll})/gu, '$1$2');
export async function extractPassage(p, text, semantic, signal, sourceTitle) {
  const question = [p.question, p.scope, p.searchPlan.queries].filter(Boolean).join(' ') || p.name;
  const choices = rankSentences(text, question, sourceTitle).slice(0, 3);
  if (!choices.length) throw new Error('未找到与课题匹配且可定位的完整语句。请核对正文、检索词或 OCR。');
  const items = choices.map(({ excerpt }) => ({ key: hash(excerpt), text: excerpt }));
  const scores = semantic ? await semantic(question, items).catch(() => null) : null;
  signal?.throwIfAborted();
  for (const [index, choice] of choices.entries()) {
    const similarity = scores?.get(items[index].key);
    if (Number.isFinite(similarity)) {
      choice.similarity = Number(similarity.toFixed(4));
      choice.score += similarity * 8;
    }
  }
  return choices.sort((a,b) => b.score-a.score)[0];
}

export function recordFailure(p, paper, error, channel, read = false) {
  const message = clean(error.message, 260);
  (p.readLog ??= []).push({ at: now(), paperId: paper.id, channel, read, learned: false, error: message });
  // Keep a retry in the audit trail without changing research inputs.
  if (paper.readStatus && p.selected?.topic) return;
  paper.readStatus = read ? '待复核' : '未读取';
  paper.readError = message;
  invalidate(p, 'topic', '文献访问记录更新');
}

export function matchesLocation(text, card) {
  const page = card.locator?.match(/^PDF 第 (\d+) 页/);
  const chunk = page ? ('\n' + text).split('\n第 ' + page[1] + ' 页\n')[1]?.split(/\n第 \d+ 页\n/)[0] : text;
  return Boolean(chunk && card.excerpt && canonical(chunk).includes(card.excerpt));
}

export function versionWarning(paper, text) {
  const header = text.split(/\n第 \d+ 页\n/, 1)[0].slice(0, 5200);
  const printed = header.match(/(?:^|\n)\s*(?:cite this\s*:\s*)?doi\s*:\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s]+)/iu)?.[1]?.replace(/[.,;]+$/,'').toLowerCase();
  const preview = /(?:^|\n)\s*(?:[∗*]?\s*preprint\s+(?:submitted|of)|a\s+preprint\b)|\bthis is (?:a )?preprint\b|\barxiv:\s*\d{4}\.\d{4,5}v\d|version of record.*\bpreprint\b/i.test(header);
  if (preview && (!printed || !paper.doi || printed === paper.doi.toLowerCase())) return '原件可能为预印本，需复核版本后再引用。';
  if (!paper.doi || !printed || printed.replace(/^(10\.\d{4,9}\/)\1/,'$1') === paper.doi.toLowerCase()) return '';
  const reason = /version of record|preprint/i.test(header) ? '原件可能为预印本' : '原件与题录 DOI 不一致';
  return reason + '。原件 DOI 为 ' + printed + '，需复核来源和版本后再引用。';
}

export function learnPaper(store, p, state, paper, source, passage, screen = true) {
  const existing = p.evidence.find(item => item.paperId === paper.id && item.auto);
  if (existing) return existing;
  if (['暂缓', '排除'].includes(paper.status)) throw new Error('保留研究者的筛选决定。');
  const text = source.text.trim();
  if (!matchesLocation(text, passage)) throw new Error('引文无法回溯到原文。');
  const digest = store.putBlob(Buffer.from(text));
  const attachment = source.attachment ?? { name: '正文摘取.txt', extension: '.txt', digest };
  const sourceUrl = source.url || paper.url || '';
  const relation = /method|model|calculat|equation|analytical|numerical|模型|方法|计算|推导/i.test(passage.excerpt) ? '方法' : '背景';
  const warning = versionWarning(paper, text);
  const card = { ...evidenceCard({ ...paper, ...passage, url: sourceUrl, relation }), paperId: paper.id,
    ...(warning ? { versionWarning: warning } : {}), auto: true, tags: passage.tags, similarity: passage.similarity, digest, attachment,
    extraction: passage.similarity == null ? '关键词排序' : 'BGE 语义重排' };
  const citation = [paper.title, paper.year, paper.doi, card.locator].filter(Boolean).join(' · ');
  const knowledgeId = source.knowledgeId || saveKnowledge(state, { title: paper.title, citation, text,
    methods: passage.tags.join('、'), boundary: warning || '自动提取的原文，仅用作方法或背景线索。请核对假设和外推条件。' },
    { kind: 'file', key: 'file:' + attachment.digest, digest: attachment.digest, extension: attachment.extension.slice(1),
      name: attachment.name, excerpt: card.excerpt, locator: card.locator, tags: card.tags, projectId: p.id, stage: 'topic', doi: paper.doi, url: sourceUrl });
  const entry = state.knowledge.find(item => item.id === knowledgeId);
  if (!entry || entry.archived || !canonical(entry.text).includes(card.excerpt)) throw new Error('知识条目已归档或文本已变更，未自动引用。');
  Object.assign(card, { knowledgeId });
  Object.assign(paper, { readStatus: '已入库', readError: '', knowledgeId, fullTextUrl: sourceUrl });
  const scope = p.question + ' ' + p.scope;
  const offTopic = /移动荷载|车速|动力系数|列车|train speed|moving loads?/i.test(scope) &&
    [/earthquake|seismic|地震|抗震/i, /aerodynamic|wind[ -](?:speed|load|induced)|气动|风载/i, /tunnel construction|隧道施工/i]
      .some(pattern => pattern.test(paper.title + ' ' + passage.excerpt) && !pattern.test(scope));
  const candidateOnly = !!warning || offTopic || passage.relevant === false || (passage.similarity != null && passage.similarity < .35);
  if (candidateOnly && paper.status === '待精读') paper.reason = warning || '仅作知识线索，相关性不足，暂不用于稿件。';
  if (screen && !candidateOnly && paper.status === '待精读' && !paper.screening?.length) {
    const reason = '原文可定位 · ' + card.locator + ' · ' + (card.tags.join('、') || '课题词匹配') + ' · 仅作' + relation;
    Object.assign(paper, { status: '纳入', reason });
    (paper.screening ??= []).push({ status: paper.status, reason, actor: '自动初筛', at: now() });
  }
  p.evidence.push(card);
  (p.readLog ??= []).push({ at: now(), paperId: paper.id, channel: source.channel, read: true,
    learned: true, sourceKey: source.channel === '在线' ? undefined : attachment.digest, evidenceId: card.id, knowledgeId, digest, url: sourceUrl });
  invalidate(p, 'topic', '正文和证据索引更新');
  return card;
}

export function screenAutomatically(p, state) {
  if (!p.guidedReview || activeEvidenceDecision(p) || !p.evidence.length) return;
  const eligible = usableEvidence(p);
  if (!eligible.length || eligible.some(item => !item.auto) ||
    p.papers.some(item => item.status === '纳入' && !eligible.some(ev => ev.paperId === item.id))) return;
  const decision = confirmEvidence(p, {
    criteria: '自动初筛只纳入与课题匹配、可定位并经原文回查的资料。未取得正文、无匹配段落和已排除的条目不参与写作。',
    coverage: '本轮从 ' + p.papers.length + ' 条记录中引用 ' + eligible.length +
      ' 篇资料作为方法或背景。共词并不代表文献相互引用。原文片段不能代替对模型、适用条件和结论的逐篇审读。',
    deferPending: 'on',
  });
  decision.actor = '自动初筛 · 待学术复核';
  decision.auto = true;
  saveKnowledge(state, { title: '自动初筛 · ' + p.name, text: decision.criteria + '\n' + decision.coverage,
    citation: eligible.map(card => card.id).join(' ') }, { kind: 'decision', key: decision.id, projectId: p.id, stage: 'topic' });
  invalidate(p, 'topic', '自动筛选版本更新');
  addEvent(p, decision.actor, decision.coverage, 'topic');
}
