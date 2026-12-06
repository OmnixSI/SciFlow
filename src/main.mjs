import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { Store, writeAtomic } from './store.mjs';
import { stages, providerNames, sectionNames, sourceNames } from './flow.mjs';
import { addArtifact, addEvent, addSession, adopt, basis, clean, compatibility, currentInputs, invalidate,
  newId, newProject, now, pythonScript, requireText, selectedArtifact } from './domain.mjs';
import { catalog, installSkill, listSkills, skillSource, activeSkill } from './modules.mjs';
import { checkProvider, claudeStatus, codexStatus } from './providers.mjs';
import { nextQuery, normalizeSearch, searchCrossref, evidenceCard } from './research.mjs';
import { claudeHandoffPrompt, importClaudeHandoff, prepareClaudeHandoff, runStage, stageWait } from './workflow.mjs';
import { beamSimulation, datasetFromBytes, demoProject, exportProject, fileBytes, verifyBundle, verifyCalculation } from './files.mjs';
import { calculateColumn } from './csv-calculation.mjs';
import { activeEvidenceDecision, activeReviewDecision, confirmEvidence, recordReviewDecision, recordScreening } from './research-decisions.mjs';

let window, store, keysFile, account = '', claudeAccount = '', job = null, notice = null, lastExport = '';
const mac = process.platform === 'darwin';
const views = new Map([
  ['/ui/index.html', 'text/html'], ['/ui/style.css', 'text/css'],
  ['/ui/bundle.mjs', 'text/javascript'], ['/ui/fonts/HarmonyOS_Sans_SC_Black.ttf', 'font/ttf'],
]);
protocol.registerSchemesAsPrivileged([
  { scheme: 'sciflow', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
if (process.env.SCIFLOW_WORKSPACE_DIR) {
  const workspace = path.resolve(process.env.SCIFLOW_WORKSPACE_DIR);
  fs.mkdirSync(workspace, { recursive: true });
  app.setPath('userData', workspace);
}
const io = {
  fetch: (url, init) => net.fetch(url.toString(), init),
  key: () => fs.existsSync(keysFile) && safeStorage.isEncryptionAvailable()
    ? safeStorage.decryptString(fs.readFileSync(keysFile))
    : process.env.DEEPSEEK_API_KEY || '',
  progress: stage => {
    if (job) job.stage = stage;
    refresh();
  },
};

function projection() {
  return {
    active: store.state.active, project: store.active ?? null, projects: store.state.projects.map(p =>
      ({ id: p.id, name: p.name, demo: p.demo, route: p.route })),
    settings: { model: store.state.settings.model, codex: store.state.settings.codex, account, claudeAccount,
      deepseek: fs.existsSync(keysFile) || !!process.env.DEEPSEEK_API_KEY },
    skills: listSkills(store), job: job ? { text: job.text, stage: job.stage, stopping: job.controller.signal.aborted } : null,
    notice, lastExport, version: app.getVersion(), caseCount: catalog.cases.length,
    waits: store.active ? Object.fromEntries(stages.map(stage => [stage.id, stageWait(store.active, stage.id)])) : {},
    checks: store.active?.guidedReview ? {
      evidence: activeEvidenceDecision(store.active), review: activeReviewDecision(store.active),
    } : null,
  };
}

function refresh() {
  if (window && !window.isDestroyed()) window.webContents.send('sciflow:state', projection());
}

function tell(text, type = 'info') {
  notice = { id: newId('notice'), text, type };
  refresh();
}

function start(text, stage, run) {
  const controller = new AbortController();
  job = { text, stage, controller };
  refresh();
  setImmediate(async () => {
    try { await run(controller.signal); }
    catch (error) {
      tell(controller.signal.aborted ? '已停止，可继续运行未完成阶段。' : clean(error.message, 500), controller.signal.aborted ? 'info' : 'error');
    } finally {
      job = null;
      refresh();
    }
  });
}

function change(mutate) {
  if (!store.active) throw new Error('先创建一个研究项目。');
  return store.project(store.active.id, mutate);
}

function mergeData(project, data) {
  if (project.datasets.some(item => item.digest === data.digest && item.kind === data.kind &&
    JSON.stringify(item.calculation ?? null) === JSON.stringify(data.calculation ?? null))) {
    throw new Error('这一版 CSV 已登记在同一数据类型下。');
  }
  project.datasets.push(data);
  invalidate(project, 'method', '数据版本更新');
  addEvent(project, sourceNames[data.kind] + ' CSV 已登记', data.name + ' · ' + data.count + ' 行', 'method');
}

function contribution(p, stage, text) {
  p.contributions.unshift({ id: newId('note'), stage, text, actor: p.actor, at: now() });
  invalidate(p, 'archive', '参与记录更新');
}

function freezePlan(p, plan) {
  if (!p.methods.length) throw new Error('先登记本研究的方法。');
  if (p.methods.length > 1 && !p.links.length) throw new Error('多方法研究需要说明方法之间的连接。');
  const text = requireText(plan, '验证方案与失败判据', 5000);
  invalidate(p, 'method', '冻结了新方案');
  p.protocol = {
    id: newId('plan'), at: now(), plan: text, links: structuredClone(p.links), methods: structuredClone(p.methods),
    kind: p.datasets.length ? '探索性 · 冻结时已有登记数据' : '预先计划 · 冻结时尚无登记数据',
  };
  addEvent(p, '冻结验证方案', p.protocol.id + ' · ' + p.protocol.kind, 'method');
}

async function retrieveLiterature(id, signal) {
  let count = 0;
  while (true) {
    signal.throwIfAborted();
    const project = store.state.projects.find(p => p.id === id);
    const keyword = nextQuery(project);
    if (!keyword) return count;
    const plan = project.searchPlan;
    const rows = await searchCrossref(io.fetch, keyword, plan, signal);
    count += store.project(id, p => {
      const known = new Set(p.papers.map(paper => paper.doi.toLowerCase()));
      const additions = rows.filter(item => {
        const key = item.doi.toLowerCase();
        if (known.has(key)) return false;
        known.add(key);
        return true;
      });
      p.papers.push(...additions);
      p.searches.push({ query: keyword, titleFocus: plan.titleFocus ?? '', from: plan.from, to: plan.to,
        results: rows.length, added: additions.length, foundDois: rows.map(item => item.doi), at: now() });
      invalidate(p, 'topic', '补充文献检索记录');
      addEvent(p, '完成一轮检索', keyword + ' · 新增 ' + additions.length + ' 条元数据', 'topic');
      return additions.length;
    });
    refresh();
    if (nextQuery(store.active)) await delay(1500, undefined, { signal });
  }
}

async function automatic(id, signal) {
  if (store.active.searchPlan.online && nextQuery(store.active)) await retrieveLiterature(id, signal);
  if (store.active.route === 'B' && store.active.scope && !store.active.question) {
    const candidate = await runStage(store, id, 'topic', { adviceOnly: true,
      request: '从研究范围和已有文献推导一条可证伪候选。' }, io, signal);
    if (candidate.body.question && candidate.body.hypothesis) {
      const reviewer = store.project(id, p => addSession(p, 'topic', 'T4 独立查新', candidate.sessionId, 'summary'));
      const review = await runStage(store, id, 'topic', { sessionId: reviewer.id, adviceOnly: true,
        request: '独立核对上一会话的候选课题。给出近邻、反证和缺口。' }, io, signal);
      store.project(id, p => {
        p.question = candidate.body.question;
        p.hypothesis = candidate.body.hypothesis;
        p.topicNote = 'T3 候选 ' + candidate.id + ' · T4 核查 ' + review.id + '\n' + review.body.summary;
        addEvent(p, '载入查新候选', '后续可修订题面或补记导师意见', 'topic');
      });
    }
  }
  for (const stage of stages) {
    signal.throwIfAborted();
    let p = store.state.projects.find(item => item.id === id);
    if (p.selected[stage.id]) continue;
    if (stage.id === 'method' && p.links.length && !p.protocol) {
      store.project(id, item => freezePlan(item, item.links.map(link => link.reason + '\n' + link.test).join('\n\n')));
      p = store.active;
    }
    const blocker = stageWait(p, stage.id);
    if (blocker) { tell(stage.title + '等待输入。' + blocker); return; }
    const suggested = p.sessions.findLast(session => session.stage === stage.id && session.status === 'ready');
    await runStage(store, id, stage.id, { autoPick: true, sessionId: suggested?.id }, io, signal);
  }
  tell('已运行到归档。可查看采用路径或导出研究包。', 'success');
}

const projectActions = {
  topic(p, form) {
    const question = clean(form.question, 500);
    const scope = clean(form.scope, 1500);
    if (!question && !scope) throw new Error('至少填写研究问题或领域范围。');
    p.question = question;
    p.scope = scope;
    p.hypothesis = clean(form.hypothesis, 1900);
    p.t5 = ['确认题面', '补证', '退回重提'].includes(form.t5) ? form.t5 : '';
    p.topicNote = clean(form.topicNote, 6000);
    invalidate(p, 'topic', '研究范围或论断更新');
    addEvent(p, '更新论断与边界', p.question || p.scope, 'topic');
  },
  searchPlan(p, form) {
    p.searchPlan = { ...normalizeSearch(form), online: form.online === 'on' };
    invalidate(p, 'topic', '检索范围或收口更新');
    addEvent(p, '保存检索范围', 'Crossref · ' + p.searchPlan.from + '–' + p.searchPlan.to, 'topic');
  },
  screen(p, form) {
    const paper = recordScreening(p, form);
    invalidate(p, 'topic', '文献筛选状态变化');
    addEvent(p, '研究者筛选文献', paper.status + ' · ' + paper.title, 'topic');
  },
  enableResearchChecks(p) {
    if (p.guidedReview) return;
    p.guidedReview = true;
    invalidate(p, 'topic', '启用证据筛选与内审判断');
    addEvent(p, '启用研究判断', '证据取舍及内审结论由研究者记录。', 'topic');
  },
  confirmEvidence(p, form) {
    if (!p.guidedReview) throw new Error('请先启用证据筛选与内审判断。');
    const decision = confirmEvidence(p, form);
    invalidate(p, 'topic', '研究者确认本轮证据版本');
    contribution(p, 'topic', '确认证据取舍 ' + decision.id + '。' + decision.criteria + '。' + decision.coverage);
    return decision.id;
  },
  reviewDecision(p, form) {
    if (!p.guidedReview) throw new Error('请先启用证据筛选与内审判断。');
    const decision = recordReviewDecision(p, form);
    invalidate(p, 'archive', '内审判断更新');
    contribution(p, 'review', (decision.approved ? '通过内审 ' : '退回修订 ') + decision.id + '。' + decision.reason);
    return decision.approved;
  },
  method(p, form) {
    const card = { id: newId('method'), title: requireText(form.title, '方法名称', 100) };
    for (const key of ['input', 'output', 'inputUnit', 'outputUnit', 'conditions', 'source']) card[key] = clean(form[key], 1200);
    p.methods.push(card);
    invalidate(p, 'method', '方法卡更新');
    addEvent(p, '新增方法卡', card.title, 'method');
  },
  link(p, form) {
    const from = p.methods.find(item => item.id === form.from);
    const to = p.methods.find(item => item.id === form.to);
    if (!from || !to || from.id === to.id) throw new Error('请选择两张不同的卡片。');
    if (p.links.some(link => link.from === from.id && link.to === to.id)) throw new Error('这条方法连线已存在。');
    const reason = requireText(form.reason, '组合依据', 2000);
    const test = requireText(form.test, '最小验证或否证条件', 2000);
    const condition = compatibility(from, to);
    const exception = condition === '接口一致' ? '' : requireText(form.exception, '单位、变量映射或保留条件', 1500);
    p.links.push({ id: newId('link'), from: from.id, to: to.id, reason, test, condition, exception, actor: p.actor, at: now() });
    p.protocol = null;
    invalidate(p, 'method', '学生调整方法连接');
    contribution(p, 'method', '组合「' + from.title + ' → ' + to.title + '」：' + reason + '。验证：' + test);
    addEvent(p, '研究者连接方法', from.title + ' → ' + to.title, 'method');
  },
  freeze(p, form) {
    freezePlan(p, form.plan);
    contribution(p, 'method', '确定验证方案与失败判据：' + p.protocol.plan);
  },
  simulate(p, form) {
    const data = beamSimulation(store, form);
    mergeData(p, data);
    if (!p.plot) projectActions.plot(p, { dataId: data.id, x: 'position_m', xUnit: 'm',
      y: 'deflection_mm', yUnit: 'mm', mark: 'line' });
  },
  derive(p, form) {
    const input = p.datasets.find(item => item.id === form.dataId);
    if (!input || !input.numeric.includes(form.x)) throw new Error('请选择输入数据和显式横轴。');
    const unit = requireText(form.unit, '结果列单位（无量纲请注明）', 40);
    const evidence = p.evidence.find(item => item.id === form.evidenceId);
    if (form.evidenceId && !evidence) throw new Error('计算式所引用的证据卡已经不存在。');
    const result = calculateColumn(store.getBlob(input.digest).toString('utf8'), form);
    if (result.used.some(column => !input.numeric.includes(column))) throw new Error('计算式引用的列须含有效数值。');
    const { csv, ...details } = result;
    const calculation = { ...details, inputId: input.id, inputDigest: input.digest, inputName: input.name,
      unit, evidenceId: evidence?.id ?? '', assumptions: clean(form.assumptions, 3000) };
    const data = datasetFromBytes(store, input.name.replace(/\.csv$/i, '') + ' · ' + details.column + '.csv',
      Buffer.from(csv, 'utf8'), input.kind, '由 ' + input.name + ' 逐行按记录的表达式计算。');
    data.calculation = calculation;
    const existing = p.datasets.find(item => item.digest === data.digest &&
      JSON.stringify(item.calculation ?? null) === JSON.stringify(calculation));
    if (!existing) mergeData(p, data);
    projectActions.plot(p, { dataId: (existing ?? data).id, x: form.x, xUnit: form.xUnit,
      y: details.column, yUnit: unit, mark: form.mark });
    if (!existing) contribution(p, 'figure', '确认计算式 ' + details.formula + '，输出 ' + details.column + '（' + unit + '）。');
    return (existing ?? data).id;
  },
  plot(p, form) {
    const data = p.datasets.find(item => item.id === form.dataId);
    if (!data || !data.numeric.includes(form.x) || !data.numeric.includes(form.y) || form.x === form.y) {
      throw new Error('请选择两个不同的数值列。');
    }
    p.plot = { dataId: form.dataId, x: form.x, y: form.y, mark: form.mark === 'scatter' ? 'scatter' : 'line',
      xUnit: clean(form.xUnit, 40), yUnit: clean(form.yUnit, 40) };
    invalidate(p, 'figure', '绘图配置修改');
  },
  compare(p, form) {
    const minGroup = Number(form.minGroup);
    if (!Number.isInteger(minGroup) || minGroup < 2 || minGroup > 1000) throw new Error('各组最小样本量须为 2–1000。');
    if (!clean(form.xUnit, 40) || !clean(form.yUnit, 40)) throw new Error('请填写分组列与响应列的单位。');
    projectActions.plot(p, { ...form, mark: 'scatter' });
    p.plot.comparison = { minGroup };
  },
  journal(p, form) {
    p.journal = clean(form.journal, 150);
    p.journalGuide = clean(form.journalGuide, 8000);
    invalidate(p, 'writing', '期刊格式资料更新');
  },
  draft(p, form) {
    const inputs = currentInputs(p, 'writing');
    if (!inputs.some(item => item.stage === 'figure')) throw new Error('先生成当前图件再保存稿件。');
    const sections = Object.keys(sectionNames).map(key => ({
      key, text: clean(form[key], 12000),
      refs: clean(form[key + 'Refs'], 1000).split(/[,，\s]+/).filter(Boolean),
    }));
    const session = addSession(p, 'writing', '研究者稿件修订');
    const artifact = addArtifact(p, session, { body: { title: '研究者修订稿', summary: '研究者更新稿件陈述与引用。',
      product: true, draft: { sections }, refs: inputs.map(item => item.id) }, module: null, inputs, provider: 'human', request: '保存作者稿' });
    artifact.basis = basis(p, 'writing');
    adopt(p, artifact.id);
    contribution(p, 'writing', '修订稿件 ' + p.draft.id);
  },
  comment(p, form) {
    if (!p.draft) throw new Error('先生成稿件。');
    p.comments.push({ id: newId('review'), section: Object.hasOwn(sectionNames, form.section) ? form.section : 'discussion',
      text: requireText(form.text, '导师或审阅意见', 4500), response: '', draftId: p.draft.id, at: now() });
    invalidate(p, 'review', '收到新的内审意见');
  },
  reply(p, form) {
    const item = p.comments.find(comment => comment.id === form.id);
    if (!item) throw new Error('找不到这条意见。');
    item.response = requireText(form.response, '处理内容和依据', 4500);
    item.revisedDraftId = p.draft?.id;
    item.responseAt = now();
    invalidate(p, 'review', '研究者已回应内审');
    contribution(p, 'review', '回复 ' + item.id + '：' + item.response);
  },
  submission(p, form) {
    p.submission = { status: ['本地候选', '待提交', '已提交', '外审返修', '已归档'].includes(form.status) ? form.status : '本地候选',
      note: clean(form.note, 5000), at: now() };
    invalidate(p, 'archive', '更新投稿与返修状态');
  },
  contribution(p, form) { contribution(p, 'archive', requireText(form.text, '研究参与记录', 5000)); },
  session(p, form) {
    return addSession(p, form.stage, form.name, form.parentId, form.inherit).id;
  },
  adopt(p, form) { adopt(p, form.id); },
  applyAdvice(p, form) {
    const advice = p.artifacts.find(item => item.id === form.id && !item.body.product);
    if (!advice) throw new Error('找不到候选建议。');
    if (advice.stage === 'topic' && advice.body.question) {
      p.question = advice.body.question;
      p.hypothesis = advice.body.hypothesis || p.hypothesis;
      p.topicNote = advice.body.summary;
      p.t5 = '';
    } else if (advice.stage === 'method' && advice.body.methods.length) {
      const additions = advice.body.methods.filter(card => !p.methods.some(item => item.title === card.title));
      p.methods.push(...additions.map(card => ({ ...card, id: newId('method') })));
    } else if (advice.stage === 'figure' && advice.body.plot) projectActions.plot(p, advice.body.plot);
    else throw new Error('没有可应用的结构化候选。');
    invalidate(p, advice.stage, '应用会话候选');
    addEvent(p, '应用会话候选', advice.id, advice.stage);
  },
};

async function chooseFile(name, extensions) {
  const choice = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name, extensions }] });
  return choice.filePaths[0];
}

