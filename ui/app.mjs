import { collaborationPanel, collaborationSettings } from './writing/settings.mjs';
import { feedback as actionFeedback,taskFeedback } from './writing/feedback.mjs';
import { currentDatasets } from '../src/revisions.mjs';
import { islandMarkup } from './island-widget.mjs';
import { workspaceShell } from './shell-actions.mjs';
import { workbench } from './workbench.mjs';
import { literatureAtlas, researchJourney } from './literature-atlas.mjs';
import { stages, sourceNames, providerNames, sectionNames } from '../src/flow.mjs';
import { closestPoint, drawPlot, traceCanvas } from './plots.mjs';
import { paintDialog, paintNotice, paintWorkspace } from './material.jsx';
import { claimRoles } from '../src/claim-roles.mjs';
import { studioViews } from './research-studio.mjs';
import { boardClientView } from './board-client.mjs';
import { appearanceDraft, appearancePanel, editAppearance, paintAppearance, resetAppearance } from './appearance.mjs';
import { conversation, conversationSample, captureChat, attachChat } from './conversation.mjs';

const root = document.querySelector('#app');
const modal = document.querySelector('#dialog');
const alerts = document.querySelector('#feedback');
const startingView = new URLSearchParams(location.search).get('view');
const ui = { view: startingView || 'overview', active: '', focus: '', agents: {}, filter: 'all', query: '', page: 0, plotData: '',
  paperStatus: '', association: null, knowledgeArchived: false, teamRun: '', localSearch: false,
  chatStage: '', settingsTab: 'appearance' };
