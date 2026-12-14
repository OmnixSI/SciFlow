import { hash, newId } from '../domain.mjs';
import { sectionNames } from '../flow.mjs';
import { fields, limits, lineText, paragraphRanges, rangeWithin, valuesOf } from './text.mjs';

const digest = value => hash(JSON.stringify(value));
const bySection = (work,key) => work.blocks.filter(b => b.sectionKey === key);

// Preserve IDs on a move when there is a single exact match. For an edited,
// split or merged block, carry on the first ID of its source interval.
function updateBlocks(key,text,previous,identity) {
  const rows = paragraphRanges(text);
  const occurrences = new Map(), lookup = new Map();
  for (const row of rows) occurrences.set(row.text,(occurrences.get(row.text)||0)+1);
  for (const prev of previous) lookup.set(prev.text,lookup.has(prev.text) ? null : prev);
  const used = new Set();
  const matched = rows.map(row => {
    if (occurrences.get(row.text) !== 1) return;
    const prev = lookup.get(row.text);
    if (prev) used.add(prev.blockId);
    return prev;
  });
  const ids = rows.map((row,i) => {
    let prev = matched[i];
    if (!prev && previous[i] && !used.has(previous[i].blockId)) {
      prev = previous[i];
      used.add(prev.blockId);
    }
    return prev?.blockId || identity?.[i] || newId('block');
  });
  const missing = previous.filter(b=>!used.has(b.blockId)).map(b=>b.blockId);
  return rows.map(({ text,start,end },i) => ({ blockId:ids[i], sectionKey:key, start, end, text, hash:hash(text),
    ...(missing.length && !matched[i] && i === matched.findIndex(x=>!x) ? { mergedFrom:missing } : {}) }));
}

export function workingCopy(project, draft = project.draft) {
  const baseDraftId = draft?.id || '';
  const values = valuesOf(draft);
  if (!draft) values.title = project.question || project.name;
  const blocks = Object.keys(sectionNames).flatMap(key => {
    const ids = values[key].split('\n').map((_,i) => draft?.blockIds?.[key]?.[i] ||
      'block-' + digest([project.id,baseDraftId,key,i]).slice(0,16));
    return updateBlocks(key,values[key],[],ids);
  });
  return { projectId:project.id, baseDraftId, workRev:0, values, blocks, dirty:[], savedAt:null };
}

export function blockIds(work) {
  return Object.fromEntries(Object.keys(sectionNames).map(key=>[key,bySection(work,key).map(b=>b.blockId)]));
}

export function checkBase(project,work,form,exact=true) {
  if (!project || work.projectId !== project.id || form.projectId !== project.id) throw new Error('当前项目已切换。');
  if ((project.draft?.id || '') !== work.baseDraftId || form.baseDraftId !== work.baseDraftId) {
    throw new Error('作者稿已有新版，旧工作副本已保留。请先比对后重新打开。');
  }
  if (exact && form.workRev !== work.workRev) throw new Error('工作副本已更新。请重新核对实际改动。');
}

function mergeParagraphs(earlier,current,user) {
  if (user === earlier) return current;
  if (current === earlier || user === current) return user;
  const old = earlier.split('\n'), live = current.split('\n'), typed = user.split('\n');
  if (old.length !== live.length || old.length !== typed.length ||
      old.some((t,i) => live[i] !== t && typed[i] !== t && live[i] !== typed[i])) {
    throw new Error('另一窗口修改了相同段落。请先复制你的修改再重载工作副本。');
  }
  return typed.map((t,i)=> t === old[i] ? live[i] : t).join('\n');
}

// Deltas are per changed section. A stale window may merge disjoint edits
// only against a host-verified historical base, never caller-provided text.
export function changeWorking(project,work,form,ancestor=work) {
  checkBase(project,work,form,false);
  if (!ancestor || ancestor.workRev !== form.workRev || ancestor.baseDraftId !== work.baseDraftId ||
      !form.changes || typeof form.changes !== 'object' || Array.isArray(form.changes)) {
    throw new Error('此窗口的副本已过期，请复制改动后重新载入。');
  }
  const result = structuredClone(work);
  for (const [key,raw] of Object.entries(form.changes)) {
    if (!Object.hasOwn(fields,key) || typeof raw !== 'string' || !raw.isWellFormed() || raw.includes('\0') ||
        raw.length > 500000) throw new Error('字段无效或超出暂存容量，请复制文本后分段再试。');
    const text = mergeParagraphs(ancestor.values[key],work.values[key],lineText(raw));
    if (text === work.values[key]) continue;
    result.values[key] = text;
    if (Object.hasOwn(sectionNames,key)) {
      result.blocks = result.blocks.filter(b=>b.sectionKey!==key).concat(updateBlocks(key,text,bySection(work,key)));
    }
  }
  if (digest(result.values) === digest(work.values)) return work;
  const original = workingCopy(project);
  result.dirty = Object.keys(fields).filter(key=>result.values[key] !== original.values[key]);
  result.workRev++;
  result.savedAt = new Date().toISOString();
  return result;
}

function rangeBlocks(work,section,start,end) {
  return bySection(work,section).filter(b=>b.end >= start && b.start <= end);
}

export function makeAnchor(work,form) {
  const { section,start,end,quote } = form;
  const text = work.values[section];
  if (!Object.hasOwn(sectionNames,section) || !rangeWithin(text,start,end) ||
      text.slice(start,end) !== quote || quote.length > 8000 || (quote && !quote.trim())) {
    throw new Error('请在同一节重选有效原句，最多 8,000 字符。');
  }
  const blocks = rangeBlocks(work,section,start,end);
  if (!blocks.length || (!quote && (blocks.length !== 1 || blocks[0].text))) {
    throw new Error('请选中一句话，或在空白段落放置光标。');
  }
  return { claimId:newId('claim'), section,start,end,quote, blockId:blocks[0].blockId,
    blockIds:blocks.map(b=>b.blockId), blockHash:digest(blocks.map(b=>[b.blockId,b.hash])),
    offset:start-blocks[0].start, contextHash:hash(text.slice(Math.max(0,start-80),end+80)) };
}

// No fuzzy search. An edit outside the selected blocks can move the range.
// A repeated phrase after a move, or a changed target, requires re-selection.
export function resolveAnchor(work,anchor) {
  const { section,quote,blockId,blockHash,offset } = anchor;
  const block = bySection(work,section).find(b=>b.blockId===blockId);
  const text = work.values[section];
  if (block) {
    const start = block.start + offset, end = start + quote.length;
    const blocks = rangeBlocks(work,section,start,end);
    const same = digest(blocks.map(b=>[b.blockId,b.hash])) === blockHash;
    const ambiguous = start !== anchor.start && quote && text.indexOf(quote) !== text.lastIndexOf(quote);
    if (same && !ambiguous && text.slice(start,end) === quote) return { ...anchor,start,end };
  }
  throw new Error('目标段落已修改、移除或有多处相同原句。请对照原句、作者稿和建议后重新选句核对。');
}

export function editorInfo(work) {
  return { baseDraftId:work.baseDraftId, workRev:work.workRev, values:work.values, dirty:work.dirty, savedAt:work.savedAt,
    over:Object.keys(fields).filter(key=>work.values[key].length>limits[key]) };
}
