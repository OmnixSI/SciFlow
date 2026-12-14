import { stages, providerNames } from '../src/flow.mjs';
import { glyph } from './glyphs.mjs';
import { messageBody } from './message-body.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = {
  page: 'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h5',
  table: 'M3 4h18v16H3zM3 9h18M3 14h18M9 9v11',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  enter: 'M12 19V5m-6 6 6-6 6 6',
  plus: 'M12 4v16M4 12h16',
  receipt: 'M5 4h14v16H5zM9 9h6m-6 4 2 2 4-4',
  arrow: 'M9 6l6 6-6 6',
  tools: 'M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-8 3v4',
};
const icon = key => '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="' + paths[key] + '"/></svg>';

function attachment(file, artifactId) {
  const tool = (action, label, glyph) => artifactId ?
    '<button type="button" data-do="' + action + '" data-id="' + esc(artifactId) + '" data-file="' + esc(file.id) +
      '" title="' + label + '" aria-label="' + label + ' ' + esc(file.name) + '">' + icon(glyph) + '</button>' :
    '<span aria-hidden="true">' + icon(glyph) + '</span>';
  return '<div class="chat-file" title="' + esc(file.name) + '">' + icon(file.kind === 'csv' ? 'table' : 'page') +
    '<span class="chat-filename">' + esc(file.name) + '</span>' +
    (file.count ? '<small>' + esc(file.count) + ' 行</small>' : '') +
    tool('previewSessionFile', '预览', 'eye') + tool('downloadSessionFile', '下载', 'download') + '</div>';
}

const bubble = (role, source, id) => '<div class="chat-bubble chat-' + role + '"><div class="message-body"'+
  (id?' data-source="'+esc(JSON.stringify({kind:role==='user'?'request':'response',id}))+'"':'')+'>' +
  messageBody(source) + '</div></div>';
const author = '<span class="chat-author"><img src="/web/public/sciflow-pigeon.png" width="30" height="30" alt=""><b>研路</b><span>·　主会话</span></span>';

export function conversationSample() {
  return bubble('user', '帮我核对主峰对应的车速。') + author +
    bubble('assistant', '主峰出现在 **361.44 km/h**，对应的动力系数为 **2.551**。') +
    attachment({ kind: 'csv', name: '车速与动力系数.csv' });
}

function receipt(artifact, artifactPanel) {
  const title = artifact.provider === 'claude-handoff' ? 'Claude Code 已回填' :
    artifact.body.product ? '阶段成果已生成' : '任务已回复';
  return '<details class="chat-receipt" data-artifact="' + esc(artifact.id) + '"><summary>' + icon('receipt') +
    title + (artifact.inputs.length ? '<span>' + artifact.inputs.length + ' 项输入</span>' : '') +
    icon('arrow') + '</summary><div class="chat-receipt-body">' + artifactPanel(artifact, true) + '</div></details>';
}

function options(rows, selected) {
  return rows.map(([id, label]) => '<option value="' + esc(id) + '"' + (selected === id ? ' selected' : '') +
    '>' + esc(label) + '</option>').join('');
}

function ctxNext(data,stage) {
  return data.research?.next?.text || stage.text;
}

