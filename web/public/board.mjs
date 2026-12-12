const root = document.querySelector('#app');
const modal = document.querySelector('#form-dialog');
const drawer = document.querySelector('#task-dialog');
const notice = document.querySelector('#notice');
const ui = {
  state: null, view: 'board', project: new URLSearchParams(location.search).get('project') || '',
  lane: 'draft', query: '', device: '', task: null, attempt: '', ticket: null,
  observed: new Set(), requests: new Map(), live: false,
};
let stream, refreshTimer, noticeTimer, deadline = 0;
let presentView = '';
const names = {
  local: '本机规则', codex: 'Codex CLI', deepseek: 'DeepSeek API',
  win32: 'Windows', darwin: 'macOS', linux: 'Linux',
  draft: '待派发', queued: '排队中', claimed: '已领取', running: '运行中', review: '待复核',
  archived: '已归档', failed: '待重试', interrupted: '中断待核对', cancelled: '已取消',
  waiting: '待执行', working: '处理中', done: '已交付',
};
const lanes = [
  ['draft', '待派发', 'clock'], ['queued', '执行中', 'run'],
  ['review', '待复核', 'eye'], ['archived', '已归档', 'archive'],
];
const views = [
  ['board', '任务看板', 'board'], ['runs', '运行记录', 'flow'],
  ['results', '成果', 'file'], ['devices', '设备连接', 'device'],
];
const svgPaths = {
  board: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M9 5v14m6-14v14"/>',
  flow: '<rect x="2.5" y="9" width="6" height="6" rx="1"/><rect x="15.5" y="3" width="6" height="6" rx="1"/><rect x="15.5" y="15" width="6" height="6" rx="1"/><path d="M8.5 12H12V6h3.5M12 12v6h3.5"/>',
  file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8.5 13.5h7m-7 3h5"/>',
  device: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v3m-4 1h8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.2" cy="10.2" r="5.6"/><path d="m14.4 14.4 4.4 4.4"/>',
  send: '<path d="M3 10l18-6-6 17-3.2-7.8L3 10zM12 13.2 21 4"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3.2 2"/>',
  run: '<circle cx="12" cy="12" r="8"/><path d="m10 8 5 4-5 4z"/>',
  check: '<path d="m5 12 4.3 4.6L19 7"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  warning: '<path d="m12 3 9 17H3zM12 9v4m0 3v.1"/>',
  link: '<path d="m9 15 6-6M6 13l-2 2a4 4 0 0 0 5.6 5.6l4-4M18 11l2-2a4 4 0 0 0-5.6-5.6l-4 4"/>',
  archive: '<rect x="4" y="4" width="16" height="4" rx="1"/><path d="M6 8v11h12V8m-8 4h4"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  copy: '<path d="M8 8V4h12v12h-4"/><rect x="4" y="8" width="12" height="12" rx="1"/>',
};
const ok = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = name => name ? `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${svgPaths[name]}</svg>` : '';
const brand = '<span class="brand"><img src="/favicon.svg" width="36" height="36" alt="">SciFlow</span>';
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const textTime = value => {
  const date = new Date(value || NaN);
  return Number.isFinite(date.getTime()) ? clock.format(date) : '—';
};
const caption = name => names[name] || name || '';
const button = (label, action, css = '', svg = '', id = '') =>
  `<button type="button" class="btn ${css}" data-action="${action}"${id ? ` data-id="${ok(id)}"` : ''}>${icon(svg)}${ok(label)}</button>`;
const chip = (label, css = '', svg = '') => `<span class="pill ${css}">${icon(svg)}${ok(label)}</span>`;
const shareName = value => value === 'result' ? '指定 S2 成果' : '仅状态';
const errStates = ['failed', 'interrupted', 'cancelled'];
const executing = ['queued', 'claimed', 'running'];
const formField = (label, control) => `<label class="field"><span>${label}</span>${control}</label>`;
const check = (name, label, attrs = '') => `<label class="check"><input type="checkbox" name="${name}" ${attrs}>${label}</label>`;

