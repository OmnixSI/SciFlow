import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, net, protocol, safeStorage, shell, Tray } from 'electron';
import fs from 'node:fs';
import { setGlobalProxyFromEnv } from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { applyMaterial, createIsland, usesMaterial } from './desktop-island.mjs';
import { performWork, readWork, researchView } from './workbench.mjs';
import { indexExport } from './library.mjs';
import { freezeStudy } from './learning.mjs';
import { writingCommands } from './writing/commands.mjs';
import { writingDisplay } from './writing/options.mjs';
import { canonicalDraft } from './writing/text.mjs';
import { Store, writeAtomic } from './store.mjs';
import { stages, providerNames, sectionNames, sourceNames } from './flow.mjs';
import { openWritingExample } from './writing-examples.mjs';
import { bundledStudy, openReference } from './bridge-reference.mjs';
import { currentCards, currentDatasets } from './revisions.mjs';
import { addArtifact, addEvent, addSession, adopt, basis, clean, compatibility, currentInputs, hash, invalidate,
  newId, newProject, now, pythonScript, requireText, selectedArtifact } from './domain.mjs';
import { catalog, chooseSkill, installSkill, listSkills, skillSource } from './modules.mjs';
import { paperChecks } from './paper-plan.mjs';
import { figureTools, figureHandoff } from './figure-handoff.mjs';
import { sessionFiles, previewSessionFile, saveSessionFile } from './session-files.mjs';
import { publishReview, reviewFiles } from './paper-export.mjs';
import { localTarget, projectConfig, modelLabel } from './local-model.mjs';
import { checkProvider, claudeStatus, codexStatus } from './providers.mjs';
import { archiveCandidate, auditStage, checkClaims, readBatch, readFolder, trainProject, verifySources } from './auto-research.mjs';
import { registerPapers, screenAutomatically } from './reading.mjs';
import { searchOpenAlex } from './open-literature.mjs';
import { nextQuery, normalizeSearch, searchCrossref, evidenceCard } from './research.mjs';
import { adoptCandidate, claudeHandoffPrompt, importClaudeHandoff, prepareClaudeHandoff, runStage, stageWait } from './workflow.mjs';
import { beamSimulation, datasetFromBytes, demoProject, exportProject, fileBytes, verifyBundle, verifyCalculation } from './files.mjs';
import { calculateColumn } from './csv-calculation.mjs';
import { activeEvidenceDecision, activeReviewDecision, confirmEvidence, recordReviewDecision, recordScreening } from './research-decisions.mjs';
import { associateKnowledge, knowledgeFormats, knowledgeList, readKnowledgeFile, saveKnowledge, setKnowledgeArchived } from './knowledge.mjs';
import { makeSemanticSearch, semanticAvailable } from './semantic.mjs';
import { approveClaimTeam, claimRoles, createClaimPlan, runClaimPlan } from './claim-team.mjs';
import { BoardConnector, boardOrigin } from './board-connector.mjs';
import { appearanceVariables, normalizeAppearance, resolveAppearance, validateAppearance } from './appearance.mjs';

