import { addEvent, hash, invalidate, now, requireText } from './domain.mjs';
import { addClip, clipImpact, clipStatus, linkPassage, linkedPassages, markRevision, revisionImpact, relinkClip, reviewClip, unlinkPassage } from './clips.mjs';
import { modelLabel } from './local-model.mjs';
import { referenceSeries } from './bridge-reference.mjs';
import { dataRows, readSource } from './sources.mjs';
import { decideDiscussion, planDiscussion, runDiscussion } from './discussion.mjs';
import { promptFor } from './expert-reply.mjs';
import { acceptDirection, addPilot, addDirection, analysisFor, designStudy, discussIdeas, getInvestigation, importNeighbour,
  judgeNovelty, runInvestigation, scoreRecord, studyPayload } from './innovation.mjs';
import { addLessonFeedback, learningSummary, recordLesson } from './learning.mjs';
import { setExhibit, verifyHandoff } from './publication-links.mjs';
import { nextTask, stateMarkdown } from './handoff.mjs';
import { addFiles, keepCopy, libraryBytes, libraryFormats, libraryIndex, previewLibrary, reconnectFile } from './library.mjs';
import { stages } from './flow.mjs';
import { stageWait } from './workflow.mjs';

function waitsFor(p) {
  return Object.fromEntries(stages.map(s => [s.id,stageWait(p,s.id)]));
}

export function researchView(p, waits = waitsFor(p)) {
  return {
    clips:Object.fromEntries((p.clips ?? []).map(c => [c.id,clipStatus(p,c)])), links:linkedPassages(p),
    learning:learningSummary(p), next:nextTask(p,waits), files:libraryIndex(p),
    analyses:Object.fromEntries((p.investigations ?? []).map(d => [d.id,analysisFor(p,d)])),
  };
}

function current(store,form) {
  const p = store.active;
  if (!p || form.projectId !== p.id) throw new Error('当前项目已变化，请在原项目中重试。');
  return p;
}

function prompts(p,form) {
  const d = p.discussions?.find(x => x.id === form.id);
  if (!d) throw new Error('请选择本项目的专家讨论。');
  return d.branches.filter(b => form.branchId ? b.id === form.branchId : b.status !== 'done').map(b => ({
    name:b.name, prompt:promptFor(d,b,form.branchId ? requireText(form.question,'追问',2200) : b.pending || d.question),
  }));
}

export async function readWork(store,form) {
  const p = current(store,form);
  switch (form.op) {
    case 'source': return readSource(store,p,form.ref);
    case 'referenceSeries': return referenceSeries(store,p,form.index);
    case 'rows': return dataRows(store,p,form.id,form.from,form.limit);
    case 'preview': return previewLibrary(store,p,form);
    case 'impact': return clipImpact(p,form.id);
    case 'revisionImpact': return revisionImpact(p,form.id);
    case 'state': return stateMarkdown(p,waitsFor(p));
    case 'prompts': {
      const messages = prompts(p,form);
      return { messages, digest:hash(JSON.stringify(messages)) };
    }
    case 'materials': {
      const payload = studyPayload(p,getInvestigation(p,form.id),form.judge === true,form.pilotDigest);
      return { payload, digest:hash(payload), provider:p.provider, model:modelLabel(p,store.state.settings) };
    }
    default: throw new Error('不支持此项读取。');
  }
}

export function reviewResponse(p,form) {
  const c = p.comments.find(x => x.id === form.id);
  if (!c?.response || !p.draft || p.draft.id !== form.draftId) throw new Error('请先答复意见并重新打开本版稿件。');
  const reason = requireText(form.reason,'复核依据或重开原因',1600);
  const close = form.close === true;
  if (close === Boolean(c.closedAt)) throw new Error('意见状态已变化。');
  c.requiresCheck = true;
  (c.history ??= []).push({ at:now(), actor:p.actor, reason, close, draftId:p.draft.id, response:c.response });
  if (close) { c.closedAt=now(); c.checkedDraftId=p.draft.id; }
  else delete c.closedAt;
  invalidate(p,'review','更新返修意见');
  addEvent(p,close?'复核关闭意见':'重新打开意见',c.id,'review');
}

function setSessionState(p,form) {
  const s = p.sessions.find(x => x.id === form.id);
  if (!s || s.status === 'running') throw new Error('当前会话不可归档。');
  if (form.archived === true) s.archivedAt = now();
  else delete s.archivedAt;
  addEvent(p,s.archivedAt ? '归档会话' : '恢复会话',s.name,s.stage);
}