function statusChip(status) {
  if (status === 'archived' || status === 'done') return chip(caption(status), 'green', 'check');
  if (status === 'review') return chip(caption(status), 'rust', 'eye');
  if (errStates.includes(status)) return chip(caption(status), 'rust', 'warning');
  if (['running', 'claimed', 'working'].includes(status)) return chip(caption(status), 'violet', 'run');
  return chip(caption(status), '', 'clock');
}

function flash(text, error = false) {
  clearTimeout(noticeTimer);
  notice.hidden = false;
  notice.classList.toggle('error', error);
  notice.textContent = text;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, error ? 9500 : 4300);
}

async function api(url, body) {
  let res;
  try {
    res = await fetch(url, body === undefined ? { cache: 'no-store' } : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new Error('看板暂时离线。请刷新或稍后重试。'); }
  const data = await res.json();
  if (!res.ok) {
    const error = new Error(data.error || '这个操作没有完成。');
    error.status = res.status;
    throw error;
  }
  return data;
}

function pageHead(title, note, controls = '') {
  return `<header class="page-head"><div><h1>${ok(title)}</h1><p>${ok(note)}</p></div><div class="row">${controls}</div></header>`;
}

function signOutView(note = '') {
  stream?.close();
  stream = null;
  presentView = '';
  ui.state = null;
  ui.live = false;
  closeDrawer();
  if (modal.open) modal.close();
  root.innerHTML = `<main class="login-screen"><div class="login-card">
    <div class="login-brand">${brand}<img class="login-mascot" src="/sciflow-pigeon.png" width="128" height="128" alt=""></div><h1>登录科研工作区</h1>
    <p>管理课题任务并连接自己的执行设备。</p>
    <form class="editor" id="login-form">
      ${formField('工作区密码', '<input name="password" type="password" autocomplete="current-password" maxlength="256" required>')}
      <div class="form-error" role="alert">${ok(note)}</div>
      <button type="submit" class="btn primary">进入看板</button>
    </form></div></main>`;
  root.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await api('/api/login', { password: new FormData(form).get('password') });
      await refresh();
      liveUpdates();
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
    } finally { submit.disabled = false; }
  });
}

function liveUpdates() {
  if (!stream) {
    stream = new EventSource('/api/stream');
    stream.addEventListener('refresh', () => {
      ui.live = true;
      queueRefresh();
    });
    stream.onerror = () => {
      ui.live = false;
      paintHeader();
    };
  }
}

function queueRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => refresh().catch(showError), 140);
}

async function refresh() {
  const stamp = ++deadline;
  let data;
  try { data = await api('/api/state' + (ui.project ? '?project=' + encodeURIComponent(ui.project) : '')); }
  catch (err) {
    if (stamp !== deadline) return;
    if (err.status === 404 && ui.project) {
      ui.project = '';
      return refresh();
    }
    if (err.status === 401) { signOutView(); return; }
    throw err;
  }
  if (stamp !== deadline) return;
  ui.state = data;
  ui.project = data.project.id;
  history.replaceState(null, '', '/?project=' + encodeURIComponent(ui.project));
  if (ui.ticket?.project !== ui.project || ui.ticket?.expiresAt <= Date.now()) ui.ticket = null;
  paint();
  if (drawer.open && ui.task) await loadTask(ui.task.id);
}