let window, store, semanticSearch, keysFile, boardConnector, account = '', claudeAccount = '', job = null, notice = null, lastExport = '';
let tray, island, writing, mainMaterial='solid';
// File-system access is scoped to one project and one app session.
// Only the native chooser supplies paths. Never serialize them in the project.
const libraryFolders = new Map();
const windows = new Set();
const hiddenWindows = new Set();
const windowViews = new Set(['manuscript', 'overview', 'route', 'library', 'learning', 'innovation', 'conversation', 'knowledge', 'team', 'settings', 'modules', 'webBoard', ...stages.map(stage => stage.id)]);
const mac = process.platform === 'darwin';
const mascotPath = fileURLToPath(new URL('../web/public/sciflow-pigeon.png', import.meta.url));
const views = new Map([
  ['/ui/writing.css','text/css'],
  ['/ui/island.html','text/html'], ['/ui/island.css','text/css'], ['/ui/island.mjs','text/javascript'],
  ['/ui/island-widget.mjs','text/javascript'], ['/ui/glyphs.mjs','text/javascript'], ['/ui/workbench.css','text/css'],
  ['/ui/index.html', 'text/html'], ['/ui/style.css', 'text/css'], ['/ui/atlas.css', 'text/css'],
  ['/web/public/favicon.svg', 'image/svg+xml'], ['/web/public/sciflow-pigeon.png', 'image/png'],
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
// Chromium cancels manual redirects without exposing Location. Use Node for the
// literature reader so that it can validate each hop before issuing a new GET.
if (process.env.HTTPS_PROXY || process.env.https_proxy) setGlobalProxyFromEnv();
const io = {
  fetch: (url, init) => init?.redirect === 'manual' ? fetch(url, init) : net.fetch(url.toString(), init),
  key: async () => fs.existsSync(keysFile) && (await safeStorage.isAsyncEncryptionAvailable())
    ? (await safeStorage.decryptStringAsync(fs.readFileSync(keysFile))).result
    : process.env.DEEPSEEK_API_KEY || '',
  semantic: (...args) => semanticSearch(...args),
  progress: (stage, text) => {
    if (job && text) job.text = text;
    if (job) job.stage = stage;
    refresh();
  },
};

function projection() {
  const link = libraryFolders.get(store.active?.id);
  const waits = store.active ? Object.fromEntries(stages.map(stage => [stage.id, stageWait(store.active, stage.id)])) : {};
  return {
    libraryFolder: link ? { name: path.basename(link.root), matchedOnly: link.matchedOnly, report: link.report,
      error: link.error } : null,
    active: store.state.active, project: store.active ?? null, projects: store.state.projects.map(p =>
      ({ id: p.id, name: p.name, demo: p.demo, route: p.route })),
    settings: { ...writing.config(), model: store.state.settings.model, codex: store.state.settings.codex, account, claudeAccount,
      deepseek: fs.existsSync(keysFile) || !!process.env.DEEPSEEK_API_KEY, researchPath: store.root,
      board: store.state.settings.board || '', threshold: store.state.settings.threshold ?? 60,
      claimPrompts: store.state.settings.claimPrompts ?? {}, appearance: normalizeAppearance(store.state.settings.appearance),
      display: { motion:true, transparent:true, private:false, ...store.state.settings.display,
        ...writingDisplay(store.state.settings.display) } },
    hasReference:bundledStudy(), knowledge: knowledgeList(store.state), semantic: semanticAvailable(),
    skills: listSkills(store), job: job ? { id:job.id, kind:job.kind,text: job.text, stage: job.stage, since:job.since, stopping: job.controller.signal.aborted } : null,
    boardConnector: boardConnector?.view() ?? null,
    island:island?.snapshot(mainMaterial), notice, lastExport, version: app.getVersion(), caseCount: catalog.cases.length,
    waits, research:store.active ? researchView(store.active,waits) : null,
    checks: store.active?.guidedReview ? {
      evidence: activeEvidenceDecision(store.active), review: activeReviewDecision(store.active),
    } : null,
    paperChecks: store.active?.draft ? paperChecks(store.active) : [],
  };
}

function refresh() {
  writing?.reconcile();
  island?.update();
  const state = projection();
  for (const current of windows) {
    if (!current.isDestroyed()) current.webContents.send('sciflow:state', state);
  }
}

function tell(text, type = 'info') {
  notice = { id: newId('notice'), text, type };
  refresh();
}

function start(text, stage, run, kind) {
  const controller = new AbortController();
  job = { id:newId('job'),kind,text, stage, controller, since:Date.now() };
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
  // Import is additive. The selected protocol stays frozen until the new file is used.
  addEvent(project, sourceNames[data.kind] + ' CSV 已登记', data.name + ' · ' + data.count + ' 行', 'method');
}

function contribution(p, stage, text) {
  p.contributions.unshift({ id: newId('note'), stage, text, actor: p.actor, at: now() });
  invalidate(p, 'archive', '参与记录更新');
}

function archiveResearchDecision(p, state, kind, decision, text, boundary, citation) {
  saveKnowledge(state, { title: kind + ' · ' + p.name, text, boundary, citation },
    { kind: 'decision', key: decision.id, projectId: p.id, stage: kind === '证据取舍' ? 'topic' : 'review', artifactId: decision.id });
}

async function retrieveLiterature(id, signal) {
  let count = 0;
  while (true) {
    signal.throwIfAborted();
    const project = store.state.projects.find(p => p.id === id);
    const keyword = nextQuery(project);
    if (!keyword) return count;
    const plan = project.searchPlan;
    const search = plan.open ? searchOpenAlex : searchCrossref;
    const rows = await search(io.fetch, keyword, plan, signal);
    count += store.project(id, p => registerPapers(p, rows, keyword, plan));
    refresh();
    if (nextQuery(store.active)) await delay(1500, undefined, { signal });
  }
}

async function scanFolder(id, signal, screen = !!store.active.autoScreen) {
  const link = libraryFolders.get(id);
  if (!link) return 0;
  link.error = '';
  link.report = null;
  io.progress('topic', '检查已关联的 PDF 目录');
  try {
    link.report = await readFolder(store, id, link.root, { matchedOnly: link.matchedOnly, screen }, io, signal);
    return link.report.learned;
  } catch (error) {
    signal.throwIfAborted();
    link.error = error.code ? '无法读取目录，请检查权限或重新关联。' : clean(error.message, 220);
    return 0;
  }
}

async function automatic(id, signal, alreadyScanned = false) {
  if (store.active.searchPlan.online && nextQuery(store.active)) {
    try { await retrieveLiterature(id, signal); }
    catch (error) {
      signal.throwIfAborted();
      if (!store.active.papers.length) throw error;
      store.project(id, p => addEvent(p, '检索未完成，沿用已有题录', clean(error.message, 300), 'topic'));
    }
  }
  if (!alreadyScanned) await scanFolder(id, signal);
  if (store.active.readOnline || store.active.searchPlan.read) {
    await readBatch(store, id, { fresh: true, screen: !!store.active.autoScreen }, io, signal);
  }
  if (store.active.route === 'B' && store.active.scope && !store.active.question) {
    const candidate = await runStage(store, id, 'topic', { adviceOnly: true,
      request: '从研究范围和已有文献推导一条可证伪候选。' }, io, signal);
    if (store.active.learning) { tell('已生成选题建议。请本人核对候选方向，再进入查新。'); return; }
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
  if (store.active.autoScreen) {
    store.project(id, screenAutomatically);
    if (activeEvidenceDecision(store.active)?.auto && store.active.hypothesis) {
      io.progress('topic', '检查课题、证据和反例');
      await checkClaims(store, id, signal);
    }
  }
  const audit = activeEvidenceDecision(store.active)?.auto;
  async function check(stage) {
    try { await auditStage(store, id, stage, io.semantic, signal); }
    catch (error) {
      store.project(id, p => {
        invalidate(p, stage, '本轮自动核验未完成');
        addEvent(p, '自动核验未完成', clean(error.message, 250), stage);
      });
      throw error;
    }
  }
  for (const stage of stages) {
    signal.throwIfAborted();
    let p = store.state.projects.find(item => item.id === id);
    if (p.selected[stage.id]) {
      if (audit) await check(stage.id);
      continue;
    }
    io.progress(stage.id, '自动推进 · ' + stage.title);
    if (stage.id === 'archive' && audit && !p.learning) {
      verifySources(store, p);
      store.project(id, archiveCandidate);
      p = store.active;
    }
    if (stage.id === 'method' && !p.learning && p.links.length && !p.protocol) {
      store.project(id, item => freezeStudy(item, { plan: item.links.map(link => link.reason + '\n' + link.test).join('\n\n') }));
      p = store.active;
    }
    const blocker = stageWait(p, stage.id);
    if (blocker) { tell(stage.title + '等待输入。' + blocker); return; }
    const suggested = p.sessions.findLast(session => session.stage === stage.id && session.status === 'ready');
    await runStage(store, id, stage.id, { autoPick: true, sessionId: suggested?.id }, io, signal);
    if (audit) await check(stage.id);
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
    p.searchPlan = { ...normalizeSearch(form), online: form.online === 'on', open: form.open === 'on', read: form.read === 'on' };
    p.autoScreen = form.screen === 'on';
    p.readOnline = false;
    p.machineArchive = form.machineArchive === 'on';
    invalidate(p, 'topic', '检索范围或收口更新');
    addEvent(p, '保存检索范围', (p.searchPlan.open ? '开放检索' : 'Crossref') + ' · ' + p.searchPlan.from + '–' + p.searchPlan.to, 'topic');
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
  confirmEvidence(p, form, state) {
    if (!p.guidedReview) throw new Error('请先启用证据筛选与内审判断。');
    const decision = confirmEvidence(p, form);
    invalidate(p, 'topic', '研究者确认本轮证据版本');
    contribution(p, 'topic', '确认证据取舍 ' + decision.id + '。' + decision.criteria + '。' + decision.coverage);
    const citations = p.evidence.map(card => card.title + ' · ' + card.locator).join('\n');
    archiveResearchDecision(p, state, '证据取舍', decision, decision.criteria + '\n' + decision.coverage,
      decision.coverage, citations);
    return decision.id;
  },
  reviewDecision(p, form, state) {
    if (!p.guidedReview) throw new Error('请先启用证据筛选与内审判断。');
    const decision = recordReviewDecision(p, form);
    invalidate(p, 'archive', '内审判断更新');
    contribution(p, 'review', (decision.approved ? '通过内审 ' : '退回修订 ') + decision.id + '。' + decision.reason);
    archiveResearchDecision(p, state, '内审判断', decision, decision.reason, '绑定当前稿件及内审产物版本',
      [p.draft?.id, decision.id].filter(Boolean).join(' · '));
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
    if (p.protocol) (p.protocolHistory ??= []).push(p.protocol);
    p.protocol = null;
    invalidate(p, 'method', '学生调整方法连接');
    contribution(p, 'method', '组合「' + from.title + ' → ' + to.title + '」：' + reason + '。验证：' + test);
    addEvent(p, '研究者连接方法', from.title + ' → ' + to.title, 'method');
  },
  freeze(p, form) {
    freezeStudy(p, form);
    contribution(p, 'method', '确定验证方案与失败判据：' + p.protocol.plan);
  },
  simulate(p, form) {
    const data = beamSimulation(store, form);
    mergeData(p, data);
    if (!p.plot) projectActions.plot(p, { dataId: data.id, x: 'position_m', xUnit: 'm',
      y: 'deflection_mm', yUnit: 'mm', mark: 'line' });
  },
  derive(p, form) {
    const input = currentDatasets(p).find(item => item.id === form.dataId);
    if (!input || !input.numeric.includes(form.x)) throw new Error('请选择输入数据和显式横轴。');
    const unit = requireText(form.unit, '结果列单位（无量纲请注明）', 40);
    const evidence = currentCards(p).find(item => item.id === form.evidenceId);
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
    const data = currentDatasets(p).find(item => item.id === form.dataId);
    if (!data || !data.numeric.includes(form.x) || !data.numeric.includes(form.y) || form.x === form.y) {
      throw new Error('请选择两个不同的数值列。');
    }
    const mark = ['scatter', 'bar'].includes(form.mark) ? form.mark : 'line';
    const compareY = mark === 'bar' ? form.compareY : '';
    if (compareY && (!data.numeric.includes(compareY) || [form.x, form.y].includes(compareY) || !clean(form.yUnit))) {
      throw new Error('对照列须与横纵轴不同，请确认两组数据同量纲并填写纵轴单位。');
    }
    p.plot = { dataId: form.dataId, x: form.x, y: form.y, mark, ...(compareY ? { compareY } : {}),
      xUnit: clean(form.xUnit, 40), yUnit: clean(form.yUnit, 40) };
    const refs = selectedArtifact(p, 'method')?.body.datasetRefs;
    const newInput = refs && !refs.some(x => x.id === data.id && x.digest === data.digest);
    invalidate(p, newInput ? 'method' : 'figure', newInput ? '采用了新数据，请更新方法交接' : '绘图配置修改');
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
      key, text: form[key],
      refs: clean(form[key + 'Refs'], 1000).split(/[,，\s]+/).filter(Boolean),
    }));
    const session = addSession(p, 'writing', '研究者稿件修订');
    const draft = canonicalDraft({ ...form, sections });
    const artifact = addArtifact(p, session, { body: { title: '研究者修订稿', summary: draft.abstract || '研究者更新稿件陈述与引用。',
      product: true, draft, refs: inputs.map(item => item.id) }, module: null, inputs, provider: 'human', request: '保存作者稿' });
    artifact.basis = basis(p, 'writing');
    adopt(p, artifact.id);
    contribution(p, 'writing', '修订稿件 ' + p.draft.id);
  },
  comment(p, form) {
    if (!p.draft) throw new Error('先生成稿件。');
    p.comments.push({ id: newId('review'), section: Object.hasOwn(sectionNames, form.section) ? form.section : 'discussion',
      text: requireText(form.text, '导师或审阅意见', 4500), response: '', requiresCheck:true, draftId: p.draft.id, at: now() });
    invalidate(p, 'review', '收到新的内审意见');
  },
  reply(p, form) {
    const item = p.comments.find(comment => comment.id === form.id);
    if (!item) throw new Error('找不到这条意见。');
    if (item.response) (item.history ??= []).push({ at:now(), actor:p.actor, response:item.response, draftId:item.revisedDraftId });
    delete item.closedAt;
    item.requiresCheck = true;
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
  adopt(p, form) { adoptCandidate(store, p, form.id); },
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

async function chooseFile(name, extensions, owner = window) {
  const choice = await dialog.showOpenDialog(owner, { properties: ['openFile'], filters: [{ name, extensions }] });
  return choice.filePaths[0];
}

async function chooseDirectory(owner = window) {
  const choice = await dialog.showOpenDialog(owner, { properties: ['openDirectory', 'createDirectory'] });
  return choice.filePaths[0];
}

async function dispatch(action, form, owner) {
  if (action === 'init') return projection();
  if (['run', 'session', 'prepareClaude', 'importClaude'].includes(action) &&
      form.projectId && form.projectId !== store.active?.id) {
    throw new Error('当前项目已切换，请回到原项目再提交任务。');
  }
  if (action === 'island') return island.command(form.op,form.value);
  if (action === 'writing') return writing.command(form);
  if (action === 'researchRead') return readWork(store,form);
  if (action === 'listSessionFiles') {
    const p = store.active;
    if (!p?.sessions.some(s => s.id === form.sessionId)) return [];
    return p.artifacts.filter(a => a.sessionId === form.sessionId).map(a => [a.id, sessionFiles(p, a)]);
  }
  if (action === 'previewSessionFile') return previewSessionFile(store, form.artifactId, form.fileId);
  if (action === 'downloadSessionFile') return saveSessionFile(store, form.artifactId, form.fileId, async file => {
    const target = await dialog.showSaveDialog(owner, { title: '保存附件', defaultPath: file.name,
      filters: [{ name: file.label || '附件', extensions: [file.extension.slice(1)] }] });
    return target.canceled ? null : target.filePath;
  });
  if (action === 'saveAppearance') {
    const appearance = validateAppearance(form);
    store.update(state => {
      state.settings.appearance = appearance;
      if (form.display) state.settings.display = { ...writingDisplay(form.display), motion:form.display.motion !== false,
        transparent:form.display.transparent !== false, private:form.display.private === true };
    });
    const palette = resolveAppearance(appearance);
    for (const current of windows) if (!current.isDestroyed()) {
      current.setBackgroundColor(usesMaterial() && store.state.settings.display?.transparent!==false ? '#00000000' : palette.wash);
    }
    return;
  }
  if (action === 'windowControl') {
    switch (form.id) {
      case 'close': return owner.close();
      case 'minimize': return owner.minimize();
      case 'hide': return hideWorkspaceWindow(owner);
      default: throw new Error('找不到这个窗口操作。');
    }
  }
  if (action === 'catalog') return { ...catalog, figureTools };
  if (action === 'figureHandoff') {
    if (!store.active) throw new Error('先选择研究项目。');
    const text = figureHandoff(store.active, form.id);
    if (form.copy) clipboard.writeText(text);
    return text;
  }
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
  if (action === 'openWindow') {
    if (!windowViews.has(form.view)) throw new Error('窗口入口不存在。');
    openWorkspaceWindow(form.view, true);
    return;
  }
  if (action === 'connectWebBoard') {
    const providers = ['local'];
    if (form.allowCodex === 'on') {
      const status = await codexStatus(store.state.settings, AbortSignal.timeout(15000));
      if (!status.ok) throw new Error(status.message);
      providers.push('codex');
    }
    if (form.allowDeepSeek === 'on') {
      if (!(await io.key())) throw new Error('请先在模型连接里保存 DeepSeek Key。');
      providers.push('deepseek');
    }
    return boardConnector.pair({ ...form, providers, allowResults: form.allowResults === 'on',
      knowledgeIds: Object.keys(form).filter(k => k.startsWith('board-ref-') && form[k] === 'on').map(k => k.slice(10)) });
  }
  if (action === 'pauseWebBoard') return boardConnector.pause(form.paused === true);
  if (action === 'disconnectWebBoard') return boardConnector.disconnect();
  if (action === 'webBoardRun') return boardConnector.readRun(form.id);
  if (action === 'webBoardRunsFolder') return shell.openPath(boardConnector.runs);
  if (action === 'openConnectedBoard') {
    const url = boardConnector.view().connection?.origin;
    if (!url) throw new Error('请先连接网页看板。');
    return shell.openExternal(boardOrigin(url));
  }
  if (action === 'knowledgeEntry') return getKnowledge(form.id);
  if (action === 'associateKnowledge') {
    const entries = structuredClone(store.state.knowledge ?? []);
    return associateKnowledge(entries, { threshold: store.state.settings.threshold, ...form },
      async (question, items) => {
        try { return await semanticSearch(question, items); }
        catch { return null; }
      });
  }
  if (job || writing.locked()) throw new Error('当前有任务正在运行。可查看进度或停止后再修改材料。');
  if (action === 'research') return performWork(store,form,{
    busy:() => !!job, start, io,
    async choose(extensions,multiple) {
      const choice = await dialog.showOpenDialog(owner, { properties:multiple ? ['openFile','multiSelections'] : ['openFile'],
        filters:[{name:'项目成果',extensions}] });
      return choice.canceled ? [] : choice.filePaths;
    },
    async save(file,guard) {
      const choice = await dialog.showSaveDialog(owner, { title:'另存为',defaultPath:path.basename(file.name) });
      if (choice.canceled) return false;
      guard();
      writeAtomic(choice.filePath,file.bytes);
      return true;
    },
  });
  if (Object.hasOwn(projectActions, action)) {
    const result = change((p, state) => projectActions[action](p, form, state));
    notice = null;
    return result;
  }
  switch (action) {
    case 'saveKnowledge':
      return store.update(state => saveKnowledge(state, form));
    case 'archiveKnowledge':
      return store.update(state => setKnowledgeArchived(state, form.id, form.archived === true));
    case 'importKnowledge':
      return importKnowledge(owner);
    case 'openKnowledgeFile': {
      const item = getKnowledge(form.id);
      if (item.origin !== 'file' || !knowledgeFormats.includes(item.source.extension)) throw new Error('该条目是工作记录。');
      const original = path.join(store.root, 'reading', item.id + '.' + item.source.extension);
      writeAtomic(original, store.getBlob(item.source.digest));
      if (await shell.openPath(original)) throw new Error('系统无法打开此文件类型。');
      return;
    }
    case 'saveWorkspaceSettings':
      return store.update(state => {
        state.settings.board = form.board ? boardUrl(form.board) : '';
        const min = Number(form.threshold);
        if (!Number.isInteger(min) || min < 0 || min > 100) throw new Error('联想的最低分数为 0–100 的整数。');
        state.settings.threshold = min;
      });
    case 'openBoard':
      if (!store.state.settings.board) throw new Error('请先在模型连接中保存团队看板地址。');
      return shell.openExternal(boardUrl(store.state.settings.board));
    case 'openLocalLibrary':
      return shell.openPath(store.root);
    case 'saveClaimPrompt':
      if (!Object.hasOwn(claimRoles, form.role)) throw new Error('角色无效。');
      return store.update(state => { (state.settings.claimPrompts ??= {})[form.role] = clean(form.prompt, 1800); });
    case 'planClaimTeam':
      return change((p, state) => {
        const plan = createClaimPlan(p, state, form);
        (p.claimTeams ??= []).unshift(plan);
        return plan.id;
      });
    case 'runClaimTeam': {
      const project = store.active;
      const plan = project?.claimTeams?.find(team => team.id === form.id);
      if (!plan || plan.status !== 'planned') throw new Error('请先准备新的讨论。');
      if (plan.basis !== basis(project, 'topic')) throw new Error('课题资料有更新，请重新准备讨论。');
      const provider = form.provider === 'project' ? project.provider : form.provider === 'local' ? 'local' : '';
      if (!provider) throw new Error('请选择执行方式。');
      if (provider !== 'local' && form.allow !== 'on') throw new Error('请确认将题面和选定摘录发送给当前模型。');
      return start('S2 命题协作', 'topic', async signal => {
        await runClaimPlan(plan, { provider, config: projectConfig(project,store.state.settings), fetch: io.fetch,
          key: provider === 'deepseek' ? await io.key() : '', signal,
          commit: updated => {
            store.project(project.id, p => { p.claimTeams[p.claimTeams.findIndex(item => item.id === plan.id)] = updated; });
            refresh();
          } });
        tell('S2 交接已完成，可记录研究者的取舍。', 'success');
      });
    }
    case 'approveClaimTeam':
      return change((p, state) => {
        const run = p.claimTeams?.find(team => team.id === form.id);
        if (!run) throw new Error('找不到本轮讨论。');
        if (run.decision) return run.decision;
        return approveClaimTeam(p, state, run, form);
      });
    case 'exportClaims': {
      const claims = store.active?.claims;
      if (!claims?.length) throw new Error('请先提交科研判断。');
      const result = await dialog.showSaveDialog(owner, { defaultPath: 'claims.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (result.canceled || !result.filePath) return;
      const body = JSON.stringify({ schema: 1, claims }, null, 2);
      writeAtomic(result.filePath, body);
      tell('已导出 claims.json · SHA-256 ' + hash(body).slice(0, 16), 'success');
      return;
    }
    case 'writingExample': {
      if (!writing.config().writing.enabled) throw new Error('请先启用写作工作区。');
      const id=await openWritingExample(store,form.kind);
      lastExport='';
      return id;
    }
    case 'reference': {
      const id=await openReference(store);
      lastExport='';
      return id;
    }
    case 'saveReference': {
      const ref=store.active?.reference;
      if (!ref || form.projectId!==store.active?.id) throw new Error('请先打开原题参考项目。');
      const target=await dialog.showSaveDialog(owner,{defaultPath:'简支梁动力系数-参考与复算.zip',filters:[{name:'ZIP',extensions:['zip']}]});
      if (!target.canceled) writeAtomic(target.filePath,store.getBlob(ref.digest));
      return !target.canceled;
    }
    case 'trainStudy': {
      const project = trainProject(store, form);
      store.update(state => { state.projects.push(project); state.active = project.id; });
      lastExport = '';
      if (project.readOnline) start('读取铁路桥主题文献', 'topic', signal => automatic(project.id, signal));
      return project.id;
    }
    case 'unlinkFolder':
      libraryFolders.delete(store.active?.id);
      return tell('已解除关联。已保存的证据与知识条目不受影响。');
    case 'linkFolder':
    case 'syncFolder': {
      const id = store.active?.id;
      if (!id) throw new Error('请先选择项目。');
      if (action === 'linkFolder') {
        const root = await chooseDirectory(owner);
        if (!root) return;
        if (job || id !== store.active?.id) throw new Error('项目已切换或正在运行，请重试。');
        libraryFolders.set(id, { root, matchedOnly: form.matchedOnly === 'on' });
      }
      const link = libraryFolders.get(id);
      if (!link) throw new Error('请先关联 PDF 目录。');
      return start('核对本地文献', 'topic', async signal => {
        const screen = form.screen === 'on';
        const added = await scanFolder(id, signal, screen);
        if (link.error) return tell(link.error, 'error');
        store.project(id, (p, state) => {
          p.autoScreen = screen;
          if (screen) screenAutomatically(p, state);
        });
        if (form.resume === 'on' && (added || !store.active.selected.topic)) return automatic(id, signal, true);
        tell('目录核验完成 · 新增 ' + added + ' 张卡，未匹配 ' + link.report.unmatched + '，失败 ' + link.report.failed + '。', 'success');
      });
    }
    case 'readBatch': {
      const project = store.active;
      if (!project) throw new Error('请先选择项目。');
      const options = { screen: form.screen === 'on', library: form.library === 'on', entryId: form.entryId, paperId: form.paperId };
      if (form.files === 'on') {
        const result = await dialog.showOpenDialog(owner, { title: '批量精读本地文献', properties: ['openFile', 'multiSelections'],
          filters: [{ name: '文献与记录', extensions: knowledgeFormats }] });
        if (result.canceled || !result.filePaths.length) return;
        options.files = result.filePaths;
      }
      if (job || project.id !== store.active?.id) throw new Error('项目已切换或正在运行，请重试。');
      return start('读取与回查原文', 'topic', async signal => {
        const scan = !options.files && !options.library && !options.paperId;
        const local = scan ? await scanFolder(project.id, signal, options.screen) : 0;
        const result = await readBatch(store, project.id, options, io, signal);
        result.learned += local;
        store.project(project.id, (p, state) => {
          p.autoScreen = options.screen;
          if (options.screen) screenAutomatically(p, state);
        });
        if (form.resume === 'on' && result.learned) return automatic(project.id, signal, scan);
        tell('阅读完成 · 新增 ' + result.learned + ' 张可追溯证据卡。', 'success');
      });
    }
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
        const file = await chooseFile('文献原件', ['pdf', 'txt', 'md'], owner);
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
        if (p.guidedReview) invalidate(p, 'topic', '证据池变更，请重新确认筛选范围');
        addEvent(p, '记录原文证据', card.title + ' · ' + card.locator, 'topic');
        return true;
      });
    }
    case 'importCsv': {
      const description = requireText(form.description, '数据来源、仪器或模型与工况', 5000);
      const file = await chooseFile('CSV 数据', ['csv'], owner);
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
      return start('检索文献', 'topic', async signal => {
        const count = await retrieveLiterature(id, signal);
        if (store.active.searchPlan.read) {
          const local = await scanFolder(id, signal);
          const result = await readBatch(store, id, { fresh: true, screen: !!store.active.autoScreen }, io, signal);
          if (store.active.autoScreen) store.project(id, screenAutomatically);
          tell('新增 ' + count + ' 条题录，生成 ' + (local + result.learned) + ' 张证据卡。', 'success');
        } else tell('新增 ' + count + ' 条题录。可继续批量阅读。', 'success');
      },'search');
    }
    case 'auto': {
      if (!store.active) throw new Error('先选择项目。');
      const id = store.active.id;
      return start('自动推进科研流程', '', signal => automatic(id, signal),'route');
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
    case 'pairModel': {
      const projectId = store.active?.id;
      if (!projectId || form.projectId !== projectId || form.authorized !== 'on') {
        throw new Error('请在当前项目确认要连接的本机服务。');
      }
      const inference = localTarget(form);
      return start('用空白样例测试本机模型','',async signal => {
        const notice = await checkProvider('loopback',io.fetch,{inference},'',signal);
        signal.throwIfAborted();
        if (projectId !== store.active?.id) throw new Error('项目已切换，请重新连接。');
        change(p => {
          p.provider = 'loopback';
          p.inference = inference;
          addEvent(p,'项目模型连接更新',modelLabel(p,store.state.settings));
        });
        tell(notice,'success');
      });
    }
    case 'provider':
      if (form.provider === 'loopback') throw new Error('请先测试并确认本机模型。');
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
        if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('系统密钥保护暂不可用，可通过环境变量提供 Key。');
        writeAtomic(keysFile, await safeStorage.encryptStringAsync(key));
      }
      store.update(state => { state.settings.model = model || 'deepseek-flash'; });
      return;
    }
    case 'chooseCodex': {
      const file = await chooseFile('Codex CLI', process.platform === 'win32' ? ['exe'] : ['*'], owner);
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
        tell(await checkProvider(form.provider, io.fetch,
          form.provider === 'loopback' ? {inference:localTarget(store.active?.inference)} : store.state.settings,
          form.provider === 'deepseek' ? await io.key() : '', signal), 'success'));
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
      const file = await chooseFile('Agent SKILL.md', ['md'], owner);
      if (!file) return false;
      return installSkill(store, file, form.stage, form.name, form.repo).id;
    }
    case 'activateSkill': return chooseSkill(store, form.id, 'primary');
    case 'supplementSkill': return chooseSkill(store, form.id, 'supplement');
    case 'exportReview': {
      const p = store.active;
      if (!p?.draft || p.draft.id !== form.draftId) throw new Error('稿件已更新，请核对当前版本。');
      const dir = await chooseDirectory(owner);
      if (!dir) return false;
      verifySources(store, p);
      const files = await reviewFiles(store, p, form.image);
      if (store.active!==p || p.draft.stale || job) {
        throw new Error('稿件或上游版本已变化，请重新导出。');
      }
      lastExport = publishReview(dir, files);
      indexExport(store,p.id,lastExport,files);
      tell('已生成 Word 审阅稿、汇报幻灯片和复核材料。', 'success');
      return true;
    }
    case 'export': {
      const p = store.active;
      if (!p) throw new Error('先选择要导出的项目。');
      const dir = await chooseDirectory(owner);
      if (!dir) return false;
      verifySources(store, p);
      if (p !== store.active || job) throw new Error('项目已变化，请重新核对研究包。');
      lastExport = exportProject(store, p, dir, form.image);
      indexExport(store,p.id,lastExport);
      tell('研究包已导出，清单与文件通过 SHA-256 核验。', 'success');
      return true;
    }
    case 'verify': {
      const dir = await chooseDirectory(owner);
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

function getKnowledge(id) {
  const item = store.state.knowledge?.find(entry => entry.id === id);
  if (!item) throw new Error('找不到这个本地知识条目。');
  return item;
}

async function importKnowledge(owner) {
  const file = await chooseFile('选择本地科研材料', knowledgeFormats, owner);
  if (!file) return null;
  const bytes = fileBytes(file, 35 * 1024 * 1024);
  const name = path.basename(file), extension = path.extname(file).slice(1).toLowerCase();
  if (!knowledgeFormats.includes(extension)) throw new Error('请选择支持的科研文件类型。');
  let text;
  try { text = await readKnowledgeFile(name, bytes); }
  catch (error) {
    if (extension !== 'pdf') throw error;
    text = '已保留 PDF 原件。请补录研究摘要与页码。' + clean(error.message, 180);
  }
  const digest = store.putBlob(bytes);
  return store.update(state => saveKnowledge(state, { title: name, citation: name, text },
    { kind: 'file', key: 'file:' + digest, extension, name, digest }));
}

function boardUrl(value) {
  const url = new URL(clean(value, 1000));
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) {
    throw new Error('请选择 HTTPS 看板地址或本机 HTTP 地址。');
  }
  return url.href;
}

function forgetHiddenWindow(current) {
  hiddenWindows.delete(current);
  if (hiddenWindows.size === 0 && tray) {
    tray.destroy();
    tray = undefined;
  }
}

function showWorkspaceWindow(current) {
  forgetHiddenWindow(current);
  if (current.isMinimized()) current.restore();
  if (!current.isVisible()) current.show();
  current.focus();
}

function restoreWorkspace() {
  const current = [...hiddenWindows].at(-1);
  if (current) showWorkspaceWindow(current);
  else openWorkspaceWindow();
}

function hideWorkspaceWindow(current) {
  if (!tray) {
    const icon = nativeImage.createFromPath(mascotPath).resize({ width: 24, height: 24 });
    tray = new Tray(icon);
    tray.setToolTip('SciFlow · 恢复隐藏窗口');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示 SciFlow', click: restoreWorkspace },
      { label: '退出 SciFlow', click: () => app.quit() },
    ]));
    tray.on('click', restoreWorkspace);
  }
  hiddenWindows.add(current);
  current.hide();
}