function recordRequest(p,form) {
  const b = p.discussions?.find(x => x.id === form.id)?.branches.find(x => x.id === form.branchId);
  if (!b) throw new Error('专家分支已变化。');
  b.readAt=now();
}

const changes = {
  reviewClip, linkPassage, unlinkPassage:(p,f) => unlinkPassage(p,f.id),
  revision:(p,f) => markRevision(p,f.id,f.next,f.reason,requireText(f.impact,'更新前的影响范围',100)),
  decide:decideDiscussion, plan:(p,f,store) => planDiscussion(p,f,store.state.settings),
  study:designStudy, pilot:addPilot, compare:scoreRecord, neighbour:importNeighbour, direction:acceptDirection, addDirection,
  lesson:recordLesson, feedback:addLessonFeedback, exhibit:setExhibit,
  verify:(p,f,store) => verifyHandoff(store,p,f), copy:(p,f,store) => keepCopy(store,p,f.id),
  checkResponse:reviewResponse, archiveSession:setSessionState, readBranch:recordRequest,
  learning(p,f) {
    p.learning = f.enabled === true;
    addEvent(p,p.learning?'启用本人判断检查':'关闭本人判断检查','保留既有学习和反馈记录');
    if (p.learning) invalidate(p,'archive','重新检查本人判断');
  },
};

// Stop a pending native dialog or PDF parse from writing into another session
// if the researcher switches project or starts a run from another window.
export async function performWork(store,form,host) {
  const project = current(store,form);
  const { op, id, projectId } = form;
  const guard = () => {
    if (current(store,form) !== project || host.busy()) throw new Error('项目已更新，请重新选择。');
  };
  if (op==='plan' && Array.isArray(form.originalIds) && form.originalIds.length) {
    if (form.originalIds.length>10) throw new Error('一次最多选择 10 份材料。');
    const originals=[];
    for (const originalId of new Set(form.originalIds)) {
      const src=await readSource(store,project,{kind:'original',id:originalId});
      if (src.text.length>24000 || src.text.endsWith('[正文已截断]')) throw new Error('原件超出发送范围，请改选高亮或原文卡。');
      originals.push({originalId,text:src.text,version:src.version,textHash:hash(src.text)});
    }
    guard();
    return store.project(projectId,p=>planDiscussion(p,form,store.state.settings,originals));
  }
  if (Object.hasOwn(changes,op)) return store.project(projectId,p => changes[op](p,form,store));
  if (op === 'clip' || op === 'relink') {
    const source = await readSource(store,project,form.ref,true);
    guard();
    return store.project(projectId,p => op === 'clip' ? addClip(p,source,form) : relinkClip(p,id,source,form));
  }
  if (op === 'addFiles' || op === 'reconnect') {
    const files = await host.choose(libraryFormats,op === 'addFiles');
    if (!files?.length) return false;
    guard();
    if (op === 'reconnect') return reconnectFile(store,projectId,id,files[0]);
    return addFiles(store,projectId,files.slice(0,40),{ copy:form.copy, claim:form.claim, stage:form.stage });
  }
  if (op === 'download') {
    const file = libraryBytes(store,project,id);
    return host.save(file,guard);
  }
  const { start, io } = host;
  if (op === 'runDiscussion') {
    const d = project.discussions?.find(item => item.id === id);
    if (!d) throw new Error('请选择本项目的讨论。');
    if (d.provider !== 'local' && hash(JSON.stringify(prompts(project,form))) !== form.digest) {
      throw new Error('本次问题或上下文已修改，请重新核对。');
    }
    return start('分派专家任务',d.stage,signal => runDiscussion(store,projectId,id,form,io,signal));
  }
  if (op === 'investigate') {
    getInvestigation(project,id);
    return start('核对近邻研究','topic',signal => runInvestigation(store,projectId,id,form,io,signal));
  }
  if (op === 'ideas' || op === 'advice') {
    if (!form.digest || project.provider !== form.provider || form.model !== modelLabel(project,store.state.settings) ||
      form.authorized !== true) throw new Error('请重新核对发送内容、研究模型和授权。');
    const run = op === 'ideas' ? discussIdeas : judgeNovelty;
    return start(op === 'ideas' ? '讨论候选方向' : '分析证据与可行性','topic',signal => run(store,projectId,id,form,io,signal));
  }
  throw new Error('不支持此项研究操作。');
}