let data, catalog, visibleNotice, noticeTimer, dialogInstance = 0;
const stageOf = id => stages.find(stage => stage.id === id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const statusLabels = { ready: '待执行', running: '运行中', done: '已有输出', failed: '待重试', interrupted: '已中断' };
const digits = number => new Intl.NumberFormat('en-US').format(number);
const time = value => new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const idAttr = id => id ? ' data-id="' + escape(id) + '"' : '';
const button = (text, action, style = 'ghost', id = '', extra = '') => '<button type="button" class="btn ' + style +
  '" data-do="' + action + '"' + idAttr(id) + ' ' + extra + '>' + escape(text) + '</button>';
const tag = (text, kind = '') => '<span class="tag ' + kind + '">' + escape(text) + '</span>';
const option = (value, name, selected = '') => '<option value="' + escape(value) + '"' + (value === selected ? ' selected' : '') + '>' + escape(name) + '</option>';
const none = (title, text = '') => '<div class="empty"><strong>' + escape(title) + '</strong>' + (text ? '<p>' + escape(text) + '</p>' : '') + '</div>';
const header = (title, right = '') => '<div class="card-title"><h2>' + escape(title) + '</h2>' + right + '</div>';
const card = (title, body, right = '', className = '') => '<section class="card ' + className + '">' + header(title, right) + body + '</section>';
const output = id => data.project?.artifacts.find(artifact => artifact.id === id);
const accepted = stage => output(data.project?.selected[stage]);
const formSelect = (name, choices, value) => '<select name="' + name + '">' + choices.map(([key, title]) => option(key, title, value)).join('') + '</select>';

const changesWorkspace=new Set(['newProject','trainStudy','switch','demo','reference','writingExample']);
async function call(action, payload = {}) {
  if (changesWorkspace.has(action) || (action==='writing' && payload.op==='settings' && !payload.settings?.enabled)) {
    await ui.writer?.flush();
  }
  const result = await window.sciflow.action(action, payload);
  if (!result?.ok) throw new Error(result?.error || '应用操作失败。');
  return result.value;
}

function feedback(notice) {
  if (!notice) {
    clearTimeout(noticeTimer);
    visibleNotice = null;
    paintNotice(alerts, null);
    return;
  }
  if (notice.id && notice.id === visibleNotice) return;
  clearTimeout(noticeTimer);
  visibleNotice = notice.id;
  paintNotice(alerts, notice);
  noticeTimer = setTimeout(() => paintNotice(alerts, null), notice.type === 'error' ? 15000 : 9000);
}

function navigate(view) {
  if (ui.view==='conversation' && view!==ui.view) ui.heldChat=captureChat();
  if (view==='manuscript' && data?.project && data.settings.writing.enabled) ui.drawer=null;
  if (ui.view==='manuscript' && view!==ui.view) ui.writer?.flush().catch(error=>feedback({type:'error',text:error.message}));
  if (view === 'conversation' && stageOf(ui.view)) ui.chatStage = ui.view;
  if (view === 'conversation' && !ui.chatStage) ui.chatStage = data.project?.sessions.at(-1)?.stage || 'topic';
  if (view === 'settings' && ui.view !== 'settings') ui.settingsTab = 'appearance';
  if (ui.view !== view && ui.drawer?.type !== 'clips') ui.drawer=null;
  ui.view = view;
  ui.focus = '';
  render(false);
}

function hero(eyebrow, title, text, suffix = '', mascot = false) {
  const copy = '<div class="eyebrow">' + escape(eyebrow) + '</div><h1>' + escape(title) + '</h1><p>' + escape(text) + '</p>';
  const actions = '<div class="head-actions">' + suffix + '</div>';
  if (mascot) {
    return '<header class="page-head page-head--mascot"><div>' + copy + actions + '</div>' +
      '<img class="page-mascot" src="/web/public/sciflow-pigeon.png" width="1254" height="1254" alt=""></header>';
  }
  return '<header class="page-head"><div>' + copy + '</div>' + actions + '</header>';
}

function landing() {
  return '<div class="welcome">' + hero('本地科研工作台', '开始一项研究', '把论文、数据和 Agent 会话放到同一个可追溯的流程中。', '', true) +
    '<div class="welcome-grid">' +
      card('新研究项目', '<p>从已有题目或研究方向开始。选择证据、输入实验资料，再运行后续阶段。</p>' +
        button('新建研究', 'new', 'primary')) +
      card('桥梁监测样例', '<p>载入合成 CSV、两张方法卡和一张证据卡。组合方法后，可直接运行到稿件与归档。</p>' +
        button('打开桥梁样例', 'demo', 'secondary')) +
    '</div>' + writingExercises() + trainLauncher() + '<div class="welcome-track">' + stages.map(stage => '<span>' + escape(stage.short) + '</span>').join('<b>→</b>') + '</div></div>';
}

function timeline(project, limit = 9) {
  return project.events.length ? '<ol class="timeline">' + project.events.slice(0, limit).map(event =>
    '<li><span class="timeline-dot"></span><div><strong>' + escape(event.title) + '</strong><p>' + escape(event.detail) +
    '</p><time>' + escape(time(event.at)) + '</time></div></li>').join('') + '</ol>' : none('等待运行');
}

function trainLauncher() {
  return card('列车过桥 · 自动研究', '<p>从真实文献出发，扫描车速、计算跨中挠度动力系数，核对引文和图件后生成本地候选稿。</p>',
    '<div class="row wrap">'+referenceButton()+button('设置工况', 'trainStudy', 'primary')+'</div>');
}

function writingExercises() {
  if (!data.settings.writing.enabled) return '';
  return '<div class="row wrap writing-examples"><strong>逐句写作练习</strong>'+
    (data.hasReference?button('核对采样峰值','writingExample','secondary','bridge'):'')+
    button('对照相反证据','writingExample','secondary','literature')+'</div>';
}

function referenceButton() {
  return data.hasReference?button('打开 84 组原题算例','openReference','secondary'):'';
}

function trainDialog() {
  const pair = (a, b) => fieldPair(field(...a), field(...b));
  return formDialog('高速铁路简支梁 · 移动荷载',
    pair(['span','跨度 L (m)',32], ['frequency','一阶频率 f₁ (Hz)',4]) +
    pair(['car','车长 D (m)',25], ['cars','编组车辆数',8]) +
    pair(['bogie','转向架中心距 B (m)',17.5], ['axle','转向架内轴距 a (m)',2.5]) +
    pair(['minSpeed','起始车速 (km/h)',72], ['maxSpeed','终止车速 (km/h)',432]) +
    pair(['points','速度点数',501], ['damping','阻尼比 (小数)',0.02]) +
    pair(['load','每轴重力 (kN)',170], ['mass','单位长度质量 (kg/m)',20000]) +
    pair(['corpus','固定书目', 'train', { choices: [['train','铁路桥共振 · 22 篇'],['pmc','Europe PMC · 桥梁振动与监测 50 篇']] }],
      ['query','追加实时检索词（可选）', '', { placeholder:'railway bridge resonance' }]) +
    check('online','联网读取主题书目，自动初筛、生成证据并核验六阶段。仅保存本地候选稿。',true),
    async form => { await call('trainStudy', form); navigate('overview'); },
    { wide: true, submit: '新建并计算', text: '采用恒速四轴车辆与线弹性简支梁。取消联网后可自行批量导入文献。' });
}

function readingPanel(p) {
  const log = p.readLog ?? [];
  const filePapers = new Map(log.filter(item => item.sourceKey && item.paperId).map(item => [item.sourceKey, item.paperId]));
  const latest = new Map(log.map(item => [item.paperId || filePapers.get(item.sourceKey) || item.sourceKey || item.name, item]));
  const records = [...latest.values()];
  const failures = records.filter(r => !r.learned);
  const learned = records.length - failures.length;
  const covered = p.papers.filter(row => row.knowledgeId && p.evidence.some(e => e.paperId === row.id && e.knowledgeId === row.knowledgeId)).length;
  const coverage = p.papers.length ? tag('题录覆盖 ' + covered + '/' + p.papers.length + ' · ' +
    (100 * covered / p.papers.length).toFixed(1) + '%', covered === p.papers.length ? 'green' : '') : '';
  const errors = failures.map(r => '<li>' + escape(p.papers.find(item => item.id === r.paperId)?.title || r.name) +
    ' · ' + escape(r.error) + '</li>').join('');
  const link = data.libraryFolder;
  const scan = link?.report;
  const linked = link ? '<div class="row wrap">' + tag('目录 · ' + link.name) +
    tag(link.matchedOnly ? '限定已有题录' : '全部 PDF') + '<span class="detail">本次启动有效</span>' +
    button('重新扫描', 'syncFolder', 'secondary') + button('解除关联', 'unlinkFolder') + '</div>' +
    (link.error ? '<p class="detail">' + escape(link.error) + '</p>' : '') +
    (scan ? '<p class="detail">上次扫描 ' + scan.total + ' 份 PDF · 新增 ' + scan.learned + ' · 重复或已有 ' + scan.duplicate +
      ' · 未匹配 ' + scan.unmatched + ' · 暂缓或排除 ' + scan.excluded + ' · 失败 ' + scan.failed + ' · 跳过其他项 ' + scan.skipped +
      (scan.limited ? '。已达 2,000 份上限，请分目录处理。' : '') + '</p>' : '') : '';
  return card('文献精读与证据入库', '<div class="row wrap">' +
    button('检索设置', 'searchPlan', 'secondary') +
    (p.searchPlan.queries && !p.searchPlan.stopReason ? button('执行检索','search','secondary') : '') +
    (p.papers.some(r => !r.knowledgeId && !['排除','暂缓'].includes(r.status)) ?
      button('读取开放正文', 'readOnline', 'primary') : '') +
    button('批量导入原文', 'readFiles', 'secondary') +
    button(link ? '更换目录' : '关联 PDF 目录', 'linkFolder', 'secondary') +
    button('从知识库提取', 'readLibrary', 'ghost') + '</div>' + linked +
    '<p class="detail">本机先匹配已有原件。按页或句定位，核对摘录后同步写入知识库。仅读取获准的正文，摘要和失败条目不计入成功。</p>' +
    (records.length ? '<div class="row wrap">' + coverage + tag('已尝试 ' + records.length) +
      tag('读到正文 ' + records.filter(r => r.read).length) + tag('入库 ' + learned, 'green') +
      tag('BGE 重排 ' + p.evidence.filter(r => r.similarity != null).length) +
      tag('截断 ' + records.filter(r => r.truncated).length) +
      '<span class="detail">按最近一次结果计 · 共尝试 ' + log.length + ' 次</span></div>' : '') +
    (errors ? '<details><summary>待补原文或复核 · ' + failures.length + '</summary><ul>' + errors + '</ul></details>' : ''),
    tag('仅本机保存'), 'reader-panel');
}

function checksPanel(p) {
  const current = stages.filter(stage => p.audits?.[stage.id]?.artifactId && p.audits[stage.id].artifactId === p.selected[stage.id]);
  if (!current.length) return '';
  return card('阶段核验', '<div class="audit-grid">' + current.map(stage => {
    const row = p.audits[stage.id];
    return '<button class="audit-stage" data-do="inspect" data-id="' + escape(row.artifactId) + '"><b>' + escape(stage.short) +
      '</b><span>' + escape(row.checks.join(' · ')) + '</span><small>' +
      (row.similarity == null ? '规则核验' : 'BGE 相似度 ' + row.similarity.toFixed(2)) + '</small></button>';
  }).join('') + '</div><p class="detail">相似度只反映产物与研究问题的语义关联。学术判断需要独立复核。</p>',
  tag(current.length + ' / 6', 'green'));
}

function graph(project) {
  return '<div class="graph-scroll"><div class="graph-grid"><canvas class="graph-lines" aria-hidden="true"></canvas>' +
    stages.map(stage => {
      const sessions = project.sessions.filter(item => item.stage === stage.id);
      return '<div class="graph-lane"><div class="lane-label">' + escape(stage.short) + '</div>' +
        (sessions.length ? sessions.map(session => {
          const active = accepted(stage.id);
          const selected = active?.sessionId === session.id;
          const visibleOutput = selected ? active : output(session.artifactIds.at(-1));
          return '<button type="button" class="graph-node ' + (selected ? 'chosen' : '') + '" data-do="inspect" data-id="' +
            escape(visibleOutput?.id ?? session.id) + '" data-node="' + escape(session.id) + '"><span class="node-state"><i class="dot ' +
            (selected ? 'done' : session.status === 'running' ? 'active' : 'pending') + '"></i>' +
            escape(selected ? '已采用' : statusLabels[session.status] || '') + '</span><strong>' + escape(session.name) +
            '</strong><code>' + escape(visibleOutput?.id || session.id) + '</code></button>';
        }).join('') : '<div class="is-empty">暂无会话</div>') + '</div>';
    }).join('') + '</div></div>';
}

function artifactPanel(artifact, receipt = false) {
  if (!artifact) return none('选择一个图上的会话', '查看采用的输入版本、Skill、会话成果及接收回执。');
  const p = data.project;
  const session = p.sessions.find(item => item.id === artifact.sessionId);
  const adopted = p.selected[artifact.stage] === artifact.id;
  return '<div class="artifact"><div class="row wrap">' + tag(artifact.id, 'mono') +
    tag(adopted ? '主流程' : artifact.body.product ? '候选成果' : '会话建议', adopted ? 'green' : '') +
    tag(artifact.provider === 'claude-handoff' ? 'Claude Code 回填' : (providerNames[artifact.provider] || '研究者')) +
    '</div><h3>' + escape(session?.name || artifact.body.title) +
    '</h3>' + (receipt ? '' : '<div class="preserve">' + escape(artifact.body.summary) + '</div>') +
    (artifact.body.notes?.length || artifact.body.points?.length ? '<ul class="plain-list">' +
      (artifact.body.notes ?? artifact.body.points).map(item => '<li>' + escape(item) + '</li>').join('') + '</ul>' : '') +
    (artifact.body.question ? '<div class="soft preserve"><b>候选题面</b>\n' + escape(artifact.body.question) +
      (artifact.body.hypothesis ? '\n' + escape(artifact.body.hypothesis) : '') + '</div>' : '') +
    (artifact.body.methods?.length ? '<ul class="plain-list">' + artifact.body.methods.map(method =>
      '<li>' + escape(method.title + ' · ' + method.input + ' → ' + method.output + ' · ' + method.conditions) + '</li>').join('') + '</ul>' : '') +
    (artifact.body.plot ? '<p class="detail">候选坐标 · ' + escape(artifact.body.plot.x + ' × ' + artifact.body.plot.y) + '</p>' : '') +
    (artifact.module?.revision ? '<p class="detail">Skill <code>' + escape(artifact.module.name) + '</code> · <code>' +
      escape(artifact.module.revision.slice(0, 9)) + '</code>' +
      (artifact.module.supplements ?? []).map(s => ' · ' + escape(s.name)).join('') + '</p>' : '') +
    (session?.inherited ? '<p class="detail">继承摘要 <code>' + escape(session.inherited.artifactId) + '</code></p>' : '') +
    '<div class="receipts"><b>读取回执</b>' + (artifact.inputs.length ? artifact.inputs.map(input =>
      '<button type="button" class="receipt" data-do="inspect" data-id="' + escape(input.id) + '"><span>' +
      escape(input.title) + '</span><code>' + escape(input.id + ' · ' + input.checksum.slice(0, 10)) + '</code></button>').join('') :
      '<p class="detail">此产物从本阶段材料开始。</p>') + '</div>' +
    (!adopted && artifact.body.product ? button('采用并交接', 'adopt', 'secondary', artifact.id) : '') +
    ((!artifact.body.product && (artifact.body.question || artifact.body.methods?.length || artifact.body.plot))
      ? button('应用到本阶段', 'applyAdvice', 'secondary', artifact.id) : '') +
    '</div>';
}

function overview(p) {
  const focus = output(ui.focus);
  return hero(p.demo ? '教学样例 · 有题入口 A' : '研究项目 · ' + (p.route === 'B' ? '无题入口 B' : '有题入口 A'), p.name,
    p.question || p.scope || '从研究问题和现有资料开始。', tag(providerNames[p.provider], 'green') +
      (p.question || p.scope ? button('一键联想当前课题', 'associateProject', 'secondary') : '') +
      button('打开命题协作', 'navigate', 'ghost', 'team'), true) +
    researchJourney(p, data.job, data.waits) + checksPanel(p) +
    '<div class="overview-grid">' + card('会话与交接链', graph(p) +
      '<div class="legend"><span><i class="legend-line adopted-line"></i>已采用且下游已读取</span><span><i class="legend-line"></i>候选交接</span><span><i class="legend-line parent-line"></i>继承摘要</span></div>' +
      '<div class="artifact-detail">' + artifactPanel(focus) + '</div>', button('新建会话', 'newAgent', 'ghost', 'topic'), 'graph-panel') +
    card('运行动态', timeline(p), tag(p.actor), 'timeline-card') + '</div>';
}

function sessions(p, stage) {
  const items = p.sessions.filter(item => item.stage === stage.id && !item.archivedAt);
  const session = items.find(item => item.id === ui.agents[stage.id]) ?? items.at(-1);
  const active = data.skills.find(item => item.stage === stage.id && item.active);
  const extra = data.skills.filter(item => item.stage === stage.id && item.supporting);
  let content = '<div class="section-help">本阶段 Skill <b>' + escape(active?.name || '') + '</b>' +
    extra.map(skill => '<br>辅助 · ' + escape(skill.role || skill.name)).join('') + '</div>';
  if (items.length) {
    content += '<label class="field">选择会话<select data-change="agent">' +
      items.map(item => option(item.id, item.name + ' · ' + statusLabels[item.status], session.id)).join('') + '</select></label>';
    if (session.inherited) content += '<p class="detail">继承摘要 <code>' + escape(session.inherited.artifactId) + '</code></p>';
    content += session.artifactIds.slice(-6).reverse().map(id => {
      const artifact = output(id);
      if (!artifact) return '';
      return '<details class="session-output"' + (artifact.id === ui.focus ? ' open' : '') + '><summary>' +
        escape(artifact.body.product ? artifact.body.title : '建议') + ' · ' + escape(artifact.id) +
        '</summary>' + artifactPanel(artifact) + '</details>';
    }).join('');
  }
  content += '<div class="agent-controls">' + button(session ? '发送任务' : '生成建议', 'ask', 'secondary', session?.id || '') +
    button('生成阶段候选', 'runStage', 'ghost', session?.id || '') +
    button('Claude Code 交接', 'prepareClaude', 'ghost', session?.id || '') + '</div>';
  if (session?.messages.length) content += '<p class="detail">最近任务 · ' + escape(session.messages.at(-1).request) + '</p>';
  const handoffs = (p.claudeHandoffs ?? []).filter(item => item.stage === stage.id && !item.artifactId);
  if (handoffs.length) {
    content += '<div class="receipts"><b>Claude Code 待回填</b>' + handoffs.slice(-5).reverse().map(item =>
      '<div class="record"><code>' + escape(item.id) + '</code><p>' + escape(item.request) + '</p><div class="row wrap">' +
      button('查看任务', 'readClaude', 'text', item.id) + button('回填结果', 'importClaude', 'text', item.id) +
      '</div></div>').join('') + '</div>';
  }
  return card('研究会话', button('打开对话', 'navigate', 'secondary', 'conversation') + content,
    button('＋ 新会话', 'newAgent', 'ghost', stage.id), 'agent-panel');
}

function topicPage(p) {
  const b = p.route === 'B';
  const plan = p.searchPlan;
  const states = ['待精读', '纳入', '排除', '暂缓'];
  const list = p.papers.filter(paper => !ui.paperStatus || paper.status === ui.paperStatus)
    .sort((a, b) => Number(!!b.titleMatch) - Number(!!a.titleMatch)).map(paper => {
      const linked = p.evidence.filter(item => item.paperId === paper.id || (!item.paperId && item.doi && item.doi === paper.doi));
      return '<article class="record"><div class="row between"><strong>' + escape(paper.title) + '</strong>' +
        tag(paper.status, paper.status === '纳入' ? 'green' : '') + '</div><p class="detail">' +
        escape([paper.year, paper.venue, paper.doi].filter(Boolean).join(' · ')) + '</p>' +
        (paper.reason ? '<p class="preserve">' + escape(paper.reason) + '</p>' : '') + '<div class="row wrap">' +
        (paper.url ? button('查看 DOI', 'openUrl', 'text', paper.url) : '') + button('筛选', 'screen', 'text', paper.id) +
        button('从原文记证据', 'evidence', 'text', paper.id) +
        linked.map(item => button(item.locator, 'readEvidence', 'ref', item.id)).join('') + '</div></article>';
    }).join('');
  const decision = data.checks?.evidence;
  const screening = p.guidedReview ?
    card('证据取舍', '<div class="row wrap">' + states.map(status =>
      tag(status + ' ' + p.papers.filter(paper => paper.status === status).length, status === '纳入' ? 'green' : '')).join('') + '</div>' +
      (decision ? '<p class="detail">已确认 · ' + escape(decision.actor) + ' · ' + escape(time(decision.at)) + '</p>' +
        '<div class="facts"><div><b>纳入边界</b><p class="preserve">' + escape(decision.criteria) + '</p></div>' +
        '<div><b>证据覆盖</b><p class="preserve">' + escape(decision.coverage) + '</p></div></div>' :
        '<p class="detail">从候选文献中选择能回答问题的来源，登记原文位置，再写下筛选边界。确认后可继续自动推进。</p>'),
    p.papers.length && !decision ? button('确认证据取舍', 'confirmEvidence', 'primary') : '', 'evidence-screening') :
    card('证据取舍', '<p class="detail">为这个项目启用文献取舍记录与内审确认。</p>',
      button('启用研究判断', 'enableResearchChecks', 'secondary'));
  return card(b ? 'T1–T5 · 候选与查新' : 'S1–S2 · 可证伪论断',
    '<div class="facts"><div><b>研究问题</b><p>' + escape(p.question || '待形成候选') + '</p></div><div><b>可证伪论断</b><p>' +
    escape(p.hypothesis || '待录入') + '</p></div><div><b>范围</b><p>' + escape(p.scope || '待界定') +
    '</p></div></div>' + (p.topicNote ? '<div class="soft preserve">' + escape(p.topicNote) + '</div>' : '') +
    '<div class="row wrap">' + button('编辑范围与论断', 'topicEdit', 'secondary') +
    (b ? button('生成候选题目', 'topicCandidate', 'ghost') + button('独立查新', 'novelty', 'ghost') + tag(p.t5 || 'T5 待记录') : '') + '</div>') +
    screening + card('S3 · 文献检索', '<p class="detail">' + (plan.open ? '开放获取' : 'Crossref') + ' · ' + plan.from + '–' + plan.to + ' · 最多 ' + plan.rounds +
      ' 轮，每轮 ' + plan.perRound + ' 条' + (plan.online ? ' · 自动推进时检索' : '') + '</p>' +
      (plan.queries ? '<div class="soft preserve">' + escape(plan.queries) + '</div>' : '') +
      (plan.titleFocus ? '<p class="detail">题名聚焦 · ' + escape(plan.titleFocus) + '</p>' : '') +
      (plan.stopReason ? '<p class="detail">收口 · ' + escape(plan.stopReason) + '</p>' : '') +
      '<div class="row wrap">' + button('设定检索范围', 'searchPlan', 'secondary') +
      (plan.queries.trim() && !plan.stopReason ? '<span data-action-slot="search"></span>' : '') + '</div>' +
      (p.searches.length ? '<details><summary>检索记录 · ' + p.searches.length + ' 轮</summary><ul class="plain-list">' +
        p.searches.map(item => '<li>' + escape(item.query) + ' · 命中 ' + item.results + ' · 新增 ' + item.added + '</li>').join('') + '</ul></details>' : '') +
      (p.papers.length ? '<label class="field">按筛选状态查看' + formSelect('paperStatus',
        [['', '全部文献'], ...states.map(state => [state, state])], ui.paperStatus) + '</label>' : '') +
      '<div class="records">' + (list || (p.papers.length ? none('此状态暂无文献') :
        none('待检索文献', '检索结果用于筛选。可从原文抄录页段形成证据。'))) + '</div>', tag(p.papers.length + ' 条元数据')) +
    card('证据卡',
      (p.evidence.length ? p.evidence.map(item => '<article class="record"><div class="row between"><strong>' + escape(item.title) +
        '</strong>' + tag(item.relation) + '</div><p class="detail"><code>' + escape(item.id) + '</code> · ' + escape(item.locator) +
        '</p><blockquote>' + escape(item.excerpt) + '</blockquote><div class="row">' + (item.url ? button('查看来源', 'openUrl', 'text', item.url) : '') +
        button('划选摘录','labSource','text',item.id)+
        (data.settings.writing.enabled?button('用于写作','writeCard','text',item.id):'')+
        (item.attachment ? button('阅读与高亮','labSource','text',item.id,'data-file="original"')+button('打开原件', 'viewEvidence', 'text', item.id) : '') + '</div></article>').join('') :
        none('待登记原文证据', '记录页段、原文片段及它与论断的关系。')), button('＋ 添加证据', 'evidence', 'ghost'));
}

function methodPage(p) {
  return card('S5 · 研究方法', '<div class="method-grid">' +
      (p.methods.length ? p.methods.map(item => '<article class="method-card"><span class="detail">' + escape(item.source || '研究者录入') + '</span><h3>' +
        escape(item.title) + '</h3><div class="io"><span>输入</span><b>' + escape(item.input || '待补') + '</b><small>' +
        escape(item.inputUnit) + '</small><span>输出</span><b>' + escape(item.output || '待补') + '</b><small>' +
        escape(item.outputUnit) + '</small></div><p>' + escape(item.conditions) + '</p></article>').join('') :
        none('待添加方法卡', '可以先用 Agent 生成并应用候选卡。')) + '</div>' +
      (p.links.length ? '<div class="method-links">' + p.links.map(link => {
        const from = p.methods.find(item => item.id === link.from);
        const to = p.methods.find(item => item.id === link.to);
        return '<div class="method-edge"><div><b>' + escape(from?.title) + '</b><span>→</span><b>' + escape(to?.title) + '</b>' +
          tag(link.condition, link.condition === '接口一致' ? 'green' : 'amber') + '</div><p>' + escape(link.reason) +
          '</p><p class="detail">验证 · ' + escape(link.test) + '</p>' +
          (link.exception ? '<p class="detail">映射 · ' + escape(link.exception) + '</p>' : '') + '</div>';
      }).join('') + '</div>' : '<p class="detail">单一方法可直接填写验证方案。组合多个方法时连线并说明验证条件。</p>') +
      '<div class="row wrap">' + button('新建方法卡', 'methodEdit', 'secondary') +
      (p.methods.length > 1 ? button('连接方法卡', 'link', 'ghost') : '') + '</div>') +
    card('S6 · 验证方案',
      p.protocol ? '<div class="row wrap">' + tag(p.protocol.id, 'mono') + tag(p.protocol.kind, 'green') + '</div><div class="preserve soft">' +
        escape(p.protocol.plan) + '</div>' : '<p class="detail">填写方案后可冻结。自动推进也能从已连接的方法和验证条件生成冻结记录。</p>',
      button('冻结方案', 'freeze', 'ghost')) +
    card('S7 · 实测与仿真', '<div class="dataset-grid">' + Object.entries(sourceNames).map(([kind, name]) => {
      const rows = p.datasets.filter(item => item.kind === kind);
      return '<div class="dataset-lane"><h3>' + escape(name) + ' <small>' + rows.length + '</small></h3>' +
        (rows.length ? rows.map(item => '<article class="dataset"><strong>' + escape(item.name) + '</strong>' +
          (item.calculation ? tag('计算推导', 'green') : '') + '<span>' + item.count +
          ' 行 · <code>' + escape(item.digest.slice(0, 11)) + '</code></span><p>' + escape(item.description) + '</p>' +
          button('查看数据行','labTable','text',item.id) +
          (data.settings.writing.enabled && item.numeric?.length?button('核对结果句','writeDataset','text',item.id):'') +
          (item.parameters ? '<p class="detail">' + escape(JSON.stringify(item.parameters)) + '</p>' : '') + '</article>').join('') :
          '<p class="detail">暂未登记</p>') + '</div>';
    }).join('') + '</div><div class="row wrap">' + button('登记原始 CSV', 'importCsv', 'secondary') +
      button('运行教学仿真', 'simulate', 'ghost') + '</div>');
}

function figurePage(p) {
  const current = accepted('figure')?.body.figure;
  const plan = p.plot;
  const dataset = p.datasets.find(item => item.id === plan?.dataId);
  return card('绘图配置', '<div class="facts"><div><b>输入</b><p>' + escape(dataset ? sourceNames[dataset.kind] + ' · ' + dataset.name : '待选择 CSV') +
    '</p></div><div><b>横轴</b><p>' + escape(plan?.x || '—') + ' ' + escape(plan?.xUnit) +
    '</p></div><div><b>纵轴</b><p>' + escape([plan?.y, plan?.compareY].filter(Boolean).join(' / ') || '—') + ' ' + escape(plan?.yUnit) +
    '</p></div></div><div class="row wrap">' + button('计算结果列', 'derive', 'primary') +
    button('选择绘图列', 'plotEdit', 'secondary') + button('分组比较', 'compareEdit', 'secondary') +
    (plan ? button('出图并交接', 'runAccept', 'ghost', 'figure') : '') + '</div>') +
  (dataset?.calculation ? calculationPanel(dataset, p) : '') + (current?.comparison ? comparisonPanel(current) : '') +
  card('数据图与运行记录', current ? '<canvas class="plot" id="chart" role="img" aria-label="' +
    escape([current.y, current.compareY].filter(Boolean).join('、') + ' 对 ' + current.x + ' 的' + current.source + '图') + '"></canvas><div id="point-info" class="detail">指向图中的点可回看原 CSV 数据行。</div>' +
    '<div class="metrics"><div><span>有效点</span><b>' + digits(current.count) + '</b></div><div><span>排除行</span><b>' +
    digits(current.missing) + '</b></div>' + (current.compareY ? '<div><span>' + escape(current.compareY) +
    ' 均值</span><b>' + Number(current.compareMean.toPrecision(6)) + ' <small>' + escape(current.yUnit) + '</small></b></div>' : '') +
    '<div><span>' + escape(current.y) + ' 均值</span><b>' + Number(current.mean.toPrecision(6)) +
    ' <small>' + escape(current.yUnit) + '</small></b></div></div><p class="detail">输入版本 <code>' +
    escape(current.dataHash) + '</code></p>' + (current.previewLimited ? '<p class="detail">预览抽样显示，指标按全部有效行计算。</p>' : '') +
    (current.count <= 12 ? pointTable(current) : '') :
      none('等待生成图件', '选择能回答研究问题的纵轴，或者先从输入列计算结果。'),
    current ? '<div class="row wrap">' + button('绘图工具交接', 'figureTools', 'secondary') +
      button('查看 Python 源码', 'python', 'ghost') + '</div>' : '');
}

function comparisonPanel(figure) {
  const { primary, sensitivity, paired, omitted, minGroup } = figure.comparison;
  const number = value => Number(value.toPrecision(7));
  const x = value => escape(number(value) + ' ' + figure.xUnit);
  const y = value => escape(number(value) + ' ' + figure.yUnit);
  const group = (label, relation, cut, values) => '<tr><th scope="row">' + label + '</th><td>' + relation + ' ' + x(cut) +
    '</td><td>' + values.count + '</td><td>' + y(values.median) + '</td><td>' + y(values.q1) + ' – ' + y(values.q3) + '</td></tr>';
  const table = primary.ready ? '<div class="table-scroll result-table"><table><thead><tr><th scope="col">组别</th><th scope="col">' +
    escape(figure.x) + ' 切点</th><th scope="col">样本量</th><th scope="col">响应中位数</th><th scope="col">四分位区间</th></tr></thead><tbody>' +
    group('低组', '≤', primary.lowCut, primary.low) + group('高组', '≥', primary.highCut, primary.high) +
    '</tbody></table></div><p>高减低的中位数差 ' + y(primary.difference) +
    (primary.ratio === null ? '。低组中位数条件不适合报告倍率。' : '。高组与低组的中位数之比 ' + number(primary.ratio) + '。') + '</p>' :
    none('三分位比较证据不足', primary.reason + ' 各组至少需 ' + minGroup + ' 行。');
  const sensitivityText = sensitivity.ready ? '四分位切点各组 ' + sensitivity.low.count + ' 与 ' + sensitivity.high.count + ' 行' +
    (sensitivity.ratio === null ? '，未计算倍率。' : '，中位数之比 ' + number(sensitivity.ratio) + '。') :
    '四分位切点敏感性检查证据不足。' + escape(sensitivity.reason);
  return card('分组比较', '<p class="detail">有效配对 ' + paired + ' 行 · 排除 ' + omitted +
    ' 行 · 按横轴三分位切分</p>' + table + '<p class="detail">' + sensitivityText + '</p>');
}

function paperSummary(draft) {
  return (draft.title ? '<h3>' + escape(draft.title) + '</h3>' : '') +
    (draft.abstract ? '<p class="preserve"><b>摘要　</b>' + escape(draft.abstract) + '</p>' : '') +
    (draft.keywords ? '<p><b>关键词　</b>' + escape(draft.keywords) + '</p>' : '');
}

function paperConclusion(draft) {
  return draft.conclusion ? '<article class="manuscript-section"><h3>结论</h3><p class="preserve">' +
    escape(draft.conclusion) + '</p></article>' : '';
}

function reviewPackage(draft) {
  if (!draft) return '';
  const checks = data.paperChecks;
  const pending = checks.filter(item => !item.ok);
  return card('作者审阅', '<p class="detail">Word 稿件、PPTX 讲稿、数据图和复核依据取自当前版本。审阅 Word 后再决定是否转 PDF。</p>' +
    '<details class="paper-checks"' + (pending.length ? ' open' : '') + '><summary>稿件自检 · ' +
    (checks.length - pending.length) + ' / ' + checks.length + ' 项通过</summary>' +
    [...pending, ...checks.filter(item => item.ok)].map(item => '<div>' + tag(item.name, item.ok ? 'green' : 'amber') +
      '<span>' + escape(item.detail) + '</span></div>').join('') + '</details>' +
    '<div class="row wrap">' + button('导出 Word 与汇报材料', 'exportReview', 'primary', '', draft.stale ? 'disabled' : '') +
    (data.lastExport ? button('打开导出目录', 'openExport', 'ghost') : '') + '</div>', tag(draft.id, 'mono'));
}

function writingPage(p) {
  const d = p.draft;
  return (data.settings.writing.enabled?'<div class="writing-link">'+button('打开写作工作区','navigate','primary','manuscript')+
    '<span>选中原句，核对证据并审阅修改。</span></div>':'') + card('目标期刊', '<div class="facts"><div><b>期刊或内部格式</b><p>' + escape(p.journal || '待填写') + '</p></div>' +
    '<div><b>格式依据</b><p>' + escape(p.journalGuide || '待填写作者指南链接和要求') + '</p></div></div>',
    button('编辑格式信息', 'journal', 'ghost')) + reviewPackage(d) +
    card('稿件 · 证据与陈述', (d ? '<div class="row wrap">' + tag(d.id, 'mono') + tag(d.stale ? '上游有更新' : '可编辑候选稿', d.stale ? 'amber' : 'green') +
      tag(p.draftHistory.length + ' 个历史版本') + '</div>' + paperSummary(d) +
      d.sections.map(section => '<article class="manuscript-section"><h3>' + escape(sectionNames[section.key]) +
        '</h3><p class="preserve" data-source="'+escape(JSON.stringify({kind:'paragraph',id:d.id,section:section.key}))+'">' +
        escape(section.text || '待填写') + '</p><div class="row wrap">' + section.refs.map(ref => {
          const ev = p.evidence.find(item => item.id === ref);
          return button(ev ? ref + ' · ' + ev.locator : ref, ev ? 'readEvidence' : 'inspect', 'ref', ref);
        }).join('') + '</div>'+lab.passageButtons(section.key)+'</article>').join('') + paperConclusion(d) : none('尚未生成稿件', '已有图件和论断时，可生成证据化候选稿。')) +
      '<div class="row wrap">' + button(d ? '重新生成候选稿' : '生成候选稿', 'runAccept', 'primary', 'writing') +
      (d ? button('编辑稿件', 'editDraft', 'secondary') + button('历史版本', 'draftHistory', 'ghost') : '') + '</div>');
}

function reviewPage(p) {
  const artifact = accepted('review');
  const decision = data.checks?.review;
  const figure = accepted('figure')?.body.figure;
  return card('内审检查', artifact ? (`<p class="detail">${escape(artifact.body.summary)}</p>` +
    (artifact.body.issues.length ? '<div class="records">' + artifact.body.issues.map(item =>
      '<div class="record"><div class="row">' + tag(item.severity, 'amber') + escape(sectionNames[item.section] || '稿件') +
      '</div><p>' + escape(item.text) + '</p></div>').join('') + '</div>' : none('当前检查项通过', '审校提示来自已保存的本版资料。'))) :
    none('等待内审', '可检查引文定位、结果版本和数据来源冲突。'), '<div class="row wrap"><span data-action-slot="review"></span>'+button('运行内审', 'runAccept', 'secondary', 'review')+'</div>') +
    (p.guidedReview ? card(decision?.auto ? '自动核验记录' : '研究者的内审判断', (artifact ? '<div class="row wrap">' + tag(p.draft?.id, 'mono') +
      tag(artifact.id, 'mono') + '</div>' : '') + (decision ? '<p>' + tag(decision.approved ? '通过' : '退回修订',
      decision.approved ? 'green' : 'amber') + ' ' + escape(decision.actor) + ' · ' + escape(time(decision.at)) + '</p><p class="preserve">' +
      escape(decision.reason) + '</p>' : '<p class="detail">对照原文、计算和稿件范围。说明本版为何可归档，或哪些内容需修订。</p>') +
      (data.checks.evidence?.coverage ? '<div class="soft preserve">' + escape(data.checks.evidence.coverage) + '</div>' : ''),
      artifact && !decision?.approved ? button('记录内审判断', 'reviewDecision', 'primary') : '', 'review-judgment') : '') +
    (p.guidedReview && figure?.comparison ? comparisonPanel(figure) : '') +
    card('导师意见', p.comments.length ? p.comments.map(item => '<article class="record"><div class="row wrap">' +
      tag(sectionNames[item.section]) + tag(item.draftId, 'mono') + tag(item.response ? '已回复' : '待处理', item.response ? 'green' : 'amber') +
      '</div><p class="preserve">' + escape(item.text) + '</p>' +
      (item.response ? '<div class="soft preserve">' + escape(item.response) + '</div>' : '') +
      (data.settings.writing.enabled?(p.writingDecisions||[]).filter(d=>d.commentId===item.id && d.newId).map(d=>
        '<p class="detail">已关联修订 · '+escape(d.newId)+'　'+escape(time(d.at))+'</p>').join('')+
        button('定位并修订','writeComment','secondary',item.id):'')+
      button(item.response ? '更新回复' : '记录处理', 'reply', 'ghost', item.id) +
      (item.response?button(item.closedAt?'查看对照与重开':'对照与复核','labCheckComment','secondary',item.id):'')+'</article>').join('') :
      none('尚无导师意见', '可登记来自已有文档、邮件或组会的意见及其稿件位置。'),
    button('＋ 登记意见', 'comment', 'ghost'));
}

function archivePage(p) {
  return reviewPackage(p.draft) + card('归档与追溯', '<div class="facts"><div><b>稿件</b><p>' + escape(p.draft?.id || '待生成') + '</p></div><div><b>实验源文件</b><p>' +
    p.datasets.length + ' 份 CSV</p></div><div><b>投稿状态</b><p>' + escape(p.submission.status) + '</p></div></div>' +
    (p.submission.note ? '<p class="soft preserve">' + escape(p.submission.note) + '</p>' : '') +
    (p.guidedReview && !data.checks?.review?.approved ? '<p class="detail">' + escape(data.waits.archive ||
      '等待当前稿件的内审判断。') + '</p>' : '') +
    '<div class="row wrap">' + button('导出研究包', 'export', 'primary') + button('校验研究包', 'verify', 'ghost') +
    (data.lastExport ? button('打开导出目录', 'openExport', 'ghost') : '') + '</div>' +
    (data.lastExport ? '<p class="detail break">' + escape(data.lastExport) + '</p>' : ''), button('登记投稿或返修', 'submission', 'ghost')) +
    card('研究参与记录', p.contributions.length ? '<ol class="timeline">' + p.contributions.map(item =>
      '<li><span class="timeline-dot"></span><div><strong>' + escape(item.actor + ' · ' + (stageOf(item.stage)?.short || '研究')) +
      '</strong><p>' + escape(item.text) + '</p><time>' + escape(time(item.at)) + '</time></div></li>').join('') + '</ol>' :
      none('等待实际参与', '方法组合、改稿和导师回复会自动落在这里。'), button('＋ 参与记录', 'contribution', 'ghost'));
}

function calculationPanel(dataset, p) {
  const calculation = dataset.calculation;
  const evidence = p.evidence.find(item => item.id === calculation.evidenceId);
  return card('计算依据', '<div class="calculation-formula"><code>' + escape(calculation.formula) + '</code></div>' +
    '<div class="facts"><div><b>原始输入</b><p>' + escape(calculation.inputName) + '</p></div><div><b>结果列</b><p>' +
    escape(calculation.column + ' · ' + calculation.unit) + '</p></div><div><b>通过 / 排除</b><p>' +
    digits(calculation.valid) + ' / ' + digits(calculation.missing) + ' 行</p></div></div>' +
    '<p class="detail break">原始文件 SHA-256 <code>' + escape(calculation.inputDigest) + '</code></p>' +
    (calculation.assumptions ? '<p class="preserve">' + escape(calculation.assumptions) + '</p>' : '') +
    '<div class="row wrap">' +
    (evidence ? button(evidence.title, 'readEvidence', 'ref', evidence.id) : '<p class="detail">公式出处待登记。</p>') +
    '</div>', button('核对复算', 'checkCalculation', 'ghost', dataset.id));
}

function pointTable(figure) {
  const col = (name, unit) => escape(name + (unit ? ' (' + unit + ')' : ''));
  const value = number => Number(number.toPrecision(10));
  return '<div class="table-scroll result-table"><table><caption>工况结果</caption><thead><tr><th>CSV 行</th><th>' +
    col(figure.x, figure.xUnit) + '</th><th>' + col(figure.y, figure.yUnit) + '</th>' +
    (figure.compareY ? '<th>' + col(figure.compareY, figure.yUnit) + '</th>' : '') + '</tr></thead><tbody>' +
    figure.points.map(point => '<tr><td>' + point.row + '</td><td>' + value(point.x) + '</td><td>' +
      value(point.y) + '</td>' + (figure.compareY ? '<td>' + value(point.compare) + '</td>' : '') +
      '</tr>').join('') + '</tbody></table></div>';
}

const stagePages = { topic: topicPage, method: methodPage, figure: figurePage, writing: writingPage, review: reviewPage, archive: archivePage };

function stagePage(stage, p) {
  const acceptedOutput = accepted(stage.id);
  return hero(stage.code, stage.title, stage.text,
    acceptedOutput ? tag('已交接 · ' + acceptedOutput.id, 'green') : tag('待生成阶段成果')) +
    lab.stageTools(stage.id) +
    (!acceptedOutput && data.waits?.[stage.id] ?
      '<div class="stage-wait" role="status"><strong>待补材料</strong><span>' + escape(data.waits[stage.id]) + '</span></div>' : '') +
    (stage.id === 'topic' ? readingPanel(p) + literatureAtlas(p) : '') +
    '<div class="stage-grid"><div class="stage-main">' + stagePages[stage.id](p) +
    '</div><div class="stage-inspector">' + sessions(p, stage) + (acceptedOutput ? card('当前交接', artifactPanel(acceptedOutput)) : '') +
    '</div></div>';
}

function modulesPage() {
  if (!catalog) return hero('本地扩展', '模块库', '正在读取两轮案例…');
  const query = ui.query.toLowerCase();
  const items = catalog.cases.filter(item => (ui.filter === 'all' || ui.filter === item.stage) &&
    (!query || [item.repo, ...item.rounds.map(round => round.ability)].join(' ').toLowerCase().includes(query)));
  const skills = data.skills.filter(item => (ui.filter === 'all' || ui.filter === item.stage) &&
    (!query || [item.name, item.role, item.repo, item.summary].join(' ').toLowerCase().includes(query)));
  const table = items.slice(ui.page * 24, (ui.page + 1) * 24);
  return hero('研究工具', '模块库', '每阶段可设一项主技能和两项辅助技能。切换后，使用到该阶段的项目需重新生成下游成果。', button('＋ 加载本地 Skill', 'installSkill', 'primary')) +
    '<div class="filterbar"><label aria-label="阶段"><select data-change="moduleFilter">' +
    [['all', '全部阶段'], ...stages.map(stage => [stage.id, stage.title]), ['shared', '横向能力']].map(([value, label]) => option(value, label, ui.filter)).join('') +
    '</select></label><label class="search-input"><input id="module-query" data-change="moduleSearch" type="search" value="' +
    escape(ui.query) + '" placeholder="按项目或能力搜索，按 Enter" aria-label="搜索案例"></label></div>' +
    card('已装配 Skill', '<div class="skill-grid">' + (skills.length ? skills.map(item =>
      '<article class="skill-card"><div class="row wrap">' + tag(stageOf(item.stage).short) +
      (item.active ? tag('主技能', 'green') : item.supporting ? tag('辅助中', 'green') : '') +
      '</div><h3>' + escape(item.role || item.name) + '</h3>' + (item.summary ? '<p>' + escape(item.summary) + '</p>' : '') +
      '<p class="detail">' + escape(item.role ? item.name + ' · ' : '') + escape(item.repo || '本地侧载') + '</p><p class="detail">' +
      escape(item.stars ? '★ ' + digits(item.stars) + ' · ' : '') + escape(item.license) + ' · <code>' +
      escape(item.revision.slice(0, 10)) + '</code></p><div class="row wrap">' +
      button('查看指令', 'skillSource', 'text', item.id) + (item.url ? button('打开仓库', 'openUrl', 'text', item.url) : '') +
      (item.active ? '' : button('设为主技能', 'activateSkill', 'secondary', item.id) +
        button(item.supporting ? '移除辅助' : '加入辅助', 'supplementSkill', 'ghost', item.id)) + '</div></article>').join('') :
        none('该类别没有装配的 Skill')) + '</div>',
      '<span class="detail">共 ' + skills.length + ' 项 · 模型会话读取指令节选</span>') +
    card('两轮案例', '<div class="table-scroll"><table><thead><tr><th>仓库</th><th>Star 快照</th><th>阶段</th><th>可复用能力</th><th>轮次</th></tr></thead><tbody>' +
      table.map(item => {
        const latest = item.rounds.at(-1);
        return '<tr><td>' + button(item.repo, 'caseDetail', 'text', item.repo) + '</td><td>' + digits(item.stars) +
          '</td><td>' + escape(stageOf(item.stage)?.short || '横向能力') + '</td><td>' + escape(latest.ability) + '</td><td>' +
          escape(item.rounds.map(round => round.id).join(' / ')) + '</td></tr>';
      }).join('') + '</tbody></table>' + (!table.length ? none('没有匹配案例') : '') + '</div><div class="pagination">' +
      button('上一页', 'page', 'ghost', '-1', ui.page === 0 ? 'disabled' : '') +
      '<span>' + (ui.page + 1) + ' / ' + Math.max(1, Math.ceil(items.length / 24)) + '</span>' +
      button('下一页', 'page', 'ghost', '1', (ui.page + 1) * 24 >= items.length ? 'disabled' : '') + '</div>',
      '<span class="detail">' + items.length + ' 项 · ' + escape(catalog.snapshot) + '</span>');
}

function settings() {
  const tab = (key, title) => button(title, 'settingsTab', 'settings-tab', key,
    'role="tab" aria-selected="' + (ui.settingsTab === key) + '" aria-controls="settings-panel"');
  return '<div class="settings-page"><header class="settings-header"><h1>设置</h1>' +
    '<div role="tablist" aria-label="设置分类">' + tab('appearance', '外观') + tab('models', '模型连接') + tab('collaboration', 'AI 协作') + '</div></header>' +
    '<div id="settings-panel" role="tabpanel">' +
    (ui.settingsTab === 'appearance' ? appearancePanel(conversationSample(),ui.displayDraft || data.settings.display,data.island?.material) : ui.settingsTab==='collaboration'?collaborationPanel(ctx):modelSettings()) + '</div></div>';
}

function modelSettings() {
  const selected = data.project?.provider || 'local';
  const choose = value => data.project ? (chosen(value, selected) || button('用于当前项目', 'provider', 'secondary', value)) : '';
  return hero('项目设置', '模型连接', '切换当前项目的执行方式。连接测试只发送一条空白样例。') +
    '<div class="provider-grid">' +
    card('本地基础自动化', '<p>读取本地材料、记录交接、运行 CSV 出图并生成结构化候选稿。</p><div class="row">' + choose('local') + '</div>') +
    card('本机模型', '<p>连接本机已经运行的模型服务。用它讨论方向、复核证据、分析可行性。</p>' +
      (data.project?.inference ? '<p class="detail break">' + escape(data.project.inference.model) + ' · 127.0.0.1:' +
        escape(String(data.project.inference.port)) + '</p>' : '') +
      (data.project ? '<div class="row wrap">' + chosen('loopback',selected) +
        button(selected === 'loopback' ? '更换模型' : '连接本机模型','pairModel','secondary') +
        (selected === 'loopback' ? button('测试连接','checkProvider','ghost','loopback') : '') + '</div>' :
        '<p class="detail">新建或打开项目后可连接。</p>')) +
    card('ChatGPT · Codex CLI', '<p>通过已登录本机的 Codex CLI 自动执行。可先在终端运行 codex login，再检测登录。</p>' +
      '<p class="detail">' + escape(data.settings.account || '可先检查 ChatGPT 登录状态。') + '</p><p class="detail break">' +
      escape(data.settings.codex || '自动检测本机安装') + '</p><div class="row wrap">' + button('检测登录', 'checkLogin', 'ghost') +
      button('测试连接', 'checkProvider', 'ghost', 'codex') + button('选 CLI 路径', 'chooseCodex', 'text') + choose('codex') + '</div>') +
    card('DeepSeek API', '<p>使用本机 Key，项目选择此服务后才发送该阶段的研究摘要。Key 使用系统密钥保护。</p>' +
      '<p class="detail">' + escape(data.settings.model) + ' · ' + (data.settings.deepseek ? '已有 Key' : '待配置 Key') +
      '</p><div class="row wrap">' + button('配置 API Key', 'model', 'ghost') +
      button('测试连接', 'checkProvider', 'ghost', 'deepseek') + choose('deepseek') + '</div>') +
    card('Claude Code · 本机交接', '<p>从阶段会话复制任务，在官方 Claude Code 客户端运行，再回填 JSON 成果。</p>' +
      '<p class="detail">' + escape(data.settings.claudeAccount || '在官方客户端登录 Claude 账号后使用订阅。') +
      '</p><div class="row wrap">' + button('检测本机登录', 'checkClaude', 'ghost') +
      (data.project ? button('进入阶段会话', 'navigate', 'secondary', 'topic') : '') + '</div>') + '</div>' +
    card('本地工作区', '<p class="detail break">' + escape(data.settings.researchPath) + '</p><div class="row wrap">' +
      button('打开本机目录', 'openLocalLibrary', 'ghost') + button('设置联想与看板', 'workspaceSettings', 'secondary') +
      (data.settings.board ? button('打开团队看板', 'openBoard', 'text') : '') + '</div>') +
    card('关于 SciFlow', '<p>界面使用 HarmonyOS Sans SC Black。字体版权 © 2021 Huawei Device Co., Ltd.</p>');
}
function chosen(value, selected) { return value === selected ? tag('当前项目', 'green') : ''; }

function render(keepScroll = true) {
  if (ui.view==='manuscript') {
    if (!data.settings.writing.enabled) ui.view='writing';
    else if (data.project) ui.openWriter=data.project.id;
  }
  const editing = ui.view === 'settings' && ui.settingsTab === 'appearance';
  if (editing) paintAppearance(data.settings.appearance);
  else resetAppearance(data.settings.appearance);
  shell.paintDisplay();
  const previous = captureChat() || (ui.view==='conversation'?ui.heldChat:null);
  const main = document.querySelector('#main');
  const scroll = keepScroll ? main?.scrollTop ?? 0 : 0;
  const p = data.project;
  const stage = stageOf(ui.view);
  const content = ui.view==='manuscript' && p ? '' : ui.view === 'knowledge' ? studio.knowledge(data, ui) : ui.view === 'team' ? studio.claimTeam(data, ui) :
    ui.view === 'webBoard' ? boardUi.view(data) : ui.view === 'modules' ? modulesPage() : ui.view === 'settings' ? settings() :
    p ? lab.page(ui.view) ?? (ui.view === 'conversation' ? conversation(data, ui, artifactPanel) :
      stage ? stagePage(stage, p) : overview(p)) : landing();
  paintWorkspace(root, { view: ui.view, content, project: p, projects: data.projects, job: data.job,
    version: data.version, ui, ctx, settings:data.settings,island:data.island, drawer:p ? lab.drawer() : '' });
  lab.attach();
  if (editing) editAppearance(root.querySelector('#appearance-editor'), () => data.settings.appearance);
  if (p && ui.view === 'conversation') attachChat(previous, data, call, error => feedback({ type: 'error', text: error.message }));
  root.setAttribute('aria-busy', 'false');
  document.querySelector('#main').scrollTop = scroll;
  if (p && ui.view === 'overview') requestAnimationFrame(() => traceCanvas(root, p));
  if (ui.view === 'figure') {
    const figure = accepted('figure')?.body.figure;
    const canvas = document.querySelector('#chart');
    if (figure && canvas) {
      const points = drawPlot(canvas, figure);
      lab.connectPlot(canvas,p.selected.figure,points);
      canvas.addEventListener('pointermove', event => {
        const rect = canvas.getBoundingClientRect();
        const xpos = (event.clientX - rect.left) * canvas.width / rect.width;
        const ypos = (event.clientY - rect.top) * canvas.height / rect.height;
        const closest = closestPoint(points, xpos, ypos);
        document.querySelector('#point-info').textContent = '数据行 ' + closest.row + ' · ' + figure.x + ' = ' + closest.x +
          ' · ' + (closest.series ?? figure.y) + ' = ' + closest.y;
      });
    }
  }
  feedback(data.notice);
}

const field = (name, label, value = '', options = {}) => {
  const control = options.choices ? formSelect(name, options.choices, value) : options.area ?
    '<textarea name="' + name + '" rows="' + (options.rows || 4) + '"' + (options.required ? ' required' : '') + '>' +
      escape(value) + '</textarea>' :
    '<input name="' + name + '" type="' + (options.type || 'text') + '" value="' + escape(value) + '"' +
      (options.required ? ' required' : '') + (options.placeholder ? ' placeholder="' + escape(options.placeholder) + '"' : '') +
      (options.type === 'password' ? ' autocomplete="off"' : '') + '>';
  return '<label class="field">' + escape(label) + control + '</label>';
};
const check = (name, label, checked) => '<label class="check"><input name="' + name + '" type="checkbox"' +
  (checked ? ' checked' : '') + '>' + escape(label) + '</label>';
const fieldPair = (...fields) => '<div class="field-grid">' + fields.join('') + '</div>';
const submitTo = (action, extra = {}) => async form => call(action, { ...form, ...extra });
const studio = studioViews({ escape, button, tag, none, hero, card, field, fieldPair, check });
const ctx = { get data() { return data; }, get p() { return data.project; }, ui, root, modal, escape, button, tag,
  none, hero, card, field, fieldPair, check, time, digits, option, accepted, output, formDialog, readDialog, feedback,
  navigate, render, call, handle, stageOf };
const shell = workspaceShell(ctx);
const lab = workbench(ctx);
const boardUi = boardClientView({ escape, button, tag, none, hero, card, field, fieldPair, check, time });

async function findAssociations(form) {
  if (ui.localSearch) return;
  ui.localSearch = true;
  feedback({ type: 'info', text: '正在本机检索知识库。' });
  try {
    ui.association = await call('associateKnowledge', form);
    navigate('knowledge');
  } finally { ui.localSearch = false; }
}

function showKnowledgeEntry(item) {
  const origin = item.source?.projectId && data.projects.find(project => project.id === item.source.projectId);
  return readDialog(item.title, '<div class="row wrap">' +
    (item.citation ? tag(item.citation) : '') + (origin ? tag(origin.name) : '') + '</div>' +
    (item.source?.excerpt ? '<div class="soft"><strong>' + escape(item.source.locator) + ' · ' +
      escape(item.source.tags.join(' / ')) + '</strong><blockquote>' + escape(item.source.excerpt) + '</blockquote></div>' : '') +
    '<pre class="studio-note">' + escape(item.text) + '</pre>' +
    (item.boundary ? '<p>适用条件　' + escape(item.boundary) + '</p>' : '') +
    '<div class="row wrap">' + button('编辑条目', 'knowledgeEdit', 'secondary', item.id) +
    (item.origin === 'file' ? button('打开本机原件', 'openKnowledgeFile', 'ghost', item.id) : '') +
    (item.origin === 'file' && data.project && !item.archived ? button('提取到当前课题', 'readLibrary', 'secondary', item.id) : '') +
    (origin ? button('回到来源项目', 'knowledgeOrigin', 'ghost', item.id) : '') +
    button(item.archived ? '恢复条目' : '归档条目', 'archiveKnowledge', 'text', item.id) + '</div>', true);
}

function formDialog(title, content, submit, options = {}) {
  modal.classList.toggle('wide', !!options.wide);
  paintDialog(modal, { title, content, description: options.text, submitLabel: options.submit || '保存', instance: ++dialogInstance });
  const form = modal.querySelector('form');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton.disabled) return;
    submitButton.disabled = true;
    form.querySelector('.form-error').textContent = '';
    try {
      const result = await submit(Object.fromEntries(new FormData(form)));
      if (result !== false && modal.contains(form)) modal.close();
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  });
  if (!modal.open) modal.showModal();
  return form;
}