function paintHeader() {
  if (!ui.state || !root.querySelector('#projects')) return;
  const online = ui.state.devices.filter(d => d.online && !d.paused).length;
  const projectList = ui.state.projects.map(p => `<option value="${ok(p.id)}"${p.id === ui.project ? ' selected' : ''}>${ok(p.name)}</option>`).join('');
  setMarkup(root.querySelector('#projects'), projectList);
  root.querySelector('#projects').value = ui.project;
  root.querySelector('#live').textContent = ui.live ? '已连接服务器' : '正在同步';
  root.querySelector('#live').classList.toggle('online', ui.live);
  root.querySelector('#online').textContent = online + ' 台设备在线';
  root.querySelector('#online').classList.toggle('online', online > 0);
  for (const b of root.querySelectorAll('[data-view]')) {
    if (b.dataset.view === ui.view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
}

function setMarkup(node, html) {
  if (node && node.contentKey !== html) {
    node.innerHTML = html;
    node.contentKey = html;
  }
}

function paint() {
  if (!root.querySelector('.shell')) {
    root.innerHTML = `<header class="app-top"><div class="row">${brand}
      <label><span class="visually-hidden">当前课题</span><select class="project-select" id="projects"></select></label>
      </div><div class="row"><span class="indicator" id="live"></span>${button('退出', 'logout', 'subtle sign-out')}</div></header>
      <div class="shell"><aside class="sidebar"><nav aria-label="工作区导航">${views.map(([id, title, svg]) =>
        `<button type="button" class="nav-button" data-view="${id}">${icon(svg)}${title}</button>`).join('')}</nav>
      <div class="sidebar-foot"><span id="online" class="indicator"></span>${button('新建课题', 'new-project', 'subtle', 'plus')}</div></aside>
      <main id="main" class="workspace"></main></div>`;
    presentView = '';
  }
  paintHeader();
  const main = root.querySelector('#main');
  if (ui.view === 'board') {
    if (presentView !== ui.view) {
      main.innerHTML = pageHead('任务看板', '按科研节点派单，跟进本机接收、执行和交付。',
        button('连接设备', 'show-devices', '', 'link') + button('新建任务', 'new-task', 'primary', 'plus')) +
        `<div class="toolbar"><label class="search">${icon('search')}<span class="visually-hidden">搜索任务</span>
        <input id="query" type="search" value="${ok(ui.query)}" placeholder="搜索任务或题面"></label>
        <label><span class="visually-hidden">执行方式筛选</span><select id="provider-filter">
        <option value="">全部执行方式</option>${['local','codex','deepseek'].map(p =>
          `<option value="${p}"${p === ui.device ? ' selected' : ''}>${caption(p)}</option>`).join('')}</select></label>
        <span class="count" id="count"></span></div><div id="column-tabs" class="mobile-columns"></div>
        <div id="lanes" class="kanban"></div>`;
    }
    paintLanes();
  } else if (ui.view === 'devices') setMarkup(main, devicePage());
  else if (ui.view === 'runs') setMarkup(main, listPage('运行记录', '每次派单都保留设备、尝试与真实回执。', ui.state.tasks.filter(t => t.runId)));
  else setMarkup(main, listPage('成果', '打开已交付成果，核对角色输出并记录复核决定。', ui.state.tasks.filter(t => ['review', 'archived'].includes(t.status))));
  if (ui.view === 'board') main.contentKey = null;
  presentView = ui.view;
}

function listPage(title, note, tasks) {
  return pageHead(title, note, button('返回任务看板', 'show-board', '', 'board')) +
    `<section class="surface">${tasks.length ? tasks.map(t => `<article class="device-entry">
      <div class="row between"><strong>${ok(t.title)}</strong>${statusChip(t.status)}</div>
      <div class="row between"><p class="muted">${caption(t.provider)} · ${textTime(t.updatedAt)}</p>${button('查看详情', 'task', 'small', 'eye', t.id)}</div>
      </article>`).join('') : '<p class="muted">这里还没有记录。可以从任务看板派发第一项任务。</p>'}</section>`;
}

function laneFor(status) {
  return executing.includes(status) ? 'queued' : errStates.includes(status) ? 'draft' : status;
}

function paintLanes() {
  const query = ui.query.trim().toLowerCase();
  const tasks = ui.state.tasks.filter(t => (!query || [t.title, t.proposition, t.id].some(s => s?.toLowerCase().includes(query))) &&
    (!ui.device || t.provider === ui.device));
  root.querySelector('#count').textContent = tasks.length + ' 项任务';
  setMarkup(root.querySelector('#column-tabs'), lanes.map(([id, label]) =>
    `<button class="btn" type="button" aria-pressed="${id === ui.lane}" data-action="lane" data-id="${id}">${label}</button>`).join(''));
  setMarkup(root.querySelector('#lanes'), lanes.map(([id, label, svg]) => {
    const items = tasks.filter(t => laneFor(t.status) === id);
    return `<section class="lane lane-${id}${id === ui.lane ? ' mobile-active' : ''}">
      <header class="lane-head">${icon(svg)}<h2>${label}</h2><span class="lane-number">${items.length}</span></header>
      <div class="lane-items">${items.length ? items.map(taskCard).join('') : '<p class="lane-empty">暂无任务</p>'}</div></section>`;
  }).join(''));
}

function taskCard(task) {
  const canSend = task.status === 'draft' || errStates.includes(task.status);
  const sub = task.proposition.length > 58 ? task.proposition.slice(0, 58) + '…' : task.proposition;
  return `<article class="task-card">
    <div class="row between">${chip('S2')}${task.status === 'draft' ? '' : statusChip(task.status)}</div>
    <button type="button" class="card-title" data-action="task" data-id="${ok(task.id)}">${ok(task.title)}</button>
    <p>${ok(sub)}</p><footer><span>${ok(caption(task.provider))}</span>
    ${canSend ? button(task.status === 'draft' ? '一键派单' : '重新派单', 'dispatch', 'primary small', 'send', task.id) :
      button('查看详情', 'task', 'small', 'eye', task.id)}</footer></article>`;
}

function devicePage() {
  const info = ui.state;
  const pair = ui.ticket;
  const codes = info.pairings.filter(p => p.status === 'claimed');
  return pageHead('设备连接', '用一次性配对码关联本机 SciFlow。网页可以核对、测试和管理设备。',
    button('生成配对码', 'new-pair', 'primary', 'plus')) +
    `<div class="device-panels"><div>
    <section class="surface"><h2>连接这台电脑</h2><p class="muted">在 SciFlow 客户端打开“网页设备连接”，输入看板地址和配对码。然后回到这里核对数字。</p>
    ${pair ? `<div class="pair-ticket"><div class="row between"><code>${ok(pair.code)}</code>${button('复制配对码', 'copy-pair', 'small', 'copy')}</div>
      <p class="kicker">有效至 ${textTime(pair.expiresAt)} · ${shareName(pair.share)}</p></div>` : ''}
    </section>
    <section class="surface"><h2>待确认的设备</h2>${codes.length ? codes.map(p => `<article class="device-entry">
      <div class="row between"><strong>${ok(p.name)}</strong>${chip('待确认','violet','clock')}</div>
      <p class="muted">${ok(caption(p.platform))} · ${p.providers.map(caption).join('、')} · ${shareName(p.share)}</p>
      <p>核对码　<span class="verify-code">${ok(p.verify.replace(/^(.{3})(.{3})$/, '$1 $2'))}</span></p>
      <div class="controls">${button('拒绝', 'reject-pair', 'small', '', p.id)}${button('确认连接', 'confirm-pair', 'small primary', 'check', p.id)}</div></article>`).join('') :
      '<p class="muted">等待本机提交配对请求。</p>'}</section></div>
    <section class="surface"><h2>已连接设备</h2>${info.devices.length ? info.devices.map(deviceCard).join('') :
      '<p class="muted">当前课题还没有连接设备。</p>'}</section></div>`;
}

function deviceCard(d) {
  const online = d.online && !d.paused;
  return `<article class="device-entry"><div class="row between">
    <span class="device-label">${icon('device')}<strong>${ok(d.name)}</strong></span>
    ${chip(d.paused ? '暂停接单' : online ? '在线' : '离线', online ? 'green' : '', online ? 'check' : 'clock')}
    </div><p class="muted">${ok(caption(d.platform))} · ${d.providers.map(caption).join('、')} · ${shareName(d.share)}</p>
    <p class="kicker">最近连接 ${textTime(d.lastSeen)}${d.check ? ' · 连接测试 ' + (d.check === 'review' ? '已通过' : caption(d.check)) : ''}</p>
    <div class="controls">${button('测试连接', 'test-device', 'small', 'run', d.id)}
    ${button('撤销连接', 'revoke-device', 'small danger subtle', '', d.id)}</div></article>`;
}

function openForm(title, content, submitLabel, submit) {
  modal.innerHTML = `<header><h2 id="form-title">${ok(title)}</h2>
    <button type="button" class="icon-button" data-action="close-form" aria-label="关闭">×</button></header>
    <form class="editor">${content}<p class="form-error" role="alert"></p><div class="form-footer">
    ${button('取消', 'close-form')}<button type="submit" class="btn primary">${ok(submitLabel)}</button></div></form>`;
  const form = modal.querySelector('form');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const b = form.querySelector('[type=submit]');
    if (b.disabled) return;
    b.disabled = true;
    try {
      const close = await submit(Object.fromEntries(new FormData(form)));
      if (close !== false) modal.close();
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
    } finally { b.disabled = false; }
  });
  modal.showModal();
  return form;
}

