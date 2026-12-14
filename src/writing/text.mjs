// Shared by the editor and the main process. All offsets are JS UTF-16 units.
import { sectionNames } from '../flow.mjs';

export const fields = { title:'标题', abstract:'摘要', keywords:'关键词', ...sectionNames, conclusion:'结论', purpose:'实验职责' };
export const limits = { title:300, abstract:3000, keywords:400, conclusion:3000, purpose:1200,
  ...Object.fromEntries(Object.keys(sectionNames).map(k => [k,12000])) };
export const lineText = value => String(value ?? '').replace(/\r\n?/g, '\n');
export const sectionOf = (draft,key) => draft?.sections?.find(s => s.key === key);
export const fieldText = (draft,key) => lineText(Object.hasOwn(sectionNames,key) ? sectionOf(draft,key)?.text : draft?.[key]);
export const valuesOf = draft => Object.fromEntries(Object.keys(fields).map(key => [key,fieldText(draft,key)]));
export function strictText(value,key) {
  const text = lineText(value);
  if (!Object.hasOwn(fields,key) || !text.isWellFormed() || text.includes('\0')) throw new Error('文稿包含无效字符，请重新粘贴。');
  if (text.length > limits[key]) throw new Error(fields[key] + '超过 ' + limits[key].toLocaleString('en-US') + ' 字符，请分节或缩短后提交。');
  return text;
}

export function canonicalDraft(draft) {
  const result = {};
  for (const key of Object.keys(fields)) if (!Object.hasOwn(sectionNames,key)) result[key] = strictText(draft?.[key],key);
  result.sections = Object.keys(sectionNames).map(key => {
    const part = sectionOf(draft,key);
    const refs = [...new Set(part?.refs ?? [])];
    if (refs.some(id => typeof id !== 'string' || !id || id.length > 100 || id !== id.trim())) throw new Error('章节引用编号无效。');
    return { key, text:strictText(part?.text,key), refs };
  });
  return result;
}

// Map a selection only if it still names the same text exactly once.
// Identical documents keep explicit positions, including repeated quotations.
export function locateQuote(before, after, range) {
  const { start, end, quote } = range;
  if (start < 0 || before.slice(start,end) !== quote) return -1;
  if (before === after) return start;
  if (!quote || before.indexOf(quote) !== before.lastIndexOf(quote)) return -1;
  const next = after.indexOf(quote);
  return next >= 0 && next === after.lastIndexOf(quote) ? next : -1;
}

export function paragraphRanges(text) {
  let start = 0;
  return text.split('\n').map(line => {
    const row = { start, end:start+line.length, text:line };
    start = row.end + 1;
    return row;
  });
}

export function rangeWithin(text, start, end) {
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end >= start &&
    end <= text.length && text.slice(0,start).isWellFormed() && text.slice(start,end).isWellFormed();
}

// Show the same upstream substitutions in the editor and at the commit boundary.
export function inputChanges(project,original) {
  const artifact=project.artifacts.find(x=>x.id===original?.artifactId);
  const previous=Object.fromEntries((artifact?.inputs||[]).map(x=>[x.stage,x.id]));
  const changes=[];
  const refs={};
  for (const key of Object.keys(sectionNames)) {
    const list=sectionOf(original,key)?.refs || [];
    const next=list.map(id=>id===previous.figure ? project.selected.figure : id===previous.topic ? project.selected.topic : id).filter(Boolean);
    if (key==='results' && project.selected.figure && !next.includes(project.selected.figure)) next.push(project.selected.figure);
    refs[key]=[...new Set(next)];
    if (original && JSON.stringify(refs[key])!==JSON.stringify(list)) {
      changes.push({key,from:list.filter(id=>!refs[key].includes(id)),to:refs[key].filter(id=>!list.includes(id))});
    }
  }
  const inputs=['topic','figure'].map(key=>project.selected[key]||'');
  const needsCheck=!!original && (changes.length>0 || original.stale || inputs.some((id,i)=>id!==(previous[['topic','figure'][i]]||'')));
  return {changes,refs,confirmation:needsCheck?{base:original.id,inputs,changes}:null};
}
