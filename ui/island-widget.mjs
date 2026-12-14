import { glyph } from './glyphs.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g,c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tabs=[['tasks','任务'],['waiting','待确认'],['stages','阶段'],['usage','用量']];
const time = since => {
  const seconds=Math.max(0, Math.floor((Date.now()-since)/1000));
  return Math.floor(seconds/60)+' 分 '+(seconds%60)+' 秒';
};

export function islandMarkup(state, expanded, floating = false) {
  if (!state) return '';
  const {mode, hidden, label, lists, busy, value=[], since, detached} = state;
  const action = (op,title,symbol,value='',content='',klass='') =>
    '<button type="button" data-island="'+op+'" data-value="'+value+'" title="'+title+'" aria-label="'+title+
    '" class="'+klass+'"'+ (op==='mode'?' aria-pressed="'+(mode===value)+'"':'') + '>' +
    (symbol ? glyph(symbol,16):'') + content + '</button>';
  const audio = '<span class="pulse-lines" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  const ratio = value[1] ? Math.round(100*value[0]/value[1]) : 0;
  const ring = value[1] ? '<svg class="island-meter" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/>' +
    '<circle cx="10" cy="10" r="8" pathLength="100" stroke-dasharray="'+ratio+' 100"/></svg>' : '';
  const indicator = '<div class="island-indicator">' +
    (floating ? '<span class="grab-island" title="按住拖动">'+audio+'</span>':'') +
    '<button type="button" data-island="expand" class="island-main" aria-expanded="'+expanded+
    '" aria-label="研究进度，'+esc(label)+'，'+value.join(' / ')+'" title="'+(floating?'展开或收起':'单击展开，可拖出置顶')+'">' +
    (!floating ? audio:'') + '<span class="progress-title">'+esc(label)+'</span><strong>'+value.join(' / ')+'</strong>'+ring+'</button>' +
    (floating?action('attach','收回主窗口','restore'):'')+'</div>';
  const writing = state.writingControl;
  const writingButtons = writing ? action('writing.focus','定位写作原句','pen','','原句') +
    (writing==='pause' ? action('writing.pause','暂停写作任务','pause','','暂停') :
     writing==='resume' ? action('writing.resume','继续授权路线','play','','继续') :
     busy ? action('stop','停止本轮任务','pause','','停止') : '') : '';
  const actions = hidden ? '' : writing ? writingButtons : busy ? action('stop','停止本轮任务','pause','','停止') :
    floating ? action('focus','回到研究窗口','window','','打开主窗') :
    state.resume ? action('resume','继续未完成任务','play',state.resume,'继续任务') :
    state.hasProject ? action('route','查看研究路线','route','','查看路线') : action('new','新建研究项目','plus','','新建项目');
  const body = !expanded ? '' : '<div class="island-details">' + (hidden ?
    '<p>已隐藏题目、任务和研究材料</p>' :
    '<div class="island-tabs">' + tabs.map(([id,title])=>action('mode',title,null,id,title)).join('')+'</div>' +
    '<div class="island-list">'+lists[mode].map(([name,metric])=>'<div>'+glyph(mode==='usage'?'clock':mode==='tasks'?'branch':'check',15)+
      '<span>'+esc(name)+'</span><b'+(metric==='计时中'?' data-elapsed="'+Number(since)+'"':'')+'>'+
        (metric==='计时中'?time(since):esc(metric))+'</b></div>').join('')+'</div>') +
    '<div class="island-actions">'+actions + (floating || detached ? action('attach','收回主窗口','restore','','收回主窗','island-primary') :
      action('detach','独立窗口置顶','open','','拖出置顶','island-primary')) + '</div></div>';
  return '<div class="island-shell'+(expanded?' is-expanded':'')+(busy?' is-working':'')+
    (!state.motion?' still':'')+'">'+indicator+body+'</div>';
}

export function tickIsland(element) {
  const label = element.querySelector('[data-elapsed]');
  if (label) label.textContent=time(Number(label.dataset.elapsed));
}
