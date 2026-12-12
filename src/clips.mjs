import { addEvent, clean, hash, invalidate, newId, now, requireText } from './domain.mjs';
import { affectedSources, usesSource } from './revisions.mjs';
import { sectionNames, stages } from './flow.mjs';
import { sourceIdentity, sourcePage } from './sources.mjs';

const labels = ['idea', 'evidence', 'counter', 'result', 'decision', 'todo'];
export function getClip(p, id) {
  const clip = p.clips?.find(item => item.id === id);
  if (!clip) throw new Error('当前项目中没有这条高亮。');
  return clip;
}

function selection(text, form) {
  const quote = String(form.quote ?? '');
  if (!quote.trim() || quote.length > 8000) throw new Error('请划选 1 至 8,000 个字符。');
  const start = form.start != null ? Number(form.start) : text.indexOf(quote);
  if (!Number.isSafeInteger(start) || start < 0 || text.slice(start, start + quote.length) !== quote) {
    throw new Error('选区与原文不符，请重新定位。');
  }
  if (form.start == null && text.indexOf(quote, start + 1) !== -1) {
    throw new Error('原文多处出现相同内容，请在原件中重新划选。');
  }
  const end = start + quote.length;
  return { start, end, quote, before: text.slice(Math.max(0, start - 80), start), after: text.slice(end, end + 80) };
}

function anchor(p, source, form) {
  const live = sourceIdentity(p, source.ref);
  if (source.version !== live.version || (form.version && form.version !== source.version) || live.nextId || live.excluded) {
    throw new Error('原件版本或筛选已变化，请先查看新版本或重新计算。');
  }
  const { text, excluded, nextId, ...identity } = source;
  const range = selection(text, form);
  if (source.ref.kind === 'original') {
    const { page, start } = sourcePage(text, range.start);
    if (sourcePage(text, range.end - 1).page !== page) throw new Error('请将跨页内容分别保留。');
    const geometry = source.layout?.find(x => x.page === page);
    const boxes = geometry?.boxes.filter(x => x.end > range.start - start && x.start < range.end - start);
    return { ...identity, ...range, page, pageOffset: range.start - start,
      ...(boxes?.length ? { pdf: { view:geometry.view, rotation:geometry.rotate, boxes } } : {}) };
  }
  return { ...identity, ...range };
}

export function addClip(p, source, form) {
  const type = labels.includes(form.type) ? form.type : 'idea';
  if (type === 'evidence' && !['evidence', 'original'].includes(source.ref.kind)) {
    throw new Error('文献证据须从原文或证据卡保留，模型建议请标为想法。');
  }
  if (type === 'result' && !['point','row'].includes(source.ref.kind)) {
    throw new Error('数值结果请先回查图中点或原始数据行。');
  }
  const item = anchor(p, source, form);
  const note = clean(form.note, 2000);
  const saved = (p.clips ??= []).find(x => x.version === item.version && x.type === type &&
    x.start === item.start && x.end === item.end && x.status !== 'withdrawn' && x.note === note);
  if (saved) return saved;
  const clip = { ...item, id: newId('clip'), revision: newId('anchor'), status: 'saved', type, note,
    actor: p.actor, at: now(), history: [], decisions: [] };
  p.clips.push(clip);
  addEvent(p, '保留高亮', clip.title + ' · ' + clip.locator, clip.stage,true);
  return clip;
}

export function clipStatus(p, clip) {
  if (clip.status === 'withdrawn') return 'withdrawn';
  try {
    const live = sourceIdentity(p, clip.ref);
    return live.nextId || live.excluded || live.version !== clip.version ? 'stale' : clip.status;
  } catch { return 'stale'; }
}

export function linkedPassages(p, draft = p.draft) {
  return (p.passageLinks ?? []).filter(link => link.draftId === draft?.id && !link.removedAt).map(link => {
    const clip = getClip(p, link.clipId);
    const status = clipStatus(p, clip);
    const text = draft.sections.find(x => x.key === link.section)?.text;
    const current = status === 'adopted' && clip.revision === link.revision && clip.version === link.version &&
      text?.slice(link.start, link.end) === link.quote;
    return { ...link, state: current ? 'current' : status === 'withdrawn' ? status : 'stale' };
  });
}