function readDialog(title, body, wide = false) {
  modal.classList.toggle('wide', wide);
  paintDialog(modal, { title, content: body, instance: ++dialogInstance });
  if (!modal.open) modal.showModal();
}

async function showClaudeHandoff(id) {
  const prompt = await call('readClaude', { id });
  readDialog('Claude Code 任务交接', '<p>打开本机终端里的 Claude Code，复制任务并粘贴。完成后回填它返回的 JSON。</p>' +
    '<div class="row wrap">' + button('复制任务', 'copyClaude', 'primary', id) +
    button('回填结果', 'importClaude', 'secondary', id) + '</div><pre>' + escape(prompt) + '</pre>', true);
}

function changeNewProject() {
  formDialog('新建研究项目',
    field('name', '项目名称', '', { required: true }) +
    fieldPair(field('route', '研究入口', 'A', { choices: [['A', 'A · 已有题目'], ['B', 'B · 从研究方向开始']] }),
      field('actor', '研究者姓名或角色', '研究者')) +
    field('question', '研究问题（有题入口）') + field('scope', '领域或研究边界', '', { area: true, rows: 3 }) +
    field('hypothesis', '可证伪论断（可稍后填写）', '', { area: true, rows: 3 }) +
    check('learning', '启用学习路径，在选题、实验和归档时由本人作答', true) +
    check('guided', '在证据筛选和内审时确认关键判断', true) +
    writingExercises()+'<div class="row wrap">' + referenceButton()+button('使用列车过桥自动研究', 'trainStudy','text') + '</div>', async form => {
      await call('newProject', form);
      navigate('topic');
    }, { submit: '创建项目' });
}