function newTask() {
  const devices = ui.state.devices.map(d => `<option value="${ok(d.id)}">${ok(d.name)}</option>`).join('');
  const form = openForm('新建任务', formField('任务标题', '<input name="title" required maxlength="120" placeholder="例如 核对风速分组与振动差异">') +
    formField('研究题面', '<textarea name="proposition" maxlength="1200" rows="2" required></textarea>') +
    formField('适用范围', '<textarea name="scope" maxlength="1600" rows="2" placeholder="写明样本、对照或使用边界"></textarea>') +
    '<div class="form-grid">' +
    formField('执行方式', '<select name="provider"><option value="local">本机规则</option><option value="codex">Codex CLI</option><option value="deepseek">DeepSeek API</option></select>') +
    formField('角色上限', '<select name="max"><option value="2">2 个角色</option><option value="3">最多 3 个角色</option><option value="4" selected>最多 4 个角色</option></select>') +
    '</div>' + formField('执行设备', '<select name="device"><option value="">自动选符合条件的设备</option>' + devices + '</select>') +
    '<div id="model-consent" hidden>' + check('allowModel', '允许本机向所选模型发送本任务的题面、范围和角色输出') + '</div>' +
    check('result', '允许将 S2 结构化成果回传到网页', '') +
    '<p class="kicker">课题阶段为 S2 命题拆解。任务描述保存在看板。仅状态模式的完整产物留在本机。</p>', '创建任务',
    async options => {
      await api('/api/projects/' + ui.project + '/tasks', { ...options, max: Number(options.max),
        share: options.result ? 'result' : 'status', allowModel: options.allowModel === 'on' });
      ui.lane = 'draft';
      ui.query = '';
      presentView = '';
      await refresh();
      flash('任务已保存，可以一键派单。');
    });
  const consent = form.elements.allowModel;
  form.elements.provider.addEventListener('change', () => {
    const cloud = form.elements.provider.value !== 'local';
    consent.required = cloud;
    consent.checked = false;
    form.querySelector('#model-consent').hidden = !cloud;
  });
}

