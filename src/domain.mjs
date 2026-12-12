import { createHash, randomUUID } from 'node:crypto';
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

export function addEvent(project, title, detail = '', stage = '') {
  project.events.unshift({ id: newId('evt'), at: now(), title, detail, stage });
}

export function newProject({ name, route, question, scope, hypothesis, actor, demo = false, guided }) {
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
  const dependencies = currentInputs(project, artifact.stage);
  if (artifact.inputs.map(item => item.id).join(',') !== dependencies.map(item => item.id).join(',')) {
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
  const data = {
    topic: [p.route, p.question, p.scope, p.hypothesis, p.t5, p.searchPlan, p.searches, p.papers, p.evidence, p.topicNote],
    method: [p.methods, p.links, p.protocol, p.datasets.map(({ id, kind, digest, description }) => ({ id, kind, digest, description }))],
    figure: [p.plot, p.datasets.map(({ id, digest }) => ({ id, digest }))],
    writing: [p.journal, p.journalGuide, p.evidence],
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
  const points = rows.map((row, index) => ({ row: index + 1, x: numericCsvValue(row[xIndex]), y: numericCsvValue(row[yIndex]) }))
    .filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (points.length < 2) throw new Error('所选列至少需要两行有效数值。');
  const stats = points.reduce((acc, point, index) => ({
    min: Math.min(acc.min, point.y), max: Math.max(acc.max, point.y),
    mean: (index / (index + 1)) * acc.mean + point.y / (index + 1),
  }), { min: Infinity, max: -Infinity, mean: 0 });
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
  if (project.draft) project.draftHistory.push(project.draft);
  const id = newId('draft');
  project.draft = { id, at: now(), artifactId, sections: Object.keys(sectionNames).map(key => {
    const section = draft.sections?.find(part => part.key === key);
    return { key, text: clean(section?.text), refs: [...new Set((section?.refs ?? []).map(value => clean(value, 100)))] };
  }), stale: false };
}

export function inspectDraft(project, draft = project.draft) {
  if (!draft) return [{ severity: '待补', section: '', text: '先生成一份可编辑稿件。' }];
  const issues = [];
  const figure = selectedArtifact(project, 'figure');
  const known = new Set([...project.evidence.map(item => item.id), ...currentInputs(project, 'writing').map(item => item.id)]);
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
  if (figureData && figureData.source !== '实测' && /实测显示|实测结果表明|实测数据表明/.test(result?.text ?? '')) {
    issues.push({ severity: '冲突', section: 'results', text: '正文把仿真或教学材料写成了实测。' });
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

export function pythonScript(figure, basename) {
  const input = JSON.stringify(basename);
  const x = JSON.stringify(figure.x), y = JSON.stringify(figure.y);
  const xLabel = JSON.stringify(figure.x + (figure.xUnit ? ' (' + figure.xUnit + ')' : ''));
  const yLabel = JSON.stringify(figure.y + (figure.yUnit ? ' (' + figure.yUnit + ')' : ''));
  return [
    '# SciFlow | ' + figure.source + ' | SHA-256 ' + figure.dataHash,
    'import csv, hashlib, math, re', 'from pathlib import Path', 'import matplotlib.pyplot as plt',
    'from matplotlib import font_manager',
    'available = {f.name for f in font_manager.fontManager.ttflist}',
    'preferred = ["PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans CJK JP", "SimHei"]',
    'plt.rcParams["font.family"] = [name for name in preferred if name in available] + ["DejaVu Sans"]',
    'root = Path(__file__).resolve().parent', 'path = root / "data" / ' + input,
    'if hashlib.sha256(path.read_bytes()).hexdigest() != "' + figure.dataHash + '":',
    '    raise ValueError("CSV checksum mismatch")',
    'def numeric(value):',
    '    value = value.strip()',
    '    if re.fullmatch(r"[+-]?(?:[0-9]+[.]?[0-9]*|[.][0-9]+)(?:[eE][+-]?[0-9]+)?", value):',
    '        return float(value)',
    '    return float("nan")',
    'with path.open(encoding="utf-8-sig", newline="") as handle:',
    '    reader = csv.reader(handle)',
    '    columns = [column.strip() for column in next(reader)]',
    '    xi, yi = columns.index(' + x + '), columns.index(' + y + ')',
    '    pairs = [(numeric(row[xi]), numeric(row[yi])) for row in reader if row]',
    'pairs = [(x, y) for x, y in pairs if math.isfinite(x) and math.isfinite(y)]',
    'x, y = zip(*pairs)', 'fig, ax = plt.subplots(figsize=(8, 4.5), layout="constrained")',
    figure.mark === 'scatter' ? 'ax.scatter(x, y, color="#168169", s=22)' : 'ax.plot(x, y, color="#168169", marker="o", markersize=3)',
    'ax.set(xlabel=' + xLabel + ', ylabel=' + yLabel + ')', 'ax.grid(alpha=0.2)',
    'fig.savefig(root / "figure-reproduced.png", dpi=200)', '',
  ].join('\n');
}