export function conversation(data, ui, artifactPanel) {
  const project = data.project;
  const stage = stages.find(item => item.id === ui.chatStage) || stages[0];
  const sessions = project.sessions.filter(s => s.stage === stage.id && !s.archivedAt);
  const session = sessions.find(s => s.id === ui.agents[stage.id]) ?? sessions.at(-1);
  const messages = session?.messages ?? [];
  const artifacts = new Map(project.artifacts.map(a => [a.id, a]));
  const handoffs = (project.claudeHandoffs ?? []).filter(item => item.sessionId === session?.id && !item.artifactId);
  const key = [project.id, stage.id, session?.id].join('/');
  const rows = messages.map(item => {
    const artifact = artifacts.get(item.artifactId);
    const response = item.response || artifact?.body.summary;
    const d=project.discussions?.find(d=>d.id===artifact?.body.discussionId);
    const chip=(label,op,iconName,branch)=>'<button type="button" data-do="'+op+'" data-id="'+esc(d?.id)+
      '" data-file="'+esc(branch?.id)+'" class="discussion-chip '+(branch?.role || '')+'">'+glyph(iconName,16)+esc(label)+'</button>';
    let detail=artifact?receipt(artifact,artifactPanel)+'<div class="chat-files" data-files-for="'+esc(artifact.id)+'"></div>':'';
    if(d) {
      const label=b=>b.status==='done'?(b.readAt && b.readAt>=b.messages.at(-1)?.at?'已读':'已返回'):b.status==='failed'?'待重试':'待处理';
      detail='<div class="discussion-strip">'+d.branches.map(b=>chip(b.name+' · '+label(b),'labDiscussion',b.role==='data'?'plot':
        b.role==='skeptic'?'review':b.role==='reader'?'book':'branch',b)).join('')+'</div>'+
        '<div class="chat-branches">'+chip('查看交接记录','labDiscussion','branch')+
        (!d.decision && d.status!=='running'?chip('本人决定','labDecide','check'):'')+'</div>';
    }
    return '<article class="chat-turn">' + (item.request ? bubble('user', item.request,artifact?.id) : '') +
      (response ? author + bubble('assistant', response,artifact?.id) : '') + detail +
      '</article>';
  }).join('');
  const pending = handoffs.map(task => '<article class="chat-turn">' + bubble('user', task.request) +
    '<div class="chat-pending">等待 Claude Code 回填<button type="button" class="btn text" data-do="readClaude" data-id="' +
    esc(task.id) + '">查看任务</button><button type="button" class="btn ghost" data-do="importClaude" data-id="' +
    esc(task.id) + '">回填结果</button></div></article>').join('');
  const starter = '<div class="chat-empty"><img src="/web/public/sciflow-pigeon.png" width="70" height="70" alt="">' +
    '<h1>' + esc(project.question || project.name) + '</h1><p>' + esc(ctxNext(data,stage)) + '</p>' +
    '<div class="chat-start-actions"><button type="button" data-do="labStudy">'+glyph('bulb')+'探索方向</button>'+
    '<button type="button" data-do="labPlan">'+glyph('branch')+'安排专家</button>'+
    '<button type="button" data-do="navigate" data-id="'+stage.id+'">'+glyph('arrow')+esc(stage.title)+'</button></div></div>';
  const id = esc(session?.id);
  const active = session?.pendingRequest ? '<div class="chat-sending">' +
    bubble('user', session.pendingRequest) + (session.status === 'running' ? '<span class="chat-pending">正在处理…</span>' :
      '<div class="chat-pending">任务未完成<button type="button" class="btn ghost" data-retry>重新编辑</button></div>') +
    '</div>' : '';
  return '<section class="conversation" aria-label="研究会话" data-key="' + esc(key) +
    '" data-chat-session="' + id + '" data-chat-stage="' + stage.id + '">' +
    '<header class="chat-head"><div class="chat-selectors">'+glyph('branch')+'<select data-change="chatStage" aria-label="研究阶段">' +
    options(stages.map(s => [s.id, s.title]), stage.id) + '</select><span>/</span>' +
    '<select data-change="agent" aria-label="选择研究会话"' + (sessions.length ? '' : ' disabled') + '>' +
    (sessions.length ? options(sessions.map(s => [s.id, s.name]), session.id) : '<option>新会话</option>') +
    '</select></div><div class="chat-tools"><button type="button" data-do="labSessionHistory" title="查找会话">'+glyph('search',16)+'</button>'+
    '<button type="button" data-do="labDiscussions">'+glyph('clock',16)+'<span>专家记录</span></button>'+
    '<details class="sf-menu"><summary aria-label="更多会话操作">'+glyph('more')+'</summary><div>'+
    '<button type="button" data-do="newAgent" data-id="' + stage.id + '">' + icon('plus') + '新会话</button>'+
    '<button type="button" data-do="navigate" data-id="' + stage.id + '">' + icon('tools') + '阶段工具</button>'+
    (data.settings?.writing?.enabled?'<button type="button" data-do="writeHere" data-id="'+
      ({topic:'introduction',method:'methods',review:'discussion',archive:'discussion'}[stage.id]||'results')+'">'+
      glyph('pen',16)+'定位到稿件</button>':'')+
    '<button type="button" data-do="prepareClaude" data-id="'+id+'">'+glyph('open')+'Claude Code 交接</button>'+
    '<button type="button" data-do="runStage" data-id="'+id+'">'+glyph('play')+'生成阶段候选</button>'+
    '</div></details></div></header>' +
    '<div class="chat-scroll" role="log" tabindex="0" aria-label="消息记录"><div class="chat-flow">' +
    (session?.inherited ? '<details class="chat-inherited"><summary>已继承上游摘要</summary>' +
      messageBody(session.inherited.summary) + '</details>' : '') + (rows || pending || active ? rows + pending : starter) +
    active + '</div></div>' +
    '<div class="chat-dock"><form class="chat-composer"><button type="button" class="chat-more" data-do="labMaterials" title="研究材料与工具" aria-label="研究材料与工具">'+icon('plus')+'</button>'+
    '<textarea rows="1" id="chat-input" maxlength="2200" required aria-label="研究任务" ' +
    'placeholder="继续追问，或 @ 一位专家…" title="Shift + Enter 换行"></textarea><div class="chat-composer-row">' +
    '<button type="button" class="model-hint" data-do="labModel" title="模型连接">'+esc(project.provider==='local'?'本机规则':providerNames[project.provider])+'</button>'+
    '<button type="button" data-do="labPlan" title="安排专家">'+glyph('branch',16)+'专家'+glyph('down',13)+'</button>' +
    '<button class="chat-send" aria-label="发送任务" title="发送任务" type="submit"' + (data.job ? ' disabled' : '') + '>' +
    icon('enter') + '</button></div></form></div></section>';
}

