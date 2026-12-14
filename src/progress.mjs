import { expertRoles } from './expert-roles.mjs';
import { stages } from './flow.mjs';
import { clipStatus, linkedPassages } from './clips.mjs';
import { activeLesson, gates } from './learning.mjs';

export const modes = ['tasks', 'waiting', 'stages', 'usage'];
export const materials = { solid:'实色', glass:'原生 Liquid Glass', vibrancy:'系统半透明', mica:'Windows Mica', acrylic:'Windows Acrylic' };

export function islandBounds(area,point,expanded,align = false) {
  const width = expanded ? 348 : 252;
  const height = expanded ? 310 : 54;
  const minX = area.x + 8, minY = area.y + 8;
  const maxX = area.x + area.width - width - 8;
  const maxY = area.y + area.height - height - 8;
  let x = Math.min(maxX,Math.max(minX,Math.round(point.x - width / 2)));
  let y = Math.min(maxY,Math.max(minY,Math.round(point.y - 27)));
  if (align) {
    if (x-minX < 36) x=minX;
    if (maxX-x < 36) x=maxX;
    if (y-minY < 36) y=minY;
    if (maxY-y < 36) y=maxY;
  }
  return {x,y,width,height};
}

// This fixed vocabulary is the only data available to the detached window.
// No question, path, original text, project title, raw error or API credential crosses the IPC boundary.
export function progressSnapshot(p, job, options = {}) {
  const { mode, material, detached, locked, motion } = options;
  const frame = { mode:modes.includes(mode) ? mode : 'tasks', material:materials[material] || materials.solid,
    detached:!!detached, motion:motion !== false };
  if (locked) return { ...frame, hidden:true, label:'SciFlow · 隐私模式' };
  const completed = stages.filter(s=>p?.selected[s.id]).length;
  const stage = stages.find(s=>s.id === job?.stage) || stages.find(s=>!p?.selected[s.id]) || stages.at(-1);
  const discussions = p?.discussions ?? [];
  const studies = p?.investigations ?? [];
  const d = discussions.find(x=>x.status === 'running') || (job ? undefined : discussions.at(-1));
  const search = studies.find(x=>x.status === 'running');
  const work = d?.branches.map(b=>[expertRoles[b.role]?.name || '专家任务',({
    ready:'待授权',queued:'待执行',running:'处理中',done:'已返回',failed:'待重试',interrupted:'已中断',
  })[b.status]]) || [];
  const stageList = stages.map(s=>[s.title,p?.selected[s.id]?'已采用':job?.stage === s.id ? '处理中' : '待交接']);
  let tasks = work;
  if (search) {
    tasks = ['近邻工作','术语与引文','反例与更正'].map((title,i)=>{
      const log = [...new Map(search.log.filter(x=>x.round===i+1).map(x=>[x.key,x])).values()];
      return [title,log.length ? log.filter(x=>x.status==='done').length+' / '+log.length+' 个来源' : '待检索'];
    });
  }
  const writing=options.writing;
  const inEditor=!!writing && (writing.active || (!job && writing.pending>0));
  if (inEditor) tasks=['依据核对','反证审查','定向答复','论文写作'].map((label,i)=>[
    label,writing.steps[i]?'已有回执':writing.active?'待回执':'未完成',
  ]);
  if (!tasks.length) tasks = [stageList[stages.indexOf(stage)]];
  const waiting = p ? [
    ['写作待处理',writing?.pending||0],
    ['待决定的讨论',discussions.filter(x=>!x.decision && x.status!=='running').length],
    ['待核查的高亮',(p.clips??[]).filter(c=>['stale','saved'].includes(clipStatus(p,c))).length],
    ['稿段依据变化',linkedPassages(p).filter(x=>x.state!=='current').length],
    ['未结审阅意见',p.comments.filter(x=>!x.response || (x.requiresCheck && !x.closedAt)).length],
    ['本人的研究判断',p.learning?Object.keys(gates).filter(k=>!activeLesson(p,k)).length:0],
    ['待重试的查新',studies.filter(x=>['partial','interrupted'].includes(x.status)).length],
  ].filter(row=>row[1]) : [];
  const pending = waiting.reduce((n,row)=>n+row[1],0);
  const models = (writing?.calls||0) + discussions.reduce((n,x)=>n+x.calls,0) + studies.reduce((n,x)=>n+x.modelCalls,0);
  const localModels = (writing?.local||0) + discussions.reduce((n,d)=>n+(d.provider==='loopback'?d.calls:0),0) + studies.reduce((n,d)=>n+(d.localModelCalls||0),0);
  const requests = studies.reduce((n,x)=>n+x.calls,0);
  const usage = [['模型调用',models+' 次'],['外部检索请求', requests+' 次'],['本轮耗时',job?'计时中':'空闲'],
    ['计费金额',!models?'未使用模型':models===localModels?'本机服务':'以服务商账单为准']];
  const titles = { tasks:!p?'研路 · 工作台':inEditor?(writing.active?'写作协作':'写作待处理'):search?'创新查新':d?.status==='running'?'专家研讨':
      job?stage.title:completed===stages.length?'交接完成':stage.title, stages:'研究阶段', waiting:'待确认', usage:'模型调用' };
  const values = { tasks:inEditor?[writing.done,4]:d?.status==='running'?[work.filter(x=>x[1]==='已返回').length,work.length]:[completed,stages.length],
    stages:[completed,stages.length], waiting:[pending], usage:[models] };
  const resume = !job && (discussions.some(x=>['interrupted','partial'].includes(x.status))?'discussion':
    studies.some(x=>['interrupted','partial'].includes(x.status))?'study':'');
  const writingControl=inEditor?(writing.status==='running'?'pause':writing.paused?'resume':'focus'):'';
  return { ...frame, writingControl, label:titles[frame.mode], value:values[frame.mode], since:job?.since,
    busy:!!job, stopping:!!job?.controller?.signal.aborted, resume, hasProject:!!p,
    lists:{ tasks, stages:stageList, waiting:waiting.length?waiting:[['已无待确认事项','✓']], usage } };
}