export function clipImpact(p, clipId) {
  const clip = getClip(p, clipId);
  const links = linkedPassages(p).filter(link => link.clipId === clipId);
  const sections = [...new Set(links.map(link => link.section))];
  const discussions = (p.discussions ?? []).filter(d => d.references?.some(ref => ref.clipId === clipId)).map(d => d.id);
  return { links, sections, discussions, checksum: hash(JSON.stringify([clip.revision, clip.status, links, discussions])) };
}

function flagPassages(p, clipId) {
  if (clipImpact(p, clipId).sections.length) invalidate(p, 'review', '已引用摘录发生变更，复核关联稿段');
}

export function reviewClip(p, form) {
  const item = getClip(p, form.id);
  const reason = requireText(form.reason, '取舍依据', 1800);
  const status = form.status;
  if (!['verified', 'adopted', 'withdrawn'].includes(status)) throw new Error('请选择有效的摘录状态。');
  if (status !== 'withdrawn') {
    const live = sourceIdentity(p, item.ref);
    if (live.version !== item.version || live.excluded || live.nextId) throw new Error('原件版本或筛选已变化，请先重新定位。');
    if (status === 'adopted') item.claim = requireText(form.claim, '关联论断或决定', 1000);
  }
  if (status === 'withdrawn' || (item.status === 'adopted' && status !== 'adopted')) {
    const impact = clipImpact(p, item.id);
    if ((impact.links.length || impact.discussions.length) && impact.checksum !== form.impact) {
      throw new Error('请查看最新影响范围后再撤回。');
    }
  }
  const record = { status, reason, actor: p.actor, at: now(), claim: item.claim, version: item.version };
  item.status = status;
  item.decisions.push(record);
  flagPassages(p, item.id);
  addEvent(p, ({ verified:'核过原文', adopted:'采用高亮', withdrawn:'撤回采用' })[status], item.locator, item.stage,true);
  return record;
}

export function relinkClip(p, clipId, source, form = {}) {
  const item = getClip(p, clipId);
  const nextId = sourceIdentity(p, item.ref).nextId;
  const originalId = item.datasetId || item.ref.id;
  const targetId = source.datasetId || source.ref.id;
  if (targetId !== (nextId || originalId) ||
      (source.ref.kind !== item.ref.kind && !(item.ref.kind === 'point' && source.ref.kind === 'row'))) {
    throw new Error('请在同一来源或其更新版本里重定位。');
  }
  const updated = anchor(p, source, { quote: form.quote ?? item.quote, start: form.start, version: form.version });
  item.history.push({ version: item.version, revision: item.revision, ref: item.ref, digest: item.digest, locator: item.locator,
    title: item.title, quote: item.quote, page: item.page, pdf:item.pdf, start: item.start, end: item.end,
    before: item.before, after: item.after, status: item.status, at: now() });
  delete item.pdf;
  Object.assign(item, updated, { status:'saved', revision: newId('anchor') });
  flagPassages(p, clipId);
  addEvent(p, '高亮已重新定位', item.locator + ' · 请重新确认采用', item.stage);
  return item;
}

export function linkPassage(p, form) {
  const clip = getClip(p, form.clipId);
  if (clipStatus(p, clip) !== 'adopted') throw new Error('请先核对高亮，记录采用理由。');
  const part = p.draft?.sections.find(x => x.key === form.section);
  if (!part || (form.draftId && p.draft.id !== form.draftId)) throw new Error('请重新打开当前稿件。');
  const range = selection(part.text, form);
  const links = p.passageLinks ??= [];
  const duplicate = links.find(x => !x.removedAt && x.draftId === p.draft.id && x.section === part.key &&
    x.start === range.start && x.end === range.end && x.clipId === clip.id);
  if (duplicate) duplicate.removedAt = now();
  const entry = { ...range, id: newId('cite'), draftId: p.draft.id, section: part.key,
    clipId: clip.id, revision: clip.revision, version: clip.version, actor: p.actor, at: now() };
  links.push(entry);
  invalidate(p, 'review', '逐句依据更新');
  addEvent(p, '稿段关联高亮', sectionNames[part.key] + ' · ' + clip.locator, 'writing');
  return entry;
}

