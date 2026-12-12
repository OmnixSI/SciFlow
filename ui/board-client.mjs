const providers = { local: '本机规则', codex: 'Codex CLI', deepseek: 'DeepSeek API' };
const statusNames = {
  idle: '未连接', pending: '等待网页确认', online: '在线', offline: '正在重连',
  paused: '已暂停接单', revoked: '需要重新配对', error: '连接异常',
  running: '正在执行', completed: '本机已交付', failed: '待重试', interrupted: '已中断',
};
const resultScope = value => value === 'result' ? '允许共享指定成果' : '仅回传状态';

export function boardClientView({ escape, button, tag, none, hero, card, field, fieldPair, check, time }) {
  function pairForm(data) {
    const projectChoices = data.projects.map(p => [p.id, p.name]);
    const recent = data.knowledge.filter(k => !k.archived).slice(0, 8);
    return fieldPair(
      field('origin', '看板地址', data.settings.board || '', { required: true, placeholder: 'https://research.example.com' }),
      field('code', '一次性配对码', '', { required: true, placeholder: 'XXXX-XXXX-XXXX' }),
    ) + fieldPair(
      field('name', '设备名称', 'SciFlow 工作站', { required: true }),
      field('localProjectId', '关联本机科研项目', data.active, { choices: projectChoices }),
    ) + '<fieldset class="board-options"><legend>允许本机执行</legend><div class="row wrap">' +
      tag('本机规则默认可用', 'green') +
      check('allowCodex', '已登录的 Codex CLI', false) +
      (data.settings.deepseek ? check('allowDeepSeek', '本机配置的 DeepSeek API', false) : '') +
      '</div><p>云模型只使用网页题面、范围与角色输出。每次云模型派单需要网页明确授权。</p></fieldset>' +
      '<fieldset class="board-options"><legend>回传范围</legend>' +
      check('allowResults', '允许共享任务明确选中的结构化成果', false) +
      '<p>默认只回传节点状态和收件时间。本机保留完整结果。</p></fieldset>' +
      (recent.length ? '<details class="board-refs"><summary>给本机规则选用已登记的证据</summary>' +
        recent.map(k => check('board-ref-' + k.id, k.title, false)).join('') + '</details>' : '');
  }

  function view(data) {
    const b = data.boardConnector;
    const c = b?.connection;
    const status = b?.status ?? 'idle';
    const kind = status === 'online' ? 'green' : status === 'error' || status === 'revoked' ? 'red' : '';
    const localProject = data.projects.find(p => p.id === c?.localProjectId)?.name;
    const controls = c ?
      button('打开网页看板', 'openConnectedBoard', 'secondary') +
      (['online', 'paused', 'offline'].includes(status) ?
        button(c.paused ? '继续接单' : '暂停接单', 'pauseWebBoard', 'ghost', c.paused ? 'resume' : 'pause') : '') +
      button('断开连接', 'disconnectWebBoard', 'text') :
      (data.projects.length ? button('连接网页看板', 'pairWebBoard', 'primary') : button('新建研究', 'new', 'primary'));
    const connectionBody = c ?
      '<dl class="board-info"><div><dt>看板地址</dt><dd class="break">' + escape(c.origin) +
      '</dd></div><div><dt>关联课题</dt><dd>' + escape(c.project.name) + ' ↔ ' + escape(localProject || '本机课题待重新绑定') +
      '</dd></div><div><dt>设备</dt><dd>' + escape(c.name) + '</dd></div><div><dt>回传范围</dt><dd>' +
      escape(resultScope(c.share)) + '</dd></div></dl><div class="row wrap">' +
      c.providers.map(p => tag(providers[p])).join('') + '</div>' :
      '<p>在网页的“设备连接”生成配对码，按下方按钮申请连接。网页登录用户核对设备后即可派单。</p>';
    const confirmation = status === 'pending' && c?.verify ?
      '<div class="board-verify"><div><strong>把核对码与网页对照</strong><p>核对一致后，在网页点击“确认连接”。</p></div><code>' +
      escape(c.verify.replace(/^(.{3})(.{3})$/, '$1 $2')) + '</code></div>' : '';
    const devices = card('当前连接', connectionBody + confirmation +
      (b?.message ? '<p class="detail" aria-live="polite">' + escape(b.message) + '</p>' : '') +
      (b?.current ? '<p class="detail" aria-live="polite">正在执行　' + escape(b.current) + '</p>' : '') +
      '<div class="row wrap">' + controls + '</div>', tag(statusNames[status] ?? status, kind));
    const history = card('本机运行记录', b?.runs.length ?
      '<div class="board-runs">' + b.runs.map(r => '<div class="board-run"><div><strong>' + escape(r.title) +
        '</strong><p>' + escape(time(r.updatedAt)) + ' · 第 ' + r.attempt + ' 次 · ' + escape(providers[r.provider]) +
        '</p></div><div class="row wrap">' + tag(statusNames[r.status] ?? r.status, r.status === 'completed' ? 'green' : '') +
        (r.delivered ? tag('网页已收件') : tag(r.expired ? '租约已结束' : '回执待同步')) + button('查看', 'webBoardRun', 'ghost', r.id) +
        '</div></div>').join('') + '</div>' : none('等待第一项任务', '收到的任务与产物会保存在本机。'),
      button('打开记录目录', 'webBoardRunsFolder', 'ghost'));
    return hero('科研工作区', '网页设备连接', '让团队看板把科研任务派给这台设备。') + devices + history;
  }

  function run(record) {
    const snapshot = record.snapshot;
    return '<p>' + escape(record.message || statusNames[record.status]) + '</p>' +
      (snapshot ? '<h3>' + escape(snapshot.proposition) + '</h3><p>' + escape(snapshot.scope) + '</p>' +
        snapshot.roles.map(role => '<section class="board-output"><h3>' + escape(role.title) + '</h3><p>' +
          escape(role.output?.summary || '等待输出') + '</p>' +
          (role.output?.points.length ? '<ul>' + role.output.points.map(p => '<li>' + escape(p) + '</li>').join('') + '</ul>' : '') +
          '</section>').join('') : '') +
      (record.hash ? '<p class="detail break">结果 SHA-256　' + escape(record.hash) + '</p>' : '');
  }

  return { view, pairForm, run };
}

