import { createHash, randomUUID } from 'node:crypto';
import { currentDatasets, currentCards } from './revisions.mjs';
import { stages, sectionNames, sourceNames } from './flow.mjs';

export const newId = prefix => prefix + '-' + randomUUID().replaceAll('-', '').slice(0, 12);
export const now = () => new Date().toISOString();
export const hash = content => createHash('sha256').update(content).digest('hex');
export const clean = (value, max = 12000) => String(value ?? '').trim().slice(0, max);
export const stageIndex = id => stages.findIndex(stage => stage.id === id);

export function requireText(value, label, max = 12000) {
  const result = clean(value, max);
  if (!result) throw new Error('请填写' + label);
  return result;
}

export function addEvent(project, title, detail = '', stage = '', privateEvent = false) {
  project.events.unshift({ id: newId('evt'), at: now(), title, detail, stage, ...(privateEvent ? {private:true} : {}) });
}

export function newProject({ name, route, question, scope, hypothesis, actor, demo = false, guided, learning }) {
  const project = {
    id: newId('project'), name: requireText(name, '项目名', 100), route: route === 'B' ? 'B' : 'A',
    question: clean(question, 500), scope: clean(scope, 1500), hypothesis: clean(hypothesis, 2000),
    actor: clean(actor, 80) || '研究者', demo, createdAt: now(), provider: 'local',
    topicNote: '', t5: '', searchPlan: { queries: '', from: 2018, to: new Date().getFullYear(), rounds: 2, perRound: 8, stopReason: '' },
    searches: [], papers: [], evidence: [], methods: [], links: [], datasets: [],
    protocol: null, plot: null, journal: '', journalGuide: '', draft: null, draftHistory: [],
    comments: [], submission: { status: '本地候选', note: '' }, contributions: [],
    sessions: [], artifacts: [], selected: {}, events: [], claudeHandoffs: [],
  };
  if (learning === 'on' && !demo) project.learning = true;
  if (guided === 'on' && !demo) project.guidedReview = true;
  addEvent(project, demo ? '创建教学样例' : '创建研究项目', '入口 ' + project.route, 'topic');
  return project;
}

export function invalidate(project, stage, detail) {
  const affected = stages.slice(Math.max(0, stageIndex(stage))).filter(item => project.selected[item.id]);
  for (const item of affected) delete project.selected[item.id];
  if (affected.some(item => item.id === 'writing') && project.draft) project.draft.stale = true;
  if (affected.length) addEvent(project, '下游待重算', detail + ' · ' + affected.map(item => item.short).join(' → '), stage);
}

export function selectedArtifact(project, stage) {
  return project.artifacts.find(item => item.id === project.selected[stage]);
}

export function addSession(project, stage, name, parentId = '', inherit = 'none') {
  if (stageIndex(stage) < 0) throw new Error('请选择一个研究阶段');
  const parent = project.sessions.find(session => session.id === parentId);
  const last = parent && project.artifacts.find(item => item.id === parent.artifactIds.at(-1));
  const session = {
    id: newId('agent'), stage, name: requireText(name, '会话名称', 80),
    parentId: parent?.id ?? '', createdAt: now(), artifactIds: [],
    inherited: inherit === 'summary' && last ? { artifactId: last.id, summary: last.body.summary } : null,
    messages: [], status: 'ready',
  };
  project.sessions.push(session);
  addEvent(project, '创建会话', session.name + (session.inherited ? ' · 继承 ' + session.inherited.artifactId : ''), stage);
  return session;
}

export function currentInputs(project, stage) {
  const previous = stages[stageIndex(stage) - 1]?.id;
  const inputs = [previous, ...(stage === 'writing' ? ['topic'] : [])]
    .map(id => selectedArtifact(project, id)).filter(Boolean);
  return inputs.map(item => ({ id: item.id, checksum: item.checksum, stage: item.stage,
    title: item.body.title, summary: item.body.summary, refs: item.body.refs ?? [] }));
}

export function inputsMatch(project, stage, inputs) {
  const selected = currentInputs(project, stage);
  return inputs.length === selected.length && inputs.every((item, index) =>
    item.id === selected[index].id && item.checksum === selected[index].checksum);
}

export function addArtifact(project, session, { body, inputs, provider, module, request, evidenceIds = [] }) {
  const item = {
    id: newId('out'), sessionId: session.id, stage: session.stage, at: now(), provider, module,
    inputs, evidenceIds, body, checksum: hash(JSON.stringify(body)),
  };
  project.artifacts.push(item);
  session.artifactIds.push(item.id);
  session.messages.push({ at: item.at, request, response: body.summary, artifactId: item.id });
  session.status = 'done';
  addEvent(project, '候选已生成', session.name + ' · ' + item.id, session.stage);
  return item;
}