function createPair() {
  openForm('生成设备配对码',
    '<p class="muted">设备需要在 10 分钟内领取配对码，并由你核对后确认。</p>' +
    formField('该设备允许的回传范围', '<select name="share"><option value="status">仅状态和交接回执</option><option value="result">允许指定结构化成果</option></select>'),
    '生成配对码', async values => {
      ui.ticket = { ...await api('/api/projects/' + ui.project + '/pairings', values), ...values, project: ui.project };
      await refresh();
    });
}

function closeDrawer() {
  if (drawer.open) drawer.close();
  ui.task = null;
  ui.attempt = '';
  ui.observed.clear();
}

async function loadTask(id, show = false) {
  const data = await api('/api/tasks/' + id);
  if (data.projectId !== ui.project || (!show && (ui.task?.id !== id || !drawer.open))) return;
  if (ui.task?.id !== id) {
    ui.attempt = '';
    ui.observed.clear();
  }
  ui.task = data;
  paintTask();
  if (show && !drawer.open) drawer.showModal();
}

function taskAccess(t) {
  const grant = t.grant;
  const draft = t.proposal;
  const access = grant && grant.expires > Date.now()
    ? '<p>'+ (grant.mode==='suggest'?'读取与一次建议':'只读')+' · '+ok(textTime(grant.expires))+' 到期</p>'+
      button('立即撤销','revoke-grant','danger small','',t.id)
    : button('授权一个任务','grant','small','link',t.id);
  const suggestion = draft ? '<article class="surface"><h3>待复核的修改建议</h3><p><strong>'+ok(draft.title)+
    '</strong></p><p>'+ok(draft.proposition)+'</p><p>'+ok(draft.scope)+'</p><div class="controls">'+
    button('采用草稿','accept-proposal','primary','',draft.id)+button('保留原文','reject-proposal','','',draft.id)+'</div></article>' : '';
  return suggestion+'<section class="surface"><h3>MCP · 单任务连接</h3><p class="kicker">授权助手读取本题与回执，不共享设备、模型输出或其他课题。</p>'+
    access+'</section>';
}