// Persist unsent drafts per project and conversation when a job update redraws the workspace.
const drafts = new Map();
export function captureChat() {
  const box = document.querySelector('.conversation');
  if (!box) return null;
  const input = box.querySelector('#chat-input');
  const feed = box.querySelector('.chat-scroll');
  return { key: box.dataset.key, top: feed.scrollTop, nearEnd: feed.scrollHeight - feed.scrollTop - feed.clientHeight < 48,
    open: [...box.querySelectorAll('.chat-receipt[open]')].map(item => item.dataset.artifact),
    focus: input === document.activeElement, start: input.selectionStart, end: input.selectionEnd };
}

export function attachChat(previous, data, call, onError) {
  const box = document.querySelector('.conversation');
  if (!box) return;
  const { key, chatSession: sessionId, chatStage: stage } = box.dataset;
  const input = box.querySelector('#chat-input');
  const feed = box.querySelector('.chat-scroll');
  const form = box.querySelector('.chat-composer');
  const keep = previous?.key === key;
  function alignScroll() {
    feed.scrollTop = keep && !previous.nearEnd ? previous.top : feed.scrollHeight;
  }
  function resize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 150) + 'px';
  }
  input.value = drafts.get(key) ?? '';
  resize();
  if (keep) {
    for (const entry of feed.querySelectorAll('.chat-receipt')) entry.open = previous.open.includes(entry.dataset.artifact);
    if (previous.focus) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(previous.start, previous.end);
    }
  }
  alignScroll();
  if (box.dataset.bound) return;
  box.dataset.bound = 'true';
  if (sessionId) call('listSessionFiles', { sessionId }).then(entries => {
    if (!box.isConnected) return;
    const pinned = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 48;
    const groups = new Map(entries);
    for (const slot of box.querySelectorAll('[data-files-for]')) {
      const id = slot.dataset.filesFor;
      const files = groups.get(id) || [];
      const list = files.map(file => attachment(file, id));
      slot.innerHTML = list.slice(0, 2).join('') + (list.length > 2 ? '<details><summary>其余 ' +
        (list.length - 2) + ' 个附件</summary>' + list.slice(2).join('') + '</details>' : '');
    }
    if (pinned) feed.scrollTop = feed.scrollHeight;
  }).catch(onError);
  input.oninput = () => {
    if (input.value) drafts.set(key, input.value);
    else drafts.delete(key);
    resize();
  };
  const retry = box.querySelector('[data-retry]');
  if (retry) retry.onclick = () => {
    const request = data.project.sessions.find(s => s.id === sessionId)?.pendingRequest;
    if (!request) return;
    if (input.value && input.value !== request) return onError(new Error('输入栏有未发送的内容，请先保留当前草稿。'));
    input.value = request;
    input.oninput();
    input.focus();
  };
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      form.requestSubmit();
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const request = input.value.trim();
    if (!request || form.querySelector('.chat-send').disabled) return;
    if (/^[@＠]/.test(request)) { form.querySelector('[data-do=labPlan]').click(); return; }
    form.querySelector('.chat-send').disabled = true;
    drafts.delete(key);
    input.value = '';
    resize();
    feed.scrollTop = feed.scrollHeight;
    try {
      await call('run', { projectId: data.project.id, stage, sessionId, request, adviceOnly: true });
    } catch (error) {
      if (!drafts.has(key)) drafts.set(key, request);
      input.value = drafts.get(key);
      resize();
      form.querySelector('.chat-send').disabled = false;
      onError(error);
    }
  };
}
