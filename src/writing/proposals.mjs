import { addArtifact, addEvent, addSession, adopt, basis, currentInputs, hash, newId, now, selectedArtifact } from '../domain.mjs';
import { linkPassage, linkedPassages } from '../clips.mjs';
import { inspectResearchDraft, usableEvidence } from '../research-decisions.mjs';
import { sectionNames } from '../flow.mjs';
import { canonicalDraft, fieldText, inputChanges, sectionOf } from './text.mjs';
import { adoptMaterial } from './materials.mjs';
import { blockIds, changeWorking, resolveAnchor, workingCopy } from './document.mjs';
import { validatePatch } from './verification.mjs';

const digest = data => hash(JSON.stringify(data));
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const rejections = ['reject','defer'];
const approvals = ['accept','edit'];
const actions = [...rejections,...approvals,'save','restore'];
export const altersDraft = action => !rejections.includes(action);

export function decisionKey(form) {
  if (typeof form.decisionId!=='string' || !/^[a-zA-Z0-9-]{8,80}$/.test(form.decisionId) || !actions.includes(form.action)) {
    throw new Error('写作决定标识或操作无效。');
  }
  const { decisionId,projectId,baseDraftId,workRev,action,runId,generation,proposalId,segments,reason,adopt,restoreId,replaceLinks,updateInputs } = form;
  return digest({decisionId,projectId,baseDraftId,workRev,action,runId,generation,proposalId,segments,reason,adopt,restoreId,replaceLinks,updateInputs});
}

export function once(project,form) {
  const key = decisionKey(form);
  const prior = project.writingDecisions?.find(d=>d.decisionId===form.decisionId);
  if (prior && prior.fingerprint!==key) throw new Error('相同决定编号不能提交不同内容。');
  return prior;
}

function newRecord(project,work,form,run) {
  const reason = form.reason || '';
  if (typeof reason !== 'string' || reason.length > 1500) throw new Error('请将决定理由控制在 1,500 字以内。');
  return { decisionId:form.decisionId,fingerprint:decisionKey(form),action:form.action,actor:project.actor,at:now(),
    oldId:work.baseDraftId,workRev:work.workRev,reason,newId:'',
    ...(run ? {runId:run.runId,proposalId:run.proposal.id,scopeHash:run.plan.scopeHash,claimId:run.plan.anchor.claimId,
      ...(run.plan.input.commentId?{commentId:run.plan.input.commentId}:{})} : {}) };
}

function contentFor(work,refs) {
  const sections = Object.keys(sectionNames).map(key=>({key,text:work.values[key],refs:refs[key]}));
  return canonicalDraft({...work.values,sections});
}

export function supersededLinks(project,work,anchor) {
  const source = fieldText(project.draft,anchor.section);
  const current = work.values[anchor.section];
  const from = source===current ? anchor.start : source.indexOf(anchor.quote);
  if (!anchor.quote || from<0 || (source!==current && from!==source.lastIndexOf(anchor.quote))) return [];
  return linkedPassages(project).filter(l=>l.section===anchor.section &&
    l.start>=from && l.end<=from+anchor.quote.length);
}

function commitDraft(p,content,work,record) {
  const inputs = currentInputs(p,'writing');
  const figure = selectedArtifact(p,'figure');
  if (!figure?.body.figure || hash(JSON.stringify(figure.body))!==figure.checksum) {
    throw new Error('工作副本已保留。请采用有效图件后再生成正式作者稿。');
  }
  for (const key of Object.keys(sectionNames)) {
    const part = sectionOf(content,key);
    if (part.refs.some(id=>!inputs.some(a=>a.id===id) && !usableEvidence(p).some(c=>c.id===id))) {
      throw new Error(sectionNames[key]+'含过期的章节引用。请先在章节编辑页重新核对。');
    }
  }
  const session = addSession(p,'writing',record.action==='restore'?'恢复历史稿':'作者逐句修订');
  const artifact = addArtifact(p,session,{ body:{ product:true, draftSchema:2, title:'作者稿 · '+(p.draftHistory.length+(p.draft?2:1)),
    summary:content.abstract || '已核对稿件内容与逐句出处。', draft:content, refs:inputs.map(a=>a.id) },
    provider:'human', inputs, module:null, request:'提交作者稿' });
  artifact.basis = basis(p,'writing');
  adopt(p,artifact.id);
  p.draft.blockIds = blockIds(work);
  p.draft.decisionId = record.decisionId;
  if (!same(canonicalDraft(p.draft),content)) throw new Error('成果与作者稿不一致，本次未写入。');
  record.newId = p.draft.id;
  record.checksum = artifact.checksum;
  p.contributions.unshift({ id:newId('note'), stage:'writing', text:session.name+' · '+p.draft.id, actor:p.actor, at:now() });
}