function issueAccess(t) {
  const canEdit=t.status==='draft' && t.provider==='local' && !t.proposal;
  const intro='<p>仅限「'+ok(t.title)+'」的标题、题面、范围、任务状态和回执时间。30 分钟后到期，可随时撤销。</p>';
  const form=openForm('单任务授权',intro+(canEdit?check('suggest','允许提交一次改写建议，等我核对后再采用'):''),
    '生成临时令牌',async opts=>{
      const grant=await api('/api/tasks/'+t.id+'/grant',{mode:opts.suggest?'suggest':'read'});
      if (!modal.open || !form.isConnected) return;
      form.innerHTML='<p class="kicker">将下列值放入受信任的 MCP 客户端环境变量，运行 node web/mcp.mjs。令牌只显示一次，请勿贴到对话中。</p>'+
        formField('SCIFLOW_BOARD_URL','<input readonly value="'+ok(location.origin)+'">')+
        formField('SCIFLOW_TASK_TOKEN','<input readonly type="password" autocomplete="off" name="grant" value="'+ok(grant.token)+'">')+
        '<div class="form-footer">'+button('复制令牌','copy-grant')+button('完成','close-form','primary')+'</div>';
      modal.addEventListener('close',()=>form.replaceChildren(),{once:true});
      return false;
    });
}

function paintTask() {
  const t = ui.task;
  const r = t.attempts.find(a => a.id === ui.attempt) || t.attempts[0];
  const heading = drawer.querySelector('#task-heading');
  setMarkup(heading, `<div class="row">${chip('S2 命题拆解')}${statusChip(t.status)}</div><h2 id="task-title">${ok(t.title)}</h2>`);
  const controls = t.status === 'draft' || errStates.includes(t.status) ?
    button(t.status === 'draft' ? '一键派单' : '重新派单', 'dispatch', 'primary', 'send', t.id) :
    executing.includes(t.status) ? button('取消此次尝试', 'cancel-task', 'danger', '', t.id) :
    t.status === 'review' ? button('复核并归档', 'archive-task', 'primary', 'archive', t.id) : '';
  const body = drawer.querySelector('#task-body');
  const receiptOpen = body.querySelector('#receipt-panel')?.open ?? true;
  const frame = `<section class="surface"><h3>任务与验收</h3><p>${ok(t.proposition)}</p>
    <dl class="meta"><dt>适用范围</dt><dd>${ok(t.scope || '由本轮角色列出待核条件')}</dd>
    <dt>执行方式</dt><dd>${ok(caption(t.provider))} · ${shareName(t.share)}</dd>
    <dt>交付物</dt><dd>候选命题、反证条件、角色摘要及交接回执</dd></dl>
    ${t.review ? `<p class="kicker">复核记录　${ok(t.review)}</p>` : ''}<div class="controls">${t.proposal?'请先处理修改建议':controls}</div></section>`;
  const attempts = r ? `<section class="surface"><div class="row between"><h3>子智能体交接</h3>
    <label><span class="visually-hidden">运行尝试</span><select id="attempt-select">${t.attempts.map(a =>
      `<option value="${ok(a.id)}"${a.id === r.id ? ' selected' : ''}>第 ${a.attempt} 次 · ${caption(a.status)}</option>`).join('')}</select></label></div>
    ${r.error ? `<p class="kicker">${ok(r.error)}</p>` : ''}${renderRoles(r, receiptOpen)}</section>
    ${renderResult(r)}
    <section class="surface"><h3>运行与交付时间线</h3><ol class="events">${r.events.map(e =>
      `<li><time>${textTime(e.at)}</time>${ok(e.label)}</li>`).join('')}</ol></section>` : '';
  setMarkup(body, frame + attempts + taskAccess(t));
}