function openWorkspaceWindow(view = 'conversation', separate = false) {
  if (!separate && window && !window.isDestroyed()) return showWorkspaceWindow(window);
  const current = new BrowserWindow({
    width: 1450, height: 940, minWidth: 720, minHeight: 560,
    title: 'SciFlow · 研路', icon: mascotPath, frame: false, roundedCorners: true, show: false,
    transparent: mac, backgroundColor: usesMaterial() && store.state.settings.display?.transparent!==false ?
      '#00000000' : resolveAppearance(store.state.settings.appearance).wash, autoHideMenuBar: true,
    webPreferences: { preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  windows.add(current);
  if (!window || window.isDestroyed()) window = current;
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  current.webContents.on('will-navigate', event => event.preventDefault());
  current.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  current.once('ready-to-show', () => {
    if (current.isDestroyed()) return;
    mainMaterial=applyMaterial(current,usesMaterial());
    current.show();
    refresh();
  });
  current.on('closed', () => {
    forgetHiddenWindow(current);
    windows.delete(current);
    if (!windows.size) island?.close();
    if (window === current) window = windows.values().next().value;
  });
  current.loadURL('sciflow://workspace/ui/index.html?view=' + encodeURIComponent(view));
}

app.whenReady().then(() => {
  if (process.platform==='win32') app.setAppUserModelId('org.omnixsi.sciflow');
  const root = app.getPath('userData');
  if (!app.requestSingleInstanceLock({ root })) { app.quit(); return; }
  store = new Store(path.join(root, 'research'));
  writing=writingCommands(store,{ io,start,refresh,busy:()=>!!job,
    event(event) {
      island?.update();
      const packet={...event,island:island?.snapshot(mainMaterial)};
      for (const current of windows) if (!current.isDestroyed()) current.webContents.send('writing:event',packet);
    },
    focus(form) {
      restoreWorkspace();
      if (window && !window.isDestroyed()) window.webContents.send('writing:event',{...form,type:'focus'});
    },
  });
  island=createIsland({store,job:()=>job,restore:restoreWorkspace,cancel:()=>job?.controller.abort(),refresh,icon:mascotPath,writing});
  semanticSearch = makeSemanticSearch(store.root);
  keysFile = path.join(root, 'credentials', mac ? 'deepseek.keychain' : 'deepseek.dpapi');
  boardConnector = new BoardConnector({
    directory: path.join(store.root, 'web-board'),
    lock: async token => {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('系统凭据加密暂不可用。');
      const bytes = await safeStorage.encryptStringAsync(token);
      return bytes.toString('base64');
    },
    unlock: async encrypted => (await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'))).result,
    research: id => {
      const project = store.state.projects.find(item => item.id === id);
      return project ? { project, state: store.state } : null;
    },
    key: io.key, modelFetch: io.fetch, notify: refresh,
  });
  boardConnector.start();
  protocol.handle('sciflow', async request => {
    const location = new URL(request.url);
    const type = views.get(location.pathname);
    if (location.host !== 'workspace' || !type) return new Response(null, { status: 404 });
    const asset = new URL('..' + location.pathname, import.meta.url);
    if (location.pathname === '/ui/index.html') {
      const nonce = randomBytes(18).toString('base64');
      const palette = resolveAppearance(store.state.settings.appearance);
      const style = Object.entries(appearanceVariables(palette)).map(([name, value]) => name + ':' + value).join(';');
      const html = (await fs.promises.readFile(asset, 'utf8')).replaceAll('__STYLE_NONCE__', nonce)
        .replace('__INITIAL_SCHEME__', palette.scheme).replace('__INITIAL_TEXTURE__', palette.texture)
        .replace('__INITIAL_MODE__', palette.mode).replace('__INITIAL_THEME__', style);
      const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'nonce-" + nonce +
        "'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy } });
    }
    return new Response(await fs.promises.readFile(asset), { headers: { 'Content-Type': type } });
  });
  if (mac) Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
  ]));
  // Only the final, synchronous page-close flush uses this path.
  ipcMain.on('writing:flush',(event,form)=>{
    const owner=BrowserWindow.fromWebContents(event.sender);
    if (!windows.has(owner) || event.senderFrame!==event.sender.mainFrame) { event.returnValue={ok:false}; return; }
    try { event.returnValue={ok:true,value:writing.flush(form)}; }
    catch (error) { event.returnValue={ok:false,error:clean(error.message,600)}; }
  });
  ipcMain.handle('sciflow:action', async (event, action, form = {}) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!windows.has(owner) || event.senderFrame !== event.sender.mainFrame) return { ok: false };
    try {
      const value = await dispatch(action, form, owner);
      if (!['writing','island','researchRead', 'listSessionFiles', 'previewSessionFile', 'downloadSessionFile'].includes(action)) refresh();
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: clean(error.message || '操作失败', 600) };
    }
  });
  app.on('second-instance', restoreWorkspace);
  if (mac) app.on('activate', restoreWorkspace);
  openWorkspaceWindow();
}).catch(error => {
  dialog.showErrorBox('SciFlow 启动失败', clean(error.message, 600));
  app.quit();
});
app.on('before-quit', () => { job?.controller.abort(); boardConnector?.stop(); });
app.on('window-all-closed', () => { if (!mac) app.quit(); });