function changeTopic(p) {
  formDialog('研究问题与检索边界',
    field('question', '研究问题', p.question) + field('scope', '领域或研究边界', p.scope, { area: true, rows: 3 }) +
    field('hypothesis', '可证伪论断和失败条件', p.hypothesis, { area: true, rows: 4 }) +
    (p.route === 'B' ? field('t5', 'T5 导师对齐', p.t5, { choices: [['', '待记录'], ['确认题面', '确认题面'], ['补证', '补证'], ['退回重提', '退回重提']] }) : '') +
    field('topicNote', '查新结果、导师意见或其他说明', p.topicNote, { area: true, rows: 4 }), submitTo('topic'), { wide: true });
}

function changeSearch(plan) {
  formDialog('文献检索范围',
    field('queries', '检索词，每行一轮', plan.queries, { area: true, rows: 4 }) +
    field('titleFocus', '题名关键词（可选，优先展示题名匹配）', plan.titleFocus) +
    fieldPair(field('from', '最早年份', plan.from, { type: 'number' }), field('to', '最晚年份', plan.to, { type: 'number' })) +
    fieldPair(field('rounds', '最多检索轮数（1–6）', plan.rounds, { type: 'number' }),
      field('perRound', '单轮文献上限（2–20）', plan.perRound, { type: 'number' })) +
    field('stopReason', '收口理由，继续检索时留空', plan.stopReason, { area: true, rows: 2 }) +
    check('online', '自动推进时联网发送以上检索词', plan.online) +
    check('open', '优先开放获取索引（OpenAlex、Semantic Scholar 等）', plan.open ?? true) +
    check('read', '检索后自动访问公开正文，提取并回查证据卡', plan.read ?? true) +
    check('screen', '自动初筛，仅纳入可回查的原文', data.project.autoScreen ?? true) +
    check('machineArchive', '开启自动初筛并通过核验后，允许自动归档本地候选稿', data.project.machineArchive), submitTo('searchPlan'),
    { text: '按轮保存查询词、命中数、新增数。连续两轮没有新增时停止。' });
}