export function adopt(project, id) {
  const artifact = project.artifacts.find(item => item.id === id);
  if (!artifact || !artifact.body.product) throw new Error('此会话输出是建议。先在当前阶段应用建议，再生成阶段成果。');
  if (!inputsMatch(project, artifact.stage, artifact.inputs)) {
    throw new Error('输入版本已变化。请按当前输入重新运行这个会话。');
  }
  if (artifact.basis !== basis(project, artifact.stage)) throw new Error('材料已有更新，请生成当前版本的阶段成果。');
  const previous = project.selected[artifact.stage];
  if (previous === id) return;
  const downstream = stages[stageIndex(artifact.stage) + 1];
  if (downstream) invalidate(project, downstream.id, '交接产物版本更新');
  project.selected[artifact.stage] = id;
  if (artifact.stage === 'writing' && artifact.body.draft) saveDraft(project, artifact.body.draft, id);
  addEvent(project, '选入主流程', artifact.body.title + ' · ' + id, artifact.stage);
}

export function basis(p, stage) {
  const evidence = currentCards(p);
  const datasets = currentDatasets(p);
  const data = {
    topic: [p.route, p.question, p.scope, p.hypothesis, p.t5, p.searchPlan, p.searches, p.papers, evidence, p.topicNote],
    method: [p.methods, p.links, p.protocol, datasets.map(({ id, kind, digest, description }) => ({ id, kind, digest, description }))],
    figure: [p.plot, datasets.map(({ id, digest }) => ({ id, digest }))],
    writing: [p.journal, p.journalGuide, evidence],
    review: [p.draft, p.comments],
    archive: [p.submission, p.comments, p.contributions],
  };
  if (p.guidedReview) {
    data.topic.push(p.evidenceDecisions?.at(-1)?.id ?? '');
    data.archive.push(p.reviewDecisions?.at(-1)?.id ?? '');
  }
  if (p.claims?.length) data.topic.push(p.claims);
  return hash(JSON.stringify(data[stage]));
}

export function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i <= source.length; i++) {
    const char = source[i] ?? '\n';
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char === ',' || char === '\n' || char === '\r') {
      row.push(field);
      field = '';
      closed = false;
      if (char !== ',') {
        if (char === '\r' && source[i + 1] === '\n') i++;
        if (row.length > 1 || row[0].trim()) rows.push(row);
        row = [];
      }
    } else if (closed || char === '"') throw new Error('CSV 引号格式有误。');
    else field += char;
  }
  if (quoted) throw new Error('CSV 存在未闭合的引号。');
  const columns = rows.shift()?.map(column => column.trim());
  if (!columns || columns.length < 2 || columns.length > 100 || columns.some(column => !column) ||
      new Set(columns).size !== columns.length) throw new Error('CSV 需含 2–100 个不重复且非空的列名。');
  if (!rows.length || rows.length > 100000 || rows.some(values => values.length !== columns.length)) {
    throw new Error('CSV 需含 1–100,000 行数据，且每行列数与表头一致。');
  }
  return { columns, rows };
}

export function numericCsvValue(value) {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()) ? Number(value) : NaN;
}

export function profileCsv(raw) {
  const { columns, rows } = parseCsv(raw);
  return { columns, count: rows.length, numeric: columns.filter((_, index) =>
    rows.filter(row => Number.isFinite(numericCsvValue(row[index]))).length >= 2) };
}

