import { currentCards } from './revisions.mjs';
import { linkedPassages } from './clips.mjs';
import { clean, hash, inspectDraft, newId, now, requireText, selectedArtifact } from './domain.mjs';
import { comparisonResultLines } from './group-comparison.mjs';

export const screeningStates = ['待精读', '纳入', '排除', '暂缓'];

function doi(value) {
  return clean(value, 300).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
}

function locatePaper(project, evidence) {
  return project.papers.find(paper => evidence.paperId ? paper.id === evidence.paperId :
    evidence.doi && doi(paper.doi) === doi(evidence.doi));
}

export function usableEvidence(project) {
  return currentCards(project).filter(evidence => {
    if (!project.guidedReview && !evidence.auto) return true;
    if (!evidence.url && !evidence.doi && !evidence.attachment) return false;
    const paper = locatePaper(project, evidence);
    return evidence.paperId || paper ? paper?.status === '纳入' : true;
  });
}

function evidenceVersion(project) {
  return hash(JSON.stringify([
    project.question, project.scope, project.hypothesis, project.searchPlan,
    project.searches, project.papers, currentCards(project),
  ]));
}

export function activeEvidenceDecision(project) {
  const decision = project.evidenceDecisions?.at(-1);
  return decision?.version === evidenceVersion(project) ? decision : null;
}

export function recordScreening(project, form) {
  const paper = project.papers.find(item => item.id === form.id);
  if (!paper) throw new Error('找不到这条文献。');
  if (!screeningStates.includes(form.status)) throw new Error('请选择有效的筛选决定。');
  const reason = project.guidedReview && form.status !== '待精读' ?
    requireText(form.reason, '与研究问题或资料质量相关的判断依据', 1200) : clean(form.reason, 1200);
  const decision = { status: form.status, reason, actor: project.actor, at: now() };
  paper.status = decision.status;
  paper.reason = decision.reason;
  paper.screening ??= [];
  paper.screening.push(decision);
  return paper;
}

export function confirmEvidence(project, form) {
  if (!project.searches.length) throw new Error('先完成至少一轮检索，保留检索式与命中记录。');
  const included = project.papers.filter(item => item.status === '纳入');
  if (!included.length) throw new Error('至少选择一篇可核对原文的文献，记录纳入理由及证据。');
  const eligible = usableEvidence(project);
  for (const paper of included) {
    if (!paper.reason || !eligible.some(evidence => locatePaper(project, evidence)?.id === paper.id)) {
      throw new Error('请补充纳入理由和与 DOI 对应的原文证据：' + paper.title);
    }
  }
  const pending = project.papers.filter(paper => paper.status === '待精读').length;
  if (pending && form.deferPending !== 'on') throw new Error('仍有 ' + pending + ' 条待精读。请逐条决定，或确认留到下一轮。');
  const decision = {
    id: newId('screen'), actor: project.actor, at: now(), version: evidenceVersion(project),
    criteria: requireText(form.criteria, '纳入标准和排除边界', 2500),
    coverage: requireText(form.coverage, '现有证据可支持什么及仍须核验什么', 2500),
    pending, included: included.map(item => item.id), evidenceIds: eligible.map(item => item.id),
    decisions: project.papers.map(item => ({
      id: item.id, doi: item.doi, status: item.status, reason: item.reason ?? '',
    })),
  };
  project.evidenceDecisions ??= [];
  project.evidenceDecisions.push(decision);
  return decision;
}

function reviewVersion(project, review) {
  return hash(JSON.stringify([review.id, review.checksum, project.draft, project.comments,
    activeEvidenceDecision(project)?.id, project.selected.figure]));
}

export function activeReviewDecision(project) {
  const review = selectedArtifact(project, 'review');
  const decision = project.reviewDecisions?.at(-1);
  return review && project.draft && !project.draft.stale && decision?.version === reviewVersion(project, review) ?
    decision : null;
}

export function recordReviewDecision(project, form) {
  const review = selectedArtifact(project, 'review');
  if (!review || !project.draft || project.draft.stale || review.id !== form.reviewId) {
    throw new Error('当前稿件或检查结果已有更新。请重新运行内审。');
  }
  const approved = form.decision === 'approve';
  if (!approved && form.decision !== 'revise') throw new Error('请选择通过或退回修订。');
  const issues = review.body.issues ?? [];
  if (approved && issues.some(issue => ['冲突', '待补', '待复验'].includes(issue.severity))) {
    throw new Error('先修复数据或证据冲突，补齐材料，再重新运行内审。');
  }
  if (approved && project.comments.some(comment => !comment.response || (comment.requiresCheck && !comment.closedAt))) {
    throw new Error('先处理尚未回复的审阅意见。');
  }
  if (approved && form.checked !== 'on') throw new Error('请核对计算记录、方法假设和结论适用范围。');
  const decision = {
    id: newId('quality'), actor: project.actor, at: now(), approved,
    reviewId: review.id, version: reviewVersion(project, review), draftId: project.draft.id,
    figureId: project.selected.figure, evidenceDecision: activeEvidenceDecision(project)?.id ?? '',
    reason: requireText(form.reason, approved ? '通过依据和结论边界' : '退回修改的具体理由', 4000),
    issues: structuredClone(issues),
  };
  project.reviewDecisions ??= [];
  project.reviewDecisions.push(decision);
  return decision;
}

export function inspectResearchDraft(project) {
  const issues = inspectDraft(project);
  for (const link of linkedPassages(project).filter(link => link.state !== 'current')) {
    issues.push({ severity:'冲突', linkId:link.id, section:link.section, text:'逐句依据已变化或撤回，请重新核对或解除关联。' });
  }
  for (const c of project.comments.filter(x=>x.requiresCheck && !x.closedAt)) {
    issues.push({severity:'待补', section:c.section, text:'有返修意见尚未复核关闭。'});
  }
  const figure = selectedArtifact(project, 'figure')?.body.figure;
  if (!project.guidedReview || !project.draft) return issues;
  const eligibleIds = new Set(usableEvidence(project).map(item => item.id));
  const excludedIds = new Set(project.evidence.filter(item => !eligibleIds.has(item.id)).map(item => item.id));
  for (const section of project.draft.sections) {
    if (section.refs.some(ref => excludedIds.has(ref))) {
      issues.push({ severity: '冲突', section: section.key, text: '本段引用未纳入本轮证据的材料。请核对筛选记录。' });
    }
  }
  if (figure?.comparison) {
    const results = project.draft.sections.find(item => item.key === 'results');
    const locked = comparisonResultLines(figure);
    const ratios = text => [...text.matchAll(/高低组中位数之比为\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)/gi)]
      .map(match => Number(match[1]));
    const allowed = ratios(locked.join('\n'));
    if (locked.some(line => !results?.text.includes(line)) || ratios(results?.text ?? '').some(value => !allowed.includes(value))) {
      issues.push({ severity: '冲突', section: 'results', text: '结果段的样本数、组统计或倍率与当前锁定计算记录不一致。请恢复经核验的结果。' });
    }
  }
  const decision = activeEvidenceDecision(project);
  const scope = decision?.auto ? '' : decision?.coverage;
  const discussion = project.draft.sections.find(item => item.key === 'discussion');
  if (scope && !discussion?.text.includes(scope)) {
    issues.push({ severity: '待核', section: 'discussion', text: '已确认的证据边界与当前讨论不同。请检查结论适用范围。' });
  }
  return issues;
}