function restoreLinks(p,source,record) {
  p.passageLinks = (p.passageLinks??[]).filter(l=>l.draftId!==record.newId);
  for (const link of (p.passageLinks??[]).filter(l=>l.draftId===source.id && !l.removedAt)) {
    p.passageLinks.push({...link,id:newId('cite'),draftId:record.newId,parent:link.id,at:now(),actor:p.actor});
  }
}

function acceptLinks(p,record,materials,ops,anchor,replaced,form) {
  const links = (p.passageLinks??[]).filter(l=>l.draftId===record.newId && replaced.some(r=>r.id===l.parent));
  if (links.length && form.replaceLinks!==true) throw new Error('请确认替换选区原有的逐句引用。');
  for (const link of links) link.removedAt = now();
  record.replaced = replaced.map(r=>r.id);
  record.links = [];
  for (const op of ops) for (const id of op.refs) {
    const item = materials.find(x=>x.proof.id===id);
    if (!item.view.adopted && (form.adopt!==true || !record.reason.trim())) {
      throw new Error('请勾选本轮新增采用的依据，并记录采用理由。');
    }
    const clip = adoptMaterial(p,item,op.text,record.reason);
    const link = linkPassage(p,{clipId:clip.id,section:anchor.section,start:anchor.start+op.start,quote:op.text});
    link.claimId = record.claimId;
    link.relation = item.proof.relation;
    if (item.proof.data) link.calculation = item.proof.data;
    if (item.proof.caption) link.caption=item.proof.caption;
    record.links.push(link.id);
  }
}

// Must run on Store.project's private clone. A failed check discards the draft,
// all new clip adoptions, links, review invalidation and the decision together.
export function applyDecision(p,work,form,run,materials=[]) {
  const prior=once(p,form);
  if (prior) return prior;
  const record = newRecord(p,work,form,run);
  const unresolved=new Set(linkedPassages(p).filter(l=>l.state!=='current').map(l=>l.id));
  const decisions = p.writingDecisions ??= [];
  if (rejections.includes(form.action)) {
    decisions.push(record);
    addEvent(p,form.action==='reject'?'拒绝写作提案':'暂缓写作提案',record.proposalId,'writing',true);
    return record;
  }
  let base = p.draft, updated = work, edit;
  if (form.action==='restore') {
    if (work.dirty.length) throw new Error('请先保存或撤回当前工作副本中的修改，再恢复历史稿。');
    base = p.draftHistory.find(x=>x.id===form.restoreId);
    if (!base) throw new Error('找不到此项目的历史稿。');
    updated = workingCopy(p,base);
    record.restoredFrom = base.id;
  }
  if (approvals.includes(form.action)) {
    const anchor = resolveAnchor(work,run.plan.anchor);
    const original = work.values[anchor.section];
    const replaced = supersededLinks(p,work,anchor);
    const segments = form.action==='edit'?form.segments:run.proposal.ops.map(({text,refs})=>({text,refs}));
    const patch = validatePatch(segments,materials.map(m=>m.proof));
    const text = original.slice(0,anchor.start)+patch.text+original.slice(anchor.end);
    updated = changeWorking(p,work,{...form,changes:{[anchor.section]:text}});
    edit = { anchor,patch,replaced };
  }
  const {refs,confirmation}=inputChanges(p,base);
  const content=contentFor(updated,refs);
  if (confirmation) {
    if (!same(form.updateInputs,confirmation)) throw new Error('章节绑定的上游产物已变化，请先核对图件与选题后再确认更新。');
    record.updatedInputs=currentInputs(p,'writing').map(({id,checksum})=>({id,checksum}));
  }
  commitDraft(p,content,updated,record);
  if (form.action==='restore') restoreLinks(p,base,record);
  if (edit) {
    acceptLinks(p,record,materials,edit.patch.ops,edit.anchor,edit.replaced,form);
    // Existing conflicts on other sentences remain visible and block export.
    // Never make a second unrelated conflict while fixing a specific one.
    const stale=linkedPassages(p).find(l=>l.state!=='current' && !unresolved.has(l.parent));
    if (stale) throw new Error('这次改动会使另一处逐句引用失效，请选择完整原句后再核对。');
    const conflict = inspectResearchDraft(p).find(issue=>issue.severity==='冲突' && !issue.linkId && issue.section===edit.anchor.section);
    if (conflict) throw new Error(conflict.text);
  }
  decisions.push(record);
  return record;
}