function renderRoles(run, expanded) {
  const { roles = [], deliveries = [] } = run.progress;
  if (!roles.length) return '<p class="muted">等待本机领取并提交角色计划。</p>';
  const name = id => roles.find(r => r.id === id)?.title || id;
  return `<div class="role-grid">${roles.map(role => `<article class="role ${role.status === 'done' ? 'done' : role.status === 'working' ? 'active' : ''}">
      <strong>${ok(role.title)}</strong><p>${caption(role.status)} · 收件 ${role.inputIds.length}</p></article>`).join('')}</div>
      <details id="receipt-panel"${expanded ? ' open' : ''}><summary>交接回执 · ${deliveries.length} 条</summary>
      ${deliveries.length ? `<ul class="receipts">${deliveries.map(d => {
        const key = run.id + ':' + d.id;
        const highlight = d.receivedAt && !ui.observed.has(key);
        if (d.receivedAt) ui.observed.add(key);
        return `<li${highlight ? ' class="received-now"' : ''}><strong>${ok(name(d.from))}${icon('arrow')}${ok(name(d.to))}</strong><br>
          <small>发出 ${textTime(d.sentAt)} · ${d.receivedAt ? '收件 ' + textTime(d.receivedAt) : '等待收件'} · ${ok(d.id)}</small></li>`;
      }).join('')}</ul>` : '<p class="muted">角色完成后会发布交接。</p>'}</details>`;
}

function renderResult(run) {
  const data = run.result;
  if (!data) {
    return run.status === 'review' ? '<section class="surface"><h3>本机成果</h3><p>此任务仅共享状态。到执行设备的“本机运行记录”查看完整结果。</p></section>' : '';
  }
  return `<section class="surface"><div class="row between"><h3>已回传成果</h3>${button('下载 JSON', 'download', 'small', 'file')}</div>
    <p class="muted">候选命题待验证 · ${ok(caption(data.provider))}</p>${data.roles.map(role => {
      const out = role.output;
      return `<article class="result-block"><h3>${ok(role.title)}</h3><p>${ok(out.summary)}</p>
        ${out.points?.length ? `<ul>${out.points.map(point => `<li>${ok(point)}</li>`).join('')}</ul>` : ''}
        ${out.claims?.length ? `<details><summary>候选命题 ${out.claims.length} 条</summary><ul>${out.claims.map(c =>
          `<li>${ok(c.statement)}<p class="kicker">可推翻条件　${ok(c.falsifier)}</p></li>`).join('')}</ul></details>` : ''}
        </article>`;
    }).join('')}<dl class="meta"><dt>结果 SHA-256</dt><dd class="hash">${ok(data.sha256)}</dd></dl></section>`;
}

function showError(error) {
  if (error.status === 401) signOutView(error.message);
  else flash(error.message || '操作未完成。', true);
}

function navigate(view) {
  ui.view = view;
  closeDrawer();
  paint();
}