function changeEvidence(paper) {
  formDialog('登记原文证据',
    field('title', '论文或数据来源', paper?.title, { required: true }) +
    fieldPair(field('url', '来源链接', paper?.url), field('doi', 'DOI（如有）', paper?.doi)) +
    fieldPair(field('locator', '页码、图号或段落', '', { required: true }),
      field('relation', '与论断关系', '支持', { choices: ['支持', '反证', '方法', '背景'].map(item => [item, item]) })) +
    field('excerpt', '原文片段', '', { area: true, required: true }) +
    check('attach', '附上本机 PDF、TXT 或 Markdown 原件'), submitTo('evidence', { paperId: paper?.id || '' }), { wide: true });
}

function changeAgent(stage) {
  const p = data.project;
  const options = [['', '独立新会话'], ...p.sessions.map(item => [item.id, item.name + ' · ' + stageOf(item.stage).short])];
  formDialog('新建 Agent 会话', field('stage', '研究阶段', stage, { choices: stages.map(item => [item.id, item.title]) }) +
    field('name', '会话名称', '独立研究分支', { required: true }) +
    field('parentId', '来源会话', '', { choices: options }) +
    field('inherit', '记忆范围', 'none', { choices: [['none', '不继承摘要'], ['summary', '继承上游最近成果的摘要']] }), async form => {
      const id = await call('session', { ...form, projectId: p.id });
      ui.agents[form.stage] = id;
      ui.chatStage = form.stage;
      navigate(ui.view === 'conversation' ? 'conversation' : form.stage);
    });
}