async function chooseDirectory() {
  const choice = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
  return choice.filePaths[0];
}

async function dispatch(action, form) {
  if (action === 'init') return projection();
  if (action === 'catalog') return catalog;
  if (action === 'skillSource') return skillSource(store, form.id);
  if (action === 'checkCalculation') {
    const dataset = store.active?.datasets.find(item => item.id === form.id && item.calculation);
    if (!dataset) throw new Error('找不到当前计算记录。');
    store.getBlob(dataset.digest);
    const valid = verifyCalculation(store.getBlob(dataset.calculation.inputDigest), dataset);
    tell('已复算 ' + valid + ' 行，结果文件 SHA-256 一致。', 'success');
    return valid;
  }
  if (action === 'python') {
    const figure = selectedArtifact(store.active, 'figure')?.body.figure;
    if (!figure) throw new Error('先生成一张图。');
    return pythonScript(figure, figure.dataId + '.csv');
  }
  if (action === 'stop') { job?.controller.abort(); refresh(); return; }
  if (action === 'clearNotice') { notice = null; refresh(); return; }
  if (job) throw new Error('当前有任务正在运行。可查看进度或停止后再修改材料。');
  if (Object.hasOwn(projectActions, action)) {
    const result = change(p => projectActions[action](p, form));
    notice = null;
    return result;
  }
  switch (action) {
    case 'newProject':
    case 'demo':
      return store.update(state => {
        const project = action === 'demo' ? demoProject(store) : newProject(form);
        state.projects.push(project);
        state.active = project.id;
        lastExport = '';
        return project.id;
      });
    case 'switch':
      store.update(state => {
        if (!state.projects.some(item => item.id === form.id)) throw new Error('这个项目不存在。');
        state.active = form.id;
        lastExport = '';
      });
      return;
    case 'evidence': {
      const card = evidenceCard(form);
      if (form.attach) {
        const file = await chooseFile('文献原件', ['pdf', 'txt', 'md']);
        if (!file) return false;
        const extension = path.extname(file).toLowerCase();
        if (!['.pdf', '.txt', '.md'].includes(extension)) throw new Error('请选 PDF、TXT 或 MD。');
        card.attachment = { name: path.basename(file), extension, digest: store.putBlob(fileBytes(file, 30 * 1024 * 1024)) };
      }
      return change(p => {
        if (form.paperId) {
          const paper = p.papers.find(item => item.id === form.paperId);
          if (!paper) throw new Error('要关联的文献已不存在。');
          card.paperId = paper.id;
          card.doi = paper.doi;
        }
        p.evidence.push(card);
        invalidate(p, 'topic', '新增证据卡');
        addEvent(p, '记录原文证据', card.title + ' · ' + card.locator, 'topic');
        return true;
      });
    }
    case 'importCsv': {
      const description = requireText(form.description, '数据来源、仪器或模型与工况', 5000);
      const file = await chooseFile('CSV 数据', ['csv']);
      if (!file) return false;
      const dataset = datasetFromBytes(store, path.basename(file), fileBytes(file, 12 * 1024 * 1024), form.kind, description);
      change(p => mergeData(p, dataset));
      return true;
    }
    case 'viewEvidence': {
      const card = store.active?.evidence.find(item => item.id === form.id);
      if (!card?.attachment) throw new Error('这张证据卡没有附原件。');
      const file = path.join(store.root, 'reading', card.id + card.attachment.extension);
      writeAtomic(file, store.getBlob(card.attachment.digest));
      const openError = await shell.openPath(file);
      if (openError) throw new Error('无法打开此类文件。');
      return;
    }
    case 'openUrl': {
      const url = new URL(form.url);
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('链接协议不受支持。');
      return shell.openExternal(url.href);
    }
    case 'search': {
      if (!store.active || !nextQuery(store.active)) throw new Error('没有待执行的检索词。请检查检索轮数与收口理由。');
      const id = store.active.id;
      return start('检索 Crossref 文献元数据', 'topic', async signal => {
        const count = await retrieveLiterature(id, signal);
        tell('检索结束，新增 ' + count + ' 条元数据。完整原文可登记为证据卡。', 'success');
      });
    }
    case 'auto': {
      if (!store.active) throw new Error('先选择项目。');
      const id = store.active.id;
      return start('自动推进科研流程', '', signal => automatic(id, signal));
    }
    case 'run': {
      if (!store.active) throw new Error('先选择项目。');
      const id = store.active.id;
      const options = { sessionId: form.sessionId, request: form.request,
        adviceOnly: !!form.adviceOnly, autoPick: !!form.autoPick };
      return start(options.adviceOnly ? '正在生成会话建议' : '正在生成阶段成果', form.stage,
        async signal => {
          const item = await runStage(store, id, form.stage, options, io, signal);
          tell((options.adviceOnly ? '建议已保存' : '阶段产物已记录') + ' · ' + item.id, 'success');
        });
    }
    case 'provider':
      return change(p => {
        if (!Object.hasOwn(providerNames, form.provider)) throw new Error('模型连接类型无效。');
        p.provider = form.provider;
        addEvent(p, '项目模型连接更新', providerNames[p.provider]);
      });
    case 'saveModel': {
      const model = clean(form.model, 80);
      if (model && !/^[a-z0-9._-]+$/i.test(model)) throw new Error('DeepSeek 模型名格式有误。');
      const key = clean(form.key, 250);
      if (key) {
        if (!/^[a-zA-Z0-9_-]{12,250}$/.test(key)) throw new Error('API Key 格式有误。');
        if (!safeStorage.isEncryptionAvailable()) throw new Error('系统密钥保护暂不可用，可通过环境变量提供 Key。');
        writeAtomic(keysFile, safeStorage.encryptString(key));
      }
      store.update(state => { state.settings.model = model || 'deepseek-flash'; });
      return;
    }
    case 'chooseCodex': {
      const file = await chooseFile('Codex CLI', process.platform === 'win32' ? ['exe'] : ['*']);
      if (!file) return;
      if (!/^codex(?:\.exe)?$/i.test(path.basename(file))) throw new Error('请选择官方 Codex CLI 可执行文件。');
      store.update(state => { state.settings.codex = file; });
      return;
    }
    case 'checkLogin':
      return start('检测本地 Codex 登录', '', async signal => {
        const status = await codexStatus(store.state.settings, signal);
        account = status.message;
        tell(account, status.ok ? 'success' : 'info');
      });
    case 'checkClaude':
      return start('检测本机 Claude Code 登录', '', async signal => {
        claudeAccount = await claudeStatus(signal);
        tell(claudeAccount);
      });
    case 'checkProvider':
      if (!Object.hasOwn(providerNames, form.provider)) throw new Error('模型连接类型无效。');
      return start('用空白样例测试模型', '', async signal =>
        tell(await checkProvider(form.provider, io.fetch, store.state.settings,
          form.provider === 'deepseek' ? io.key() : '', signal), 'success'));
    case 'prepareClaude': {
      if (!store.active) throw new Error('请先选择研究项目。');
      return prepareClaudeHandoff(store, store.active.id, form.stage, form);
    }
    case 'readClaude':
      return claudeHandoffPrompt(store, store.active, form.id);
    case 'copyClaude':
      clipboard.writeText(claudeHandoffPrompt(store, store.active, form.id));
      tell('任务已复制，可以粘贴到本机 Claude Code。', 'success');
      return;
    case 'importClaude': {
      if (!store.active) throw new Error('请先选择研究项目。');
      const result = importClaudeHandoff(store, store.active.id, form.id, form.response);
      tell('结果已回填当前会话。', 'success');
      return result;
    }
    case 'installSkill': {
      const file = await chooseFile('Agent SKILL.md', ['md']);
      if (!file) return false;
      return installSkill(store, file, form.stage, form.name, form.repo).id;
    }
    case 'activateSkill': {
      const chosen = listSkills(store).find(item => item.id === form.id);
      if (!chosen) throw new Error('找不到已装配的 Skill。');
      store.update(state => {
        state.settings.overrides[chosen.stage] = chosen.id;
        for (const p of state.projects) invalidate(p, chosen.stage, '切换阶段 Skill');
      });
      return activeSkill(store, chosen.stage).id;
    }
    case 'export': {
      const p = store.active;
      if (!p) throw new Error('先选择要导出的项目。');
      const dir = await chooseDirectory();
      if (!dir) return false;
      lastExport = exportProject(store, p, dir, form.image);
      tell('研究包已导出，清单与文件通过 SHA-256 核验。', 'success');
      return true;
    }
    case 'verify': {
      const dir = await chooseDirectory();
      if (!dir) return;
      const count = verifyBundle(dir);
      tell(count + ' 个研究包文件校验通过。', 'success');
      return;
    }
    case 'openExport':
      if (lastExport) await shell.openPath(lastExport);
      return;
    default: throw new Error('找不到这个应用操作。');
  }
}