async function act(action, id) {
  if (action === 'close-form') return modal.close();
  if (action === 'close-task') return closeDrawer();
  if (action === 'show-devices') return navigate('devices');
  if (action === 'show-board') return navigate('board');
  if (action === 'new-task') return newTask();
  if (action === 'new-pair') return createPair();
  if (action === 'new-project') return openForm('新建课题', formField('课题名称', '<input name="name" required maxlength="80">'),
    '创建课题', async v => { ui.project = (await api('/api/projects', v)).id; await refresh(); });
  if (action === 'lane') { ui.lane = id; return paintLanes(); }
  if (action === 'logout') { await api('/api/logout', {}); return signOutView(); }
  if (action === 'task') return loadTask(id, true);
  if (action === 'grant' && id === ui.task?.id) return issueAccess(ui.task);
  if (action === 'copy-grant') {
    await navigator.clipboard.writeText(modal.querySelector('[name=grant]').value);
    return flash('令牌已复制，请妥善保管。');
  }
  if (action === 'revoke-grant') {
    await api('/api/tasks/'+id+'/revoke-grant',{});
    await loadTask(id,true);
    return flash('已撤销该任务的 MCP 授权。');
  }
  if (['accept-proposal','reject-proposal'].includes(action) && ui.task?.proposal?.id===id) {
    const taskId=ui.task.id;
    await api('/api/tasks/'+taskId+'/proposal',{id,accept:action==='accept-proposal'});
    await refresh();
    return loadTask(taskId,true);
  }
  if (action === 'copy-pair') {
    await navigator.clipboard.writeText(ui.ticket.code);
    return flash('配对码已复制。');
  }
  if (action === 'confirm-pair' || action === 'reject-pair') {
    await api('/api/pairings/' + id + '/' + (action === 'confirm-pair' ? 'confirm' : 'reject'), {});
    if (ui.ticket?.id === id) ui.ticket = null;
    await refresh();
    return flash(action === 'confirm-pair' ? '设备已授权，等待本机接通。' : '配对请求已关闭。');
  }
  if (action === 'test-device') {
    await api('/api/devices/' + id + '/test', {});
    await refresh();
    return flash('连接测试已入队。请留意设备回执。');
  }
  if (action === 'revoke-device') return openForm('撤销设备连接', '<p>该设备会停止领单。需要重新配对才能继续接单。</p>',
    '撤销连接', async () => { await api('/api/devices/' + id + '/revoke', {}); await refresh(); });
  if (action === 'dispatch') {
    const requestId = ui.requests.get(id) || crypto.randomUUID();
    ui.requests.set(id, requestId);
    await api('/api/tasks/' + id + '/dispatch', { requestId });
    ui.requests.delete(id);
    await refresh();
    await loadTask(id, true);
    return flash('已入队，等待授权设备领取。');
  }
  if (action === 'cancel-task') return openForm('取消这次尝试', '<p>已发生的交接会保存在运行记录中。</p>', '确认取消',
    async () => { await api('/api/tasks/' + id + '/cancel', {}); await refresh(); });
  if (action === 'archive-task') return openForm('复核并归档', formField('研究者复核记录', '<textarea name="review" required maxlength="1200" rows="4"></textarea>'),
    '保存并归档', async v => { await api('/api/tasks/' + id + '/archive', v); await refresh(); });
  if (action === 'download') {
    const attempt = ui.task.attempts.find(r => r.id === ui.attempt) || ui.task.attempts[0];
    const url = URL.createObjectURL(new Blob([JSON.stringify(attempt.result, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SciFlow-S2-' + attempt.id.slice(0, 8) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
}

document.addEventListener('click', async event => {
  const b = event.target.closest('button[data-action], button[data-view]');
  if (!b || b.disabled) return;
  if (b.dataset.view) { navigate(b.dataset.view); return; }
  b.disabled = true;
  try { await act(b.dataset.action, b.dataset.id); }
  catch (error) { showError(error); }
  finally { b.disabled = false; }
});
document.addEventListener('input', event => {
  if (event.target.id === 'query') { ui.query = event.target.value; paintLanes(); }
});
document.addEventListener('change', event => {
  const { id, value } = event.target;
  if (id === 'projects') {
    ui.project = value;
    ui.query = '';
    ui.device = '';
    presentView = '';
    closeDrawer();
    refresh().catch(showError);
  }
  if (id === 'provider-filter') { ui.device = value; paintLanes(); }
  if (id === 'attempt-select') { ui.attempt = value; paintTask(); }
});
drawer.addEventListener('close', () => { if (!drawer.open) closeDrawer(); });
setInterval(() => { if (ui.state) queueRefresh(); }, 15_000);
refresh().then(() => { if (ui.state) liveUpdates(); }).catch(error => signOutView(error.message));