function changeLink(p) {
  if (p.methods.length < 2) throw new Error('建立两张方法卡后即可连线。');
  const choices = p.methods.map(item => [item.id, item.title + ' · ' + (item.outputUnit || item.inputUnit || '单位待填')]);
  return formDialog('S5 · 连线方法卡',
    fieldPair(field('from', '上游输出', p.methods[0].id, { choices }),
      field('to', '下游输入', p.methods[1].id, { choices })) +
    field('reason', '你的组合依据', p.demo ? '同一测试工况下得到的成对误差可直接交给误差评估。' : '', { area: true, rows: 3, required: true }) +
    field('test', '最小验证或失败条件', p.demo ? '逐行确认温度对齐和单位为 mm，出现缺失或不一致时退出该对照。' : '', { area: true, rows: 3, required: true }) +
    field('exception', '变量或单位不一致时说明映射方式'), submitTo('link'), { submit: '建立连线' });
}

function changePlot(p, comparison = false) {
  const datasets = currentDatasets(p).filter(item => item.numeric.length >= 2);
  if (!datasets.length) throw new Error('先登记至少含两个数值列的 CSV。');
  const dataset = datasets.find(item => item.id === ui.plotData) ?? datasets.find(item => item.id === p.plot?.dataId) ?? datasets[0];
  ui.plotData='';
  if (p.plot?.dataId!==dataset.id) p={...p,plot:null};
  const columns = dataset.numeric.map(key => [key, key]);
  const form = formDialog(comparison ? '按横轴切分高低组' : '选择数据与绘图列',
    field('dataId', '原始数据', dataset.id, { choices: datasets.map(item => [item.id, sourceNames[item.kind] + ' · ' + item.name]) }) +
    fieldPair(field('x', '横轴列', p.plot?.x || dataset.numeric[0], { choices: columns }),
      field('y', '纵轴列', p.plot?.y || dataset.numeric[1], { choices: columns })) +
    fieldPair(field('xUnit', '横轴单位', p.plot?.xUnit), field('yUnit', '纵轴单位', p.plot?.yUnit)) +
    (comparison ? field('minGroup', '三分位切分的最小组样本量', p.plot?.comparison?.minGroup ?? 5, { type: 'number', required: true }) :
      field('mark', '图型', p.plot?.mark ?? 'line', { choices: [['line', '折线（原始行序）'], ['scatter', '散点'], ['bar', '柱状图（最多 40 组）']] }) +
      field('compareY', '并列柱对照列 · 与纵轴同单位', p.plot?.compareY, { choices: [['', '单系列'], ...columns] })),
    comparison ? async values => { await call('compare', values); await call('run', { stage: 'figure', autoPick: true }); } :
      submitTo('plot'), comparison ? { submit: '计算并出图', text: '按配对行的横轴三分位比较两端。结果附四分位切点敏感性检查。' } : {});
  if (!comparison) {
    const toggle = () => { form.elements.compareY.disabled = form.elements.mark.value !== 'bar'; };
    form.elements.mark.addEventListener('change', toggle);
    toggle();
  }
  form.elements.dataId.addEventListener('change', () => {
    const selected = datasets.find(item => item.id === form.elements.dataId.value);
    const opts = selected.numeric.map(key => option(key, key)).join('');
    form.elements.x.innerHTML = opts;
    form.elements.y.innerHTML = opts;
    if (!comparison) form.elements.compareY.innerHTML = option('', '单系列') + opts;
    form.elements.y.selectedIndex = 1;
    form.elements.xUnit.value = '';
    form.elements.yUnit.value = '';
  });
}

function changeDerivation(p) {
  const datasets = currentDatasets(p).filter(item => item.numeric.length);
  if (!datasets.length) throw new Error('先登记含数值列的原始 CSV。');
  const dataset = datasets.at(-1);
  const columnOptions = ds => ds.numeric.map(name => [name, name]);
  const tip = ds => '可引用的数值列：' + ds.numeric.map(name => '[' + name + ']').join('、');
  const form = formDialog('逐行计算结果列',
    field('dataId', '输入 CSV', dataset.id, { choices: datasets.map(ds => [ds.id, ds.name]) }) +
    '<p class="detail" data-columns>' + escape(tip(dataset)) + '</p>' +
    field('formula', '计算式', '', { rows: 2, area: true, required: true, placeholder: '例如 [长度] * [宽度]' }) +
    fieldPair(field('column', '结果列名', '', { required: true }), field('unit', '结果单位', '', { required: true })) +
    fieldPair(field('x', '结果图横轴列', dataset.numeric[0], { choices: columnOptions(dataset) }),
      field('xUnit', '横轴单位', '', { required: true })) +
    field('evidenceId', '公式出处', '', { choices: [['', '待补充出处'], ...p.evidence.map(item => [item.id, item.title])] }) +
    field('assumptions', '计算前提与适用范围', '', { area: true, rows: 2 }),
    submitTo('derive'), { wide: true, submit: '计算并选择结果列',
      text: '用方括号引用 CSV 列，支持 + − * / ^ 和括号。输入文件保持原样。' });
  form.elements.dataId.addEventListener('change', () => {
    const selected = datasets.find(item => item.id === form.elements.dataId.value);
    form.elements.x.innerHTML = columnOptions(selected).map(([name]) => option(name, name)).join('');
    form.elements.xUnit.value = '';
    form.querySelector('[data-columns]').textContent = tip(selected);
  });
}

function changeDraft(p) {
  formDialog('编辑稿件与引用版本',
    field('title', '论文标题', p.draft.title || p.question || p.name) +
    field('purpose', '实验职责与对照依据（供内审）', p.draft.purpose, { area: true, rows: 2 }) +
    field('abstract', '摘要', p.draft.abstract, { area: true, rows: 4 }) +
    field('keywords', '关键词（分号分隔）', p.draft.keywords) + p.draft.sections.map(section =>
    '<div class="editor-block">' + field(section.key, sectionNames[section.key], section.text, { area: true, rows: 5 }) +
    field(section.key + 'Refs', '证据 / 产物 ID，逗号分隔', section.refs.join(', ')) + '</div>').join('') +
    field('conclusion', '结论', p.draft.conclusion, { area: true, rows: 3 }),
    submitTo('draft'), { wide: true, submit: '保存新版本' });
}

function findArtifact(id) {
  const item = output(id);
  const session = data.project.sessions.find(agent => agent.id === id || agent.id === item?.sessionId);
  if (!item && session) { ui.agents[session.stage] = session.id; navigate(session.stage); }
  else if (item) { ui.view = 'overview'; ui.focus = id; render(false); document.querySelector('.artifact-detail')?.scrollIntoView({ block: 'nearest' }); }
  else throw new Error('当前项目没有这个产物 ID。');
}