function openWorkspaceWindow() {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.focus();
    return;
  }
  window = new BrowserWindow({
    width: 1450, height: 940, minWidth: 950, minHeight: 660,
    title: 'SciFlow · 研路', backgroundColor: '#f0f3fa', autoHideMenuBar: true,
    webPreferences: { preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.on('closed', () => { window = null; });
  window.loadURL('sciflow://workspace/ui/index.html');
}

app.whenReady().then(() => {
  const root = app.getPath('userData');
  if (!app.requestSingleInstanceLock({ root })) { app.quit(); return; }
  store = new Store(path.join(root, 'research'));
  keysFile = path.join(root, 'credentials', mac ? 'deepseek.keychain' : 'deepseek.dpapi');
  protocol.handle('sciflow', async request => {
    const location = new URL(request.url);
    const type = views.get(location.pathname);
    if (location.host !== 'workspace' || !type) return new Response(null, { status: 404 });
    const asset = new URL('..' + location.pathname, import.meta.url);
    if (location.pathname === '/ui/index.html') {
      const nonce = randomBytes(18).toString('base64');
      const html = (await fs.promises.readFile(asset, 'utf8')).replace('__STYLE_NONCE__', nonce);
      const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'nonce-" + nonce +
        "'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy } });
    }
    return new Response(await fs.promises.readFile(asset), { headers: { 'Content-Type': type } });
  });
  if (mac) Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
  ]));
  ipcMain.handle('sciflow:action', async (event, action, form = {}) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return { ok: false };
    try {
      const value = await dispatch(action, form);
      refresh();
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: clean(error.message || '操作失败', 600) };
    }
  });
  app.on('second-instance', openWorkspaceWindow);
  if (mac) app.on('activate', openWorkspaceWindow);
  openWorkspaceWindow();
}).catch(error => {
  dialog.showErrorBox('SciFlow 启动失败', clean(error.message, 600));
  app.quit();
});
app.on('before-quit', () => job?.controller.abort());
app.on('window-all-closed', () => { if (!mac) app.quit(); });
