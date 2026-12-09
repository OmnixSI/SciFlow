import { claimRoles, stageRoles } from '../src/claim-roles.mjs';
import { providerNames } from '../src/flow.mjs';

const dimensionNames = { topic: '研究问题', methods: '方法', data: '数据', formulas: '公式与指标' };
const kinds = { file: '本机文件', note: '研究笔记', decision: '科研判断' };
const states = { planned: '可运行', running: '交接中', completed: '讨论完成', waiting: '等待输入',
  working: '正在处理', done: '已交付', claimed: '待接收', failed: '运行失败', interrupted: '已停止' };
const date = value => new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function studioViews({ escape, button, tag, none, hero, card, field, fieldPair, check }) {
  function searchResults(match) {
    if (!match) return '';
    const rows = match.results.map(item => '<article class="studio-result">' +
      '<div class="studio-result-head"><div><strong>' + escape(item.title) + '</strong><p>' +
      escape(item.citation || '本地知识记录') + '</p></div><span class="relevance">' + item.score + '<small>分</small></span></div>' +
      '<div class="row wrap">' + Object.entries(item.dimensions).map(([key, score]) =>
        tag(dimensionNames[key] + ' ' + score)).join('') + tag(item.model ? '本机语义' : '本机术语', 'green') + '</div>' +
      '<p class="studio-excerpt">' + escape(item.excerpt) + '</p>' +
      (item.boundary ? '<p class="detail">适用条件　' + escape(item.boundary) + '</p>' : '') +
      button('查看条目', 'knowledgeDetail', 'text', item.id) + '</article>').join('');
    return card('课题联想', '<p class="detail">检索 ' + match.searched + ' 条 · ' + match.query.threshold +
      ' 分起 · 命中 ' + match.matched + (match.embedded ? ' 条，' + match.embedded + ' 条计算本机语义向量。' : ' 条。') + '</p>' +
      (rows || none('没有达到本次阈值的条目', '可以调整匹配维度或最低分。')));
  }

  function knowledge(data, ui) {
    const entries = data.knowledge.filter(item => item.archived === !!ui.knowledgeArchived);
    return hero('', '本地知识库', '从科研判断、文献摘录和数据文件中积累可复用记录。',
      button('新增笔记', 'knowledgeNew', 'ghost') + button('导入本地文件', 'importKnowledge', 'primary')) +
      '<div class="studio-knowledge">' + card('新课题联想',
        '<p>按研究问题、方法、数据、公式与指标匹配已有知识。最低分和推荐数量可调整。</p>' +
        '<div class="row wrap">' + button('编辑检索条件', 'associationForm', 'secondary') +
        (data.project?.question || data.project?.scope ? button('一键联想当前课题', 'associateProject', 'primary') : '') + '</div>',
        tag(data.semantic ? '本机语义模型' : '本机术语检索', 'green')) +
        searchResults(ui.association) +
      card(ui.knowledgeArchived ? '已归档条目' : '已收录条目', entries.length
        ? '<div class="studio-library-list">' + entries.map(item => '<article class="studio-library-row"><div>' +
          '<h3>' + escape(item.title) + '</h3><p>' + escape(item.citation || (kinds[item.origin] || '研究记录')) +
          ' · ' + date(item.updatedAt) + '</p></div><div class="row wrap">' + tag(kinds[item.origin] || '研究记录') +
          button('打开条目', 'knowledgeDetail', 'text', item.id) + '</div></article>').join('') + '</div>'
        : none('此处暂无条目', ui.knowledgeArchived ? '' : '从一份文献、数据表或自己的科研记录开始。'),
        button(ui.knowledgeArchived ? '返回已收录' : '查看归档', 'toggleKnowledgeArchive', 'text')) + '</div>';
  }

  function claimTeam(data, ui) {
    const project = data.project;
    const runs = project?.claimTeams ?? [];
    const run = runs.find(item => item.id === ui.teamRun) ?? runs[0];
    const meta = stageRoles.map(([stage, role, duty, prompt]) => '<article class="studio-library-row"><div><h3>' +
      escape(stage) + ' · ' + escape(role) + '</h3><p>' + escape(duty) + '</p><p>提示词要求　' + escape(prompt) +
      '</p></div></article>').join('');
    return hero('选题与证据 · S2', '命题协作', '让各角色围绕同一个命题交接证据、验证方法与反例。', project
      ? button('准备讨论', 'planTeam', 'primary') : button('新建项目', 'new', 'primary')) +
      (run ? renderRun(run, data) : card('开始一轮讨论', none('提交一个要观察的命题', '已有知识可交给证据角色。比较型命题会安排实验角色。'))) +
      (runs.length > 1 ? card('先前讨论', '<div class="studio-library-list">' + runs.map(item =>
        '<article class="studio-library-row"><div><h3>' + escape(item.proposition) + '</h3><p>' + date(item.createdAt) +
        ' · ' + states[item.status] + '</p></div>' + button('查看', 'showTeam', 'text', item.id) + '</article>').join('') + '</div>') : '') +
      '<details class="studio-roles card"><summary>各阶段的角色与提示词</summary><div class="studio-library-list">' +
      Object.entries(claimRoles).map(([id, role]) => '<article class="studio-library-row"><div><h3>' + escape(role.title) +
      '</h3><p>' + escape(data.settings.claimPrompts[id] || role.prompt) + '</p></div>' +
      button('编辑 S2 提示词', 'claimPrompt', 'text', id) + '</article>').join('') + meta + '</div></details>';
  }

  function renderRun(run, data) {
    const complete = run.roles.filter(role => role.status === 'done').length;
    const cards = run.roles.map(role => '<article class="studio-role" data-current="' + (role.status === 'working') + '">' +
      '<div class="studio-result-head"><h3>' + escape(role.title) + '</h3><span class="studio-status"><i aria-hidden="true"></i>' +
      escape(states[role.status]) + '</span></div><p>' + escape(role.work) + '</p>' +
      (role.inputIds.length ? '<p class="detail">已读取 ' + role.inputIds.length + ' 份交接</p>' : '') +
      (role.output ? '<details><summary>查看输出</summary><p>' + escape(role.output.summary) + '</p><ul>' +
        role.output.points.map(item => '<li>' + escape(item) + '</li>').join('') + '</ul></details>' : '') + '</article>').join('');
    const claims = (run.roles[0].output?.claims ?? []).map(item => '<article class="studio-library-row"><div><h3>' +
      escape(item.statement) + '</h3><p>观测判据　' + escape(item.criterion) + '</p><p>可推翻结果　' + escape(item.falsifier) +
      '</p><p>证据需求　' + escape(item.neededEvidence) + '</p></div></article>').join('');
    const deliveries = run.deliveries.length ? '<div class="studio-handoffs">' + [...run.deliveries].reverse().map(packet =>
      '<details class="studio-handoff" data-current="' + (packet.state === 'working') + '"><summary><span>' +
      escape(claimRoles[packet.from].title) + '<span class="transfer-arrow" aria-hidden="true">→</span>' + escape(claimRoles[packet.to].title) +
      '</span><span>' + escape(states[packet.state]) + '</span></summary><p>' + escape(packet.output.summary) +
      '</p><p class="detail">' + (packet.receivedAt ? '已接收 ' + date(packet.receivedAt) : '已派发 ' + date(packet.sentAt)) +
      ' · <code>' + escape(packet.id) + '</code></p></details>').join('') + '</div>' : '';
    return card(run.proposition, '<div class="studio-team-meta"><div><p>' + escape(run.why) + '</p>' +
      (run.scope ? '<p class="detail">范围　' + escape(run.scope) + '</p>' : '') +
      '<p class="detail">' + escape(run.provider ? providerNames[run.provider] : '请选择执行方式') + '</p></div><div class="studio-progress">' +
      '<strong>' + complete + ' / ' + run.roles.length + '</strong><progress aria-label="已完成角色" value="' + complete +
      '" max="' + run.roles.length + '"></progress></div></div><div class="studio-roles-grid">' + cards + '</div>' +
      (claims ? '<details class="studio-claims"><summary>查看可证伪候选</summary>' + claims + '</details>' : '') +
      (deliveries ? '<h3>交接记录</h3>' + deliveries : '') +
      (run.error ? '<p class="detail" role="alert">' + escape(run.error) + '</p>' : '') +
      '<div class="row wrap">' + (run.status === 'planned' && !data.job ? button('运行协作', 'runTeam', 'primary', run.id) : '') +
      (run.status === 'completed' && !run.decision ? button('记录我的科研判断', 'approveTeam', 'primary', run.id) : '') +
      (run.decision ? button('查看已入库的科研判断', 'knowledgeDetail', 'secondary', run.decision.knowledge) +
        button('导出 claims.json', 'exportClaims', 'ghost') : '') + '</div>',
      tag(states[run.status] || run.status, run.status === 'completed' ? 'green' : ''));
  }

  function knowledgeForm(entry = {}) {
    return field('title', '标题', entry.title, { required: true }) +
      field('text', '工作记录或原文摘录', entry.text, { area: true, rows: 8, required: true }) +
      fieldPair(field('methods', '方法', entry.methods), field('data', '数据与工况', entry.data)) +
      fieldPair(field('formulas', '公式与指标', entry.formulas), field('citation', '出处、页码或 DOI', entry.citation)) +
      field('boundary', '适用条件', entry.boundary, { area: true, rows: 2 });
  }

  function matchForm(current, data) {
    return field('topic', '研究问题', current.topic || data.project?.question || data.project?.scope,
      { area: true, rows: 3, required: true }) +
      fieldPair(field('methods', '想复用的方法', current.methods), field('data', '相似数据与工况', current.data)) +
      field('formulas', '公式或指标', current.formulas) +
      fieldPair(field('threshold', '最低分（0–100）', current.threshold ?? data.settings.threshold, { type: 'number' }),
        field('count', '推荐条数（1–16）', current.count ?? 6, { type: 'number' }));
  }

  function planForm(data, ui) {
    const selected = new Set(ui.association?.results.map(item => item.id));
    const entries = data.knowledge.filter(item => !item.archived);
    return field('proposition', '要核验的命题', data.project?.hypothesis || data.project?.question || data.project?.scope, { area: true, required: true }) +
      field('scope', '对象、数据和比较范围', data.project?.scope, { area: true, rows: 2 }) +
      field('max', '最多几个角色', '4', { choices: [[2, '2 个'], [3, '3 个'], [4, '4 个']] }) +
      (entries.length ? '<fieldset><legend>允许证据角色读取的知识条目</legend>' + entries.map(item =>
        check('ref-' + item.id, item.title, selected.has(item.id))).join('') + '</fieldset>' : '');
  }

  return { knowledge, searchResults, claimTeam, knowledgeForm, matchForm, planForm };
}