async function handle(name, id, fileId) {
  if (['labFold','labScheme','labDrawer','labClips'].includes(name)) return shell.handle(name);
  if (name.startsWith('lab')) return lab.handle(name,id,fileId);
  const p = data.project;
  const stage = stageOf(ui.view === 'conversation' ? ui.chatStage : ui.view)?.id || 'topic';
  switch (name) {
    case 'navigate': if (id === 'modules' && !catalog) catalog = await call('catalog'); navigate(id); return;
    case 'closeDialog': modal.close(); return;
    case 'settingsTab': ui.settingsTab = id; render(false); return;
    case 'toggleContinuous': {
      const settings=data.settings.writing;
      return call('writing',{op:'settings',settings:{...settings,continuous:!settings.continuous}});
    }
    case 'writeCard':
    case 'writeClip':
    case 'writeRow':
    case 'writePoint':
    case 'writeDataset':
    case 'writeComment':
    case 'writeHere': {
      if (!p || !data.settings.writing.enabled) throw new Error('请先在 AI 协作设置中启用写作。');
      const target={section:'results',nonce:Date.now(),from:ui.view,scroll:document.querySelector('#main')?.scrollTop||0};
      if (name==='writeCard') {
        const card=p.evidence.find(x=>x.id===id);
        target.section=card?.relation==='反证'?'discussion':'introduction';
        target.material={kind:'card',id,relation:card?.relation==='反证'?'counter':'support'};
      } else if (name==='writeClip') {
        const clip=p.clips?.find(x=>x.id===id);
        if (!clip) throw new Error('找不到该材料。');
        target.material={kind:'clip',id,relation:clip.type==='counter'?'counter':'support'};
        target.section=clip.type==='counter'?'discussion':clip.datasetId?'results':'introduction';
      } else if (name==='writeComment') {
        const comment=p.comments.find(x=>x.id===id);
        if (!comment) throw new Error('该意见已变化，请重新选择。');
        target.commentId=id;
        target.section=comment.section;
      } else if (name==='writeHere') target.section=id||'results';
      else {
        const figure=p.artifacts.find(a=>a.id===(name==='writePoint'?id:p.selected.figure))?.body.figure;
        const dataset=p.datasets.find(d=>d.id===(name==='writePoint'?figure?.dataId:id));
        if (!dataset?.numeric?.length) throw new Error('请在数据中选择有效的数值列。');
        const columns=figure && [figure.y,figure.x].every(k=>dataset.numeric.includes(k)) ? [figure.y,figure.x] : dataset.numeric.slice(0,2);
        target.material=name==='writeDataset'?{kind:'peak',id,columns}:
          {kind:name==='writePoint'?'point':'row',id,columns,row:Number(fileId)};
      }
      if (modal.open) {
        if (name==='writeClip') target.returnTo=['labClipDetails',id];
        if (name==='writePoint') target.returnTo=['labWritingPoint',id,fileId];
        if (name==='writeRow') target.returnTo=['labRow',id,fileId];
        modal.close();
      }
      if (target.from==='conversation') {
        target.chatStage=ui.chatStage;
        target.session=document.querySelector('.conversation')?.dataset.chatSession;
        target.position=captureChat();
      }
      ui.writeTarget=target;
      return navigate('manuscript');
    }
    case 'returnFromWriter': {
      const target=ui.writeTarget;
      if (!target?.from) return;
      delete ui.writeTarget;
      if (target.from==='conversation') {
        ui.chatStage=target.chatStage;
        if (target.session) ui.agents[ui.chatStage]=target.session;
        ui.heldChat=target.position;
      }
      navigate(target.from);
      document.querySelector('#main').scrollTop=target.scroll;
      if (target.returnTo) return handle(...target.returnTo);
      return;
    }
    case 'cancelTheme': ui.displayDraft=null; resetAppearance(data.settings.appearance); render(); return;
    case 'saveTheme': {
      const draft = appearanceDraft(data.settings.appearance);
      await call('saveAppearance', { ...draft, display:ui.displayDraft || data.settings.display });
      ui.displayDraft=null;
      data.settings.appearance = draft;
      resetAppearance(draft);
      render();
      feedback({ type: 'success', text: '外观已保存。' });
      return;
    }
    case 'previewSessionFile': {
      const file = await call(name, { artifactId: id, fileId });
      const raw = '<pre class="file-preview">' + escape(file.text) + '</pre>';
      const preview = file.table ? '<div class="table-scroll attachment-grid"><table><thead><tr>' +
        file.table.columns.map(column => '<th>' + escape(column) + '</th>').join('') +
        '</tr></thead><tbody>' + file.table.rows.map(row => '<tr>' +
          row.map(cell => '<td>' + escape(cell) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div><details><summary>原文预览</summary>' + raw + '</details>' : raw;
      return readDialog(file.name, '<div class="row wrap">' + tag(file.label) +
        '<span class="detail">' + digits(file.size) + ' 字节' + (file.table ?
          ' · 预览前 ' + file.table.rows.length + ' 行，共 ' + file.count + ' 行' : file.truncated ? ' · 已截取开头，下载可查看全文' : '') +
        '</span>' + button('下载原件', 'downloadSessionFile', 'secondary', id, 'data-file="' + escape(fileId) + '"') +
        '</div>' + preview, true);
    }
    case 'downloadSessionFile':
      if (await call(name, { artifactId: id, fileId })) feedback({ type: 'success', text: '附件已保存。' });
      return;
    case 'windowControl': return call('windowControl', { id });
    case 'dismiss': await call('clearNotice'); return;
    case 'trainStudy': return trainDialog();
    case 'unlinkFolder': return call(name);
    case 'syncFolder':
    case 'linkFolder':
      return formDialog(name === 'linkFolder' ? '关联 PDF 目录' : '重新扫描本地文献',
        (name === 'linkFolder' ? check('matchedOnly', '只补齐当前项目的已有题录，跳过不匹配的文件', !!p.papers.length) : '') +
        check('screen', '按原文定位自动初筛，保留手动排除与暂缓决定', p.autoScreen !== false) +
        check('resume', '入库后继续自动推进，沿用项目的检索与模型设置', true), submitTo(name),
        { submit: name === 'linkFolder' ? '选择目录' : '开始核验',
          text: '本次启动期间，每次自动推进都会先扫描目录与子目录。已入库的副本会跳过。所选原件保存在本机，继续推进时外部模型可能接收摘录。' });
    case 'readOnline':
    case 'readFiles':
    case 'readLibrary':
      return formDialog('批量阅读与引用',
        check('screen', '按原文定位自动初筛。保留手动排除、暂缓和未获正文的记录。', true) +
        check('resume', '入库后继续自动推进', true), submitTo('readBatch', {
          files: name === 'readFiles' ? 'on' : '', library: name === 'readLibrary' ? 'on' : '', entryId: id }),
        { submit: name === 'readFiles' ? '选择文献' : '开始核验',
          text: name === 'readOnline' ? '优先匹配本地文献，缺失时通过 DOI、公开索引与出版机构读取可用正文。' :
            name === 'readLibrary' ? '在本机匹配已导入且未归档的文件。' : '可多选 PDF 或文本资料。原件在本机保留。' });
    case 'new': changeNewProject(); return;
    case 'writingExample': {
      if (ui.loadingExample) return;
      ui.loadingExample=true;
      try {
        if (modal.open) modal.close();
        feedback({type:'info',text:'正在打开独立练习项目…'});
        await call(name,{kind:id});
        feedback(null);
        navigate('manuscript');
      } finally {ui.loadingExample=false;}
      return;
    }
    case 'openReference': {
      if (modal.open) modal.close();
      feedback({type:'info',text:'正在核对 20 份参考文件和仿真数据…'});
      await call('reference');
      feedback(null);
      navigate('reference');
      return;
    }
    case 'demo': await call('demo'); navigate('overview'); return;
    case 'openWindow': return call(name, { view: id });
    case 'workspaceSettings': return formDialog('本地工作区与看板',
      field('threshold', '默认联想最低分', data.settings.threshold, { type: 'number' }) +
      field('board', '团队看板地址（可留空）', data.settings.board), submitTo('saveWorkspaceSettings'),
    { text: '看板在浏览器中打开。SciFlow 在系统应用数据目录保存科研资料。' });
    case 'openLocalLibrary':
    case 'openBoard': return call(name);
    case 'pairWebBoard': return formDialog('连接网页看板', boardUi.pairForm(data),
      submitTo('connectWebBoard'), { submit: '申请配对', wide: true });
    case 'pauseWebBoard': return call(name, { paused: id === 'pause' });
    case 'disconnectWebBoard': return formDialog('断开设备连接',
      '<p>设备会停止接单，已保存的本机产物可继续查看。</p>',
      submitTo(name), { submit: '断开连接' });
    case 'openConnectedBoard':
    case 'webBoardRunsFolder': return call(name);
    case 'webBoardRun': return readDialog('本机运行结果', boardUi.run(await call(name, { id })), true);
    case 'importKnowledge': {
      const item = await call(name);
      if (item) showKnowledgeEntry(await call('knowledgeEntry', { id: item }));
      return;
    }
    case 'knowledgeNew':
      return formDialog('添加本地知识', studio.knowledgeForm(), submitTo('saveKnowledge'), { wide: true, submit: '保存到本机' });
    case 'knowledgeEdit': {
      const item = await call('knowledgeEntry', { id });
      return formDialog('编辑本地知识', studio.knowledgeForm(item), submitTo('saveKnowledge', { id }),
        { wide: true, submit: '保存修改' });
    }
    case 'knowledgeDetail': return showKnowledgeEntry(await call('knowledgeEntry', { id }));
    case 'openKnowledgeFile': return call(name, { id });
    case 'archiveKnowledge': {
      const entry = await call('knowledgeEntry', { id });
      await call(name, { id, archived: !entry.archived });
      if (modal.open) modal.close();
      return;
    }
    case 'knowledgeOrigin': {
      const entry = await call('knowledgeEntry', { id });
      await call('switch', { id: entry.source.projectId });
      if (modal.open) modal.close();
      if (output(entry.source.artifactId)) return findArtifact(entry.source.artifactId);
      return navigate(entry.source.stage || 'overview');
    }
    case 'toggleKnowledgeArchive': ui.knowledgeArchived = !ui.knowledgeArchived; return render();
    case 'associationForm':
      return formDialog('关联早期科研工作', studio.matchForm(ui.association?.query ?? {}, data),
        findAssociations, { wide: true, submit: '在本机检索' });
    case 'associateProject': return findAssociations({ topic: p?.question || p?.scope || p?.name, threshold: data.settings.threshold });
    case 'claimPrompt':
      if (!claimRoles[id]) return;
      return formDialog(claimRoles[id].title + '提示词',
        field('prompt', '角色职责与输出要求', data.settings.claimPrompts[id] || claimRoles[id].prompt, { area: true, rows: 6 }),
        submitTo('saveClaimPrompt', { role: id }), { wide: true });
    case 'planTeam': return formDialog('准备 S2 命题协作', studio.planForm(data, ui), async form => {
      const knowledgeIds = Object.keys(form).filter(name => name.startsWith('ref-')).map(name => name.slice(4));
      ui.teamRun = await call('planClaimTeam', { ...form, knowledgeIds });
      navigate('team');
    }, { wide: true, submit: '分配角色' });
    case 'showTeam': ui.teamRun = id; return render();
    case 'runTeam': {
      const run = p.claimTeams.find(item => item.id === id);
      return formDialog('运行 ' + run.roles.length + ' 个角色',
        field('provider', '执行方式', 'local', { choices: [['local', '本机规则协作'],
          ...(p.provider === 'local' ? [] : [['project', providerNames[p.provider]]])] }) +
        (p.provider === 'local' ? '' : check('allow', '调用所选模型时发送当前题面、选定摘录和这轮交接内容')),
        submitTo('runClaimTeam', { id }), { submit: '开始运行',
          text: run.entries.length ? '已选材料：' + run.entries.map(entry => entry.title).join('、') : '采用本轮题面和范围。' });
    }
    case 'approveTeam': {
      const run = p.claimTeams.find(item => item.id === id);
      const frame = run.roles[0]?.output, review = run.roles.at(-1)?.output;
      return formDialog('记录科研判断', field('hypothesis', '我采用的待验证命题', review?.hypothesis || frame?.hypothesis || run.proposition,
        { area: true, required: true }) + field('falsifier', '可能推翻命题的结果', review?.falsifier || frame?.falsifier,
        { area: true, required: true }) + field('judgment', '我选择或排除了什么，依据是什么', '', { area: true, required: true }) +
        field('boundary', '适用条件', run.scope, { area: true, rows: 2, required: true }),
      submitTo('approveClaimTeam', { id }), { wide: true, submit: '写入项目和知识库' });
    }
    case 'topicEdit': changeTopic(p); return;
    case 'searchPlan': changeSearch(p.searchPlan); return;
    case 'enableResearchChecks': return call(name);
    case 'confirmEvidence': return formDialog('确认证据取舍',
      field('criteria', '哪些资料能纳入，哪些需排除', '', { area: true, required: true }) +
      field('coverage', '现有来源撑得住的结论和还需核验的部分', '', { area: true, required: true }) +
      (p.papers.some(paper => paper.status === '待精读') ?
        check('deferPending', '其余待精读文献留待下一轮，本轮稿件只用当前纳入的证据') : ''), async form => {
        await call(name, form);
        await call('auto');
      }, { wide: true, submit: '确认并继续' });
    case 'evidence': changeEvidence(p.papers.find(item => item.id === id)); return;
    case 'readEvidence': {
      const item = p.evidence.find(ev => ev.id === id);
      readDialog(item.title, '<p>' + escape([item.locator,item.extraction].filter(Boolean).join(' · ')) + '</p><blockquote>' + escape(item.excerpt) + '</blockquote>' +
        '<div class="row wrap">' + (item.url ? button('打开来源', 'openUrl', 'secondary', item.url) : '') +
        (item.knowledgeId ? button('知识库正文','knowledgeDetail','ghost',item.knowledgeId) : '') +
        (item.attachment ? button('打开原件', 'viewEvidence', 'ghost', id) : '') + '</div>', true);
      return;
    }
    case 'screen': {
      const paper = p.papers.find(item => item.id === id);
      formDialog('筛选这篇文献', field('status', '决定', paper.status, { choices: ['待精读', '纳入', '排除', '暂缓'].map(value => [value, value]) }) +
        field('reason', '筛选依据', paper.reason, { area: true }), submitTo('screen', { id }), { text: paper.title });
      return;
    }
    case 'methodEdit': return formDialog('新建方法卡', field('title', '方法名称', '', { required: true }) +
      fieldPair(field('input', '输入变量'), field('inputUnit', '输入单位')) +
      fieldPair(field('output', '输出变量'), field('outputUnit', '输出单位')) +
      field('conditions', '适用条件和局限', '', { area: true }) + field('source', '证据 ID 或来源说明'), submitTo('method'));
    case 'link': return changeLink(p);
    case 'freeze': return formDialog('冻结验证方案', field('plan', '实验计划、基线或否证判据',
      p.protocol?.plan || p.links.map(item => item.test).join('\n'), { area: true, required: true })+
      fieldPair(field('purpose','实验要检验什么',p.protocol?.purpose),field('tolerance','误差上限与停止规则',p.protocol?.tolerance))+
      field('holdout','留出条件与验证集',p.protocol?.holdout,{area:true,rows:2})+
      field('dictionary','数据字典 · 字段、单位、缺失值与分组规则',p.protocol?.dictionary,{area:true,rows:2})+
      field('deviation','探索后调整的原因与影响',p.protocol?.deviation,{area:true,rows:2}),
    submitTo('freeze'), { wide:true,submit: '保存方案快照',text:p.datasets.length?'已经登记了数据，本版标为探索性方案。':'冻结时同时记录可见数据和研究方法。' });
    case 'importCsv': return formDialog('登记原始 CSV', field('kind', '数据来源', 'field', { choices: Object.entries(sourceNames) }) +
      field('description', '仪器与采样、仿真模型或数据生成过程', '', { area: true, required: true }), submitTo('importCsv'),
    { submit: '选择 CSV 文件', text: '支持 UTF-8、逗号分隔，原始文件按 SHA-256 保存。' });
    case 'simulate': return formDialog('简支梁弹性教学仿真',
      fieldPair(field('length', '跨度 (m)', '10', { required: true }), field('elasticGpa', '弹性模量 (GPa)', '30', { required: true })) +
      fieldPair(field('inertia', '截面惯性矩 (m⁴)', '0.08', { required: true }), field('load', '均布荷载 (N/m)', '9000', { required: true })),
    submitTo('simulate'), { submit: '计算并登记', text: '按常截面、线弹性及均布荷载的闭式解生成挠度 CSV。' });
    case 'plotEdit': return changePlot(p);
    case 'compareEdit': return changePlot(p, true);
    case 'derive': return changeDerivation(p);
    case 'checkCalculation': return call('checkCalculation', { id });
    case 'journal': return formDialog('设置目标期刊', field('journal', '期刊名称或内部格式', p.journal) +
      field('journalGuide', '作者指南链接、日期与适用规则', p.journalGuide, { area: true }), submitTo('journal'));
    case 'editDraft': return changeDraft(p);
    case 'reviewDecision': {
      const review = accepted('review');
      if (!review) throw new Error('请先运行当前稿件的内审。');
      return formDialog('判断本版稿件能否归档',
        field('decision', '结论', '', { choices: [['', '请选择'], ['revise', '退回修订'], ['approve', '通过内审']] }) +
        field('reason', '通过依据与结论边界，或退回理由', '', { area: true, required: true }) +
        check('checked', '通过时确认已对照计算、方法假设和结论边界'), async form => {
          if (await call(name, { ...form, reviewId: review.id })) await call('auto');
        }, { wide: true, submit: '保存判断', text: '稿件 ' + p.draft.id + ' · 内审 ' + review.id });
    }
    case 'draftHistory': return readDialog('稿件版本', p.draftHistory.length ? p.draftHistory.slice().reverse().map(item =>
      '<details><summary>' + escape(item.id + ' · ' + time(item.at)) + '</summary>' + paperSummary(item) +
      item.sections.map(section => '<h3>' + escape(sectionNames[section.key]) + '</h3><p class="preserve">' + escape(section.text) +
        '</p><p class="detail">' + escape(section.refs.join(' · ')) + '</p>').join('') + paperConclusion(item) + '</details>').join('') : none('尚无历史版本'), true);
    case 'comment': return formDialog('登记导师意见', field('section', '稿件位置', 'discussion', { choices: Object.entries(sectionNames) }) +
      field('text', '原始意见', '', { area: true, required: true }), submitTo('comment'));
    case 'reply': {
      const item = p.comments.find(value => value.id === id);
      return formDialog('答复导师意见', field('response', '采取的动作与依据', item.response, { area: true, required: true }),
        submitTo('reply', { id }), { text: item.text });
    }
    case 'contribution': return formDialog('记录研究参与', field('text', '你实际做过的观察、方案修改或独立复验',
      '', { area: true, required: true }), submitTo('contribution'));
    case 'submission': return formDialog('记录投稿与返修',
      field('status', '当前状态', p.submission.status, { choices: ['本地候选', '待提交', '已提交', '外审返修', '已归档'].map(value => [value, value]) }) +
      field('note', '期刊、版次、日期或返修要求', p.submission.note, { area: true }), submitTo('submission'));
    case 'newAgent': return changeAgent(id || stage);
    case 'inspect': findArtifact(id); return;
    case 'ask': return formDialog('为会话安排研究任务',
      field('request', '任务', '检查这一阶段的输入、证据和可行的下一步。', { area: true, required: true }),
      submitTo('run', { projectId: p.id, stage, sessionId: id, adviceOnly: true }), { submit: '运行会话' });
    case 'topicCandidate': return call('run', { stage: 'topic', adviceOnly: true, request: '从当前领域范围提出一条可证伪的候选题目、对照与失败条件。' });
    case 'novelty': return lab.handle('labStudy');
    case 'runStage': return call('run', { projectId: p.id, stage, sessionId: id });
    case 'runAccept': return call('run', { stage: id || stage, autoPick: true });
    case 'adopt': return call('adopt', { id });
    case 'applyAdvice': await call('applyAdvice', { id }); navigate(output(id)?.stage ?? stage); return;
    case 'python': return readDialog('可复跑的 Python 绘图源码', '<pre>' + escape(await call('python')) + '</pre>', true);
    case 'figureTools': {
      catalog ??= await call('catalog');
      return readDialog('绘图工具交接', '<p>根据当前图件生成任务说明，复制到对应工具所在的 Codex 会话。数据文件由你另行提供。</p>' +
        catalog.figureTools.map(tool => '<article class="record"><b>' + escape(tool.name) + '</b><p>' + escape(tool.requirement) +
          '</p><p>' + escape(tool.task) + '</p><div class="row wrap">' + button('查看任务', 'viewFigureTask', 'secondary', tool.id) +
          button('打开仓库', 'openUrl', 'text', 'https://github.com/' + tool.repo) + '</div></article>').join(''), true);
    }
    case 'viewFigureTask': return readDialog('核对绘图任务', '<pre>' + escape(await call('figureHandoff', { id })) +
      '</pre>' + button('复制任务', 'copyFigureTask', 'primary', id) + button('更换工具', 'figureTools', 'ghost'), true);
    case 'copyFigureTask': {
      await call('figureHandoff', { id, copy: true });
      modal.close();
      feedback({ type: 'success', text: '绘图任务已复制。' });
      return;
    }
    case 'exportReview':
    case 'export': {
      const figure = accepted('figure');
      let image;
      if (figure?.body?.figure) {
        const canvas = document.createElement('canvas');
        drawPlot(canvas, figure.body.figure, 2160, 1140);
        image = { artifactId: figure.id, png: canvas.toDataURL('image/png'), extra: [] };
        if (name === 'exportReview') for (const entry of p.exhibits ?? []) {
          if (entry.artifactId === figure.id) continue;
          const item = output(entry.artifactId);
          if (!item?.body.figure) throw new Error('找不到固定的图件。');
          drawPlot(canvas, item.body.figure, 2160, 1140);
          image.extra.push({ artifactId:item.id, png:canvas.toDataURL('image/png') });
        }
      }
      return call(name, { image, draftId: p.draft?.id });
    }
    case 'openUrl': return call('openUrl', { url: id });
    case 'viewEvidence': return call('viewEvidence', { id });
    case 'provider': return call('provider', { provider: id });
    case 'checkProvider': return call('checkProvider', { provider: id });
    case 'prepareClaude': return formDialog('准备 Claude Code 任务',
      field('request', '本轮任务', '检查这一阶段的材料并给出可核对的下一步。', { area: true, required: true }) +
      field('kind', '成果类型', 'advice', { choices: [['advice', '会话建议'], ['product', '阶段候选成果']] }), async form => {
        const handoffId = await call('prepareClaude', { ...form, projectId: p.id, stage, sessionId: id });
        await showClaudeHandoff(handoffId);
        return false;
      }, { submit: '准备任务', text: '任务含当前阶段的选中产物、证据摘录和适用指令。' });
    case 'readClaude': return showClaudeHandoff(id);
    case 'copyClaude': return call('copyClaude', { id });
    case 'importClaude': return formDialog('回填 Claude Code 结果',
      field('response', 'Claude Code 返回的 JSON', '', { area: true, rows: 10, required: true }), async form => {
        ui.focus = await call('importClaude', { id, projectId: p.id, ...form });
        ui.agents[stage] = output(ui.focus)?.sessionId || ui.agents[stage];
        render();
      }, { wide: true, submit: '回填到会话', text: '任务 ' + id + '。成果将关联到准备任务时的输入版本。' });
    case 'pairModel': return formDialog('连接本机模型',
      field('port','本机服务 · 127.0.0.1',String(p.inference?.port || 11434),{choices:[
        ['11434','Ollama · 11434'],['1234','LM Studio · 1234'],['9931','llama.cpp · 9931'],['8080','llama.cpp · 8080']]}) +
      field('model','已加载的模型 ID',p.inference?.model || '',{placeholder:'与 /v1/models 列出的 ID 完全一致',required:true}) +
      check('authorized','我确认该服务在本机运行，并了解服务自身的日志及联网设置。',false),
      submitTo('pairModel',{projectId:p.id}),
      {text:'请先启动可信的服务，加载支持 JSON 输出的对话模型。SciFlow 只请求本机端口，服务本身可能记录或转发数据。测试成功后仅为此项目启用。',submit:'测试并用于当前项目'});
    case 'model': return formDialog('DeepSeek 本机凭证', field('model', '模型名', data.settings.model) +
      field('key', 'API Key（保持现有 Key 时留空）', '', { type: 'password' }), submitTo('saveModel'),
    { text: 'Key 保存在本机系统密钥保护下。也可使用本机 DEEPSEEK_API_KEY 环境变量。' });
    case 'installSkill': return formDialog('侧载本地 Skill',
      field('stage', '绑定阶段', stageOf(ui.filter)?.id || 'topic', { choices: stages.map(item => [item.id, item.title]) }) +
      field('name', '显示名称（默认用原 Skill 名称）') + field('repo', '上游仓库（可选）'), submitTo('installSkill'),
    { submit: '选择 SKILL.md', text: '加载指令文档，保存摘要和绑定阶段。附带脚本由原工具自行安装和运行。' });
    case 'activateSkill':
    case 'supplementSkill': return call(name, { id });
    case 'skillSource': return readDialog('已装配 Skill 指令', '<pre>' + escape(await call('skillSource', { id })) + '</pre>', true);
    case 'page': ui.page += Number(id); render(); return;
    case 'caseDetail': {
      const item = catalog.cases.find(value => value.repo === id);
      return readDialog(item.repo, '<div class="row wrap">' + tag('★ ' + digits(item.stars)) +
        tag(stageOf(item.stage)?.title || '横向能力') + '</div>' + item.rounds.map(round =>
          '<article class="record"><h3>' + escape(round.id) + ' · ' + digits(round.stars) + '</h3><p>' + escape(round.ability) +
          '</p><p>' + escape(round.use) + '</p></article>').join('') +
          button('打开 GitHub', 'openUrl', 'secondary', 'https://github.com/' + item.repo), true);
    }
    case 'auto':
    case 'stop':
    case 'search':
    case 'checkLogin':
    case 'checkClaude':
    case 'chooseCodex':
    case 'verify':
    case 'openExport': return call(name);
    case 'exportClaims': return call(name);
    default: throw new Error('无法执行该操作。');
  }
}

document.addEventListener('submit',async event=>{
  if (event.target.id!=='writing-preferences') return;
  event.preventDefault();
  try {
    await call('writing',{op:'settings',settings:collaborationSettings(event.target)});
    feedback({type:'success',text:'协作设置已保存，下一轮生效。'});
  } catch (error) {feedback({type:'error',text:error.message});}
});

document.addEventListener('click', async event => {
  const target = event.target.closest('button[data-do]');
  if (!target) return;
  try { await handle(target.dataset.do, target.dataset.id || '', target.dataset.file); }
  catch (error) { feedback({ type: 'error', text: error.message }); }
});

document.addEventListener('change', async event => {
  const field = event.target;
  try {
    if (field.name === 'paperStatus') { ui.paperStatus = field.value; render(); }
    if (field.dataset.change === 'project') { await call('switch', { id: field.value }); ui.agents = {}; navigate('overview'); }
    if (field.dataset.change === 'chatStage') { ui.chatStage = field.value; render(false); }
    if (field.dataset.change === 'agent') {
      ui.agents[ui.view === 'conversation' ? (ui.chatStage || 'topic') : ui.view] = field.value;
      ui.focus = ''; render();
    }
    if (field.dataset.change === 'moduleFilter') { ui.filter = field.value; ui.page = 0; render(); }
    if (field.dataset.change === 'moduleSearch') { ui.query = field.value.trim(); ui.page = 0; render(); }
  } catch (error) { feedback({ type: 'error', text: error.message }); }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'module-query') {
    ui.query = event.target.value.trim(); ui.page = 0; render();
  }
});
function redrawTrace() {
  if (data?.project && ui.view === 'overview') traceCanvas(root, data.project);
}
window.addEventListener('resize', redrawTrace);
document.documentElement.addEventListener('sciflow:appearance', redrawTrace);

function receive(state) {
  if (data && state.active !== data.active) {
    if (modal.open) modal.close();
    ui.focus = '';
    ui.agents = {};
    ui.chatStage = '';
    ui.paperStatus = '';
    ui.association = null;
    ui.teamRun = '';
    delete ui.writeTarget;
    delete ui.openWriter;
    delete ui.heldChat;
    lab.reset();
  }
  if (state.project && !ui.chatStage) ui.chatStage=state.project.sessions.filter(s=>!s.archivedAt).at(-1)?.stage || 'topic';
  const before=data;
  data = state;
  render(ui.active === state.active);
  taskFeedback(before,state);
  ui.active = state.active;
}

window.sciflow.onWriting(event=>{
  if (event.projectId!==data?.active) return;
  if (event.type==='focus') {
    ui.islandOpen=false;
    ui.writeTarget={runId:event.runId,nonce:Date.now()};
    navigate('manuscript');
    return;
  }
  if (event.island) {
    data.island=event.island;
    const holder=root.querySelector('.title-island');
    if (holder) holder.innerHTML=islandMarkup(event.island,!!ui.islandOpen);
  }
  if (data.settings.writing.continuous) actionFeedback.emit({...event,kind:'continuous'});
  actionFeedback.emit({...event,kind:'writing'});
});
window.sciflow.subscribe(receive);
try {
  receive(await call('init'));
  document.fonts.ready.then(() => { if (ui.view === 'figure') render(); });
}
catch (error) { root.innerHTML = '<div class="loading">' + escape(error.message) + '</div>'; }