export function unlinkPassage(p, id) {
  const entry = p.passageLinks?.find(x => x.id === id && !x.removedAt && x.draftId === p.draft?.id);
  if (!entry) throw new Error('找不到当前稿段上的关联。');
  entry.removedAt = now();
  invalidate(p, 'review', '移除一条逐句依据');
  addEvent(p, '移除稿段关联', entry.clipId, 'writing');
}

export function revisionImpact(p, id) {
  if (![...p.datasets, ...p.evidence].some(x => x.id === id) || p.revisions?.some(r => r.previous === id)) {
    throw new Error('请选择仍在使用的材料版本。');
  }
  const ids = affectedSources(p, [id]);
  const selected = stages.map(s => p.artifacts.find(a => a.id === p.selected[s.id])).filter(Boolean);
  const direct = selected.filter(a => usesSource(a, ids));
  const figures = new Set([p.selected.figure, ...(p.exhibits ?? []).map(e => e.artifactId)].filter(Boolean));
  const plots = p.artifacts.filter(a => figures.has(a.id) && ids.has(a.body.figure?.dataId));
  const citations = (p.clips ?? []).filter(c => ids.has(c.datasetId || c.ref.id) && c.status !== 'withdrawn');
  const clipIds = new Set(citations.map(c => c.id));
  const refs = new Set([...ids, ...plots.map(a => a.id)]);
  const chapters = p.draft?.sections.filter(section => section.refs?.some(ref => refs.has(ref))) ?? [];
  const impact = {
    materials: [...ids], clips: [...clipIds], figures: plots.map(a => a.id),
    sections: [...new Set([...chapters.map(s => s.key), ...linkedPassages(p)
      .filter(link => clipIds.has(link.clipId)).map(link => link.section)])],
    discussions: (p.discussions ?? []).filter(d => d.references?.some(r =>
      clipIds.has(r.clipId) || ids.has(r.evidenceId || r.originalId))).map(d => d.id),
    stages: direct.map(a => a.stage), artifacts: direct.map(a => a.id),
  };
  return { ...impact, checksum: hash(JSON.stringify([p.draft?.id, impact])) };
}

// Replacement is explicit. Importing a second CSV of a similar name is not a revision.
export function markRevision(p, previous, next, reason, checksum) {
  const revisions = p.revisions ??= [];
  const sameType = [p.datasets,p.evidence].some(rows => rows.some(r => r.id === previous) && rows.some(r => r.id === next));
  if (!sameType || next === previous || revisions.some(x => x.previous === previous || x.previous === next || x.next === next)) {
    throw new Error('请指定两个不同且没有循环关系的当前版本。');
  }
  const impact = revisionImpact(p, previous);
  if (checksum && impact.checksum !== checksum) throw new Error('影响范围已变化，请重新查看。');
  if (affectedSources(p).has(next) || impact.materials.includes(next)) {
    throw new Error('派生于旧版的计算结果不能用来替换原件，请登记新材料。');
  }
  revisions.push({ previous, next, reason: requireText(reason,'更新说明',1000), at:now(), actor:p.actor, impact });
  // Only a handoff with a direct dependency invalidates its downstream chain.
  // A clip used just in the margin never discards an unrelated figure or draft.
  const first = impact.stages[0] || (impact.sections.length || impact.figures.length ? 'review' : '');
  if (first) invalidate(p, first, '来源已更新，请复核相关交接');
  if (impact.materials.includes(p.plot?.dataId)) p.plot = null;
  addEvent(p,'标明材料的新版本',previous + ' → ' + next);
  return impact;
}