export function computeFigure(raw, dataset, plot) {
  const { columns, rows } = parseCsv(raw);
  const xIndex = columns.indexOf(plot.x);
  const yIndex = columns.indexOf(plot.y);
  if (xIndex < 0 || yIndex < 0 || xIndex === yIndex) throw new Error('请从同一 CSV 选两个不同的数值列。');
  const compareIndex = plot.compareY ? columns.indexOf(plot.compareY) : -1;
  if (plot.compareY && (plot.mark !== 'bar' || compareIndex < 0 || compareIndex === xIndex || compareIndex === yIndex)) {
    throw new Error('并列柱状图需另选一个与纵轴同单位的对照列。');
  }
  const points = [];
  for (const [index, row] of rows.entries()) {
    const x = numericCsvValue(row[xIndex]), y = numericCsvValue(row[yIndex]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const point = { row: index + 1, x, y };
    if (compareIndex >= 0) {
      point.compare = numericCsvValue(row[compareIndex]);
      if (!Number.isFinite(point.compare)) continue;
    }
    points.push(point);
    if (plot.mark === 'bar' && points.length > 40) {
      throw new Error('柱状图最多显示 40 组有效值。可改用折线或散点图。');
    }
  }
  if (points.length < 2) throw new Error('所选列至少需要两行有效数值。');
  const stats = points.reduce((acc, point, index) => ({
    min: Math.min(acc.min, point.y), max: Math.max(acc.max, point.y),
    mean: (index / (index + 1)) * acc.mean + point.y / (index + 1),
  }), { min: Infinity, max: -Infinity, mean: 0 });
  if (compareIndex >= 0) {
    const values = points.map(point => point.compare);
    stats.compareMin = Math.min(...values);
    stats.compareMax = Math.max(...values);
    stats.compareMean = values.reduce((mean, value, i) => i / (i + 1) * mean + value / (i + 1), 0);
  }
  const stride = Math.max(1, Math.ceil(points.length / 2500));
  const preview = points.filter((_, i) => i % stride === 0 || i === points.length - 1);
  const source = sourceNames[dataset.kind];
  return { ...plot, dataId: dataset.id, source: dataset.calculation ? '计算推导（输入：' + source + '）' : source,
    calculation: dataset.calculation ?? null, datasetName: dataset.name,
    dataHash: dataset.digest, count: points.length, missing: rows.length - points.length, ...stats, points: preview,
    previewLimited: stride > 1 };
}

export function compatibility(from, to) {
  if (!from.output || !to.input || !from.outputUnit || !to.inputUnit) return '待补输入输出或单位';
  if (from.output.trim().toLowerCase() !== to.input.trim().toLowerCase()) return '变量不一致';
  if (from.outputUnit.trim().toLowerCase() !== to.inputUnit.trim().toLowerCase()) return '单位不一致';
  return '接口一致';
}

export function saveDraft(project, draft, artifactId = '') {
  const previous = project.draft;
  if (previous) project.draftHistory.push(previous);
  const id = newId('draft');
  project.draft = { id, at: now(), artifactId,
    title: clean(draft.title, 300), abstract: clean(draft.abstract, 3000), keywords: clean(draft.keywords, 400),
    conclusion: clean(draft.conclusion, 3000), purpose: clean(draft.purpose, 1200),
    sections: Object.keys(sectionNames).map(key => {
    const section = draft.sections?.find(part => part.key === key);
    return { key, text: clean(section?.text), refs: [...new Set((section?.refs ?? []).map(value => clean(value, 100)))] };
  }), stale: false };
  for (const comment of project.comments ?? []) {
    if (!comment.requiresCheck || !comment.closedAt) continue;
    const text = draft => draft?.sections.find(section => section.key === comment.section)?.text;
    if (text(previous) !== text(project.draft)) {
      delete comment.closedAt;
      addEvent(project,'修订过的章节需复核',comment.id,'review');
    }
  }
  // A citation on an edited statement must be checked again. Keep the old
  // anchor alongside the new draft if the text is missing or ambiguous.
  for (const link of (project.passageLinks ?? []).filter(x => previous && x.draftId === previous.id && !x.removedAt)) {
    const text = project.draft.sections.find(part => part.key === link.section)?.text ?? '';
    const first = text.indexOf(link.quote);
    const unchanged = previous.sections.find(part => part.key === link.section)?.text === text;
    const start = unchanged ? link.start : first >= 0 && text.lastIndexOf(link.quote) === first ? first : -1;
    project.passageLinks.push({ ...link, id: newId('cite'), parent: link.id, draftId: id,
      start, end: start < 0 ? -1 : start + link.quote.length });
  }
}

export function inspectDraft(project, draft = project.draft) {
  if (!draft) return [{ severity: '待补', section: '', text: '先生成一份可编辑稿件。' }];
  const issues = [];
  const figure = selectedArtifact(project, 'figure');
  const known = new Set([...currentCards(project).map(item => item.id), ...currentInputs(project, 'writing').map(item => item.id)]);
  const result = draft.sections.find(part => part.key === 'results');
  if (!figure || !result?.refs.includes(figure?.id)) issues.push({ severity: '待补', section: 'results', text: '结果段需要关联当前图件版本。' });
  if (!project.journal || !project.journalGuide) issues.push({ severity: '待核', section: '', text: '补充目标期刊和作者指南，后续再确认版式。' });
  if (!project.evidence.some(item => item.locator && item.excerpt)) issues.push({ severity: '待核', section: 'introduction', text: '当前没有可回到原文页段的证据卡。' });
  if (draft.stale) issues.push({ severity: '待复验', section: '', text: '上游已更新，存在待复核的稿件。' });
  for (const part of draft.sections) {
    if (!part.text) issues.push({ severity: '待补', section: part.key, text: '本节正文为空。' });
    for (const ref of part.refs) if (!known.has(ref)) issues.push({
      severity: project.guidedReview ? '冲突' : '待核',
      section: part.key, text: '引用 ' + ref + ' 未关联当前证据或运行版本。',
    });
  }
  const figureData = figure?.body.figure;
  if (figureData && figureData.source !== sourceNames.field) {
    const claims = [['abstract', '摘要', draft.abstract], ['results', '结果', result?.text],
      ['conclusion', '结论', draft.conclusion]];
    for (const [section, label, text] of claims) {
      if (/实测(?:结果|数据)?(?:显示|表明|证明|证实)|本文(?:采用|基于)(?:现场)?实测数据/.test(text ?? '')) {
        issues.push({ severity: '冲突', section, text: label + '把' + figureData.source + '结果写成了实测。' });
      }
    }
  }
  if (figureData && (!figureData.xUnit || !figureData.yUnit)) {
    issues.push({ severity: project.guidedReview ? '待补' : '待核', section: 'results',
      text: '核对图件坐标单位。无量纲变量可标明无量纲。' });
  }
  if (figureData?.calculation && !figureData.calculation.evidenceId) {
    issues.push({ severity: '待核', section: 'methods', text: '计算式尚未绑定公式出处的证据卡。' });
  }
  return issues;
}

export { pythonScript } from './series.mjs';
