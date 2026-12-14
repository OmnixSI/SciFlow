import { stages,sectionNames } from './flow.mjs';
import { selectedArtifact } from './domain.mjs';
import { clipStatus, linkedPassages } from './clips.mjs';
import { activeLesson, gates } from './learning.mjs';

const line = text => String(text??'').replace(/[\r\n\t]+/g,' ').replace(/[\\\x60*_[\]#|~<>]/g,'\\$&');

export function nextTask(p,waits={}) {
  const unresolved=linkedPassages(p).find(x=>x.state!=='current');
  if(unresolved) return {view:'writing',text:'复核'+sectionNames[unresolved.section]+'的逐句依据'};
  const pending=p.comments.find(c=>!c.response || (c.requiresCheck && !c.closedAt));
  if(pending) return {view:'review',text:'处理'+sectionNames[pending.section]+'的审阅意见'};
  const stage=stages.find(s=>!p.selected[s.id]);
  if(!stage) return {view:'archive',text:'核对归档清单和成果版本'};
  if(p.learning && gates[stage.id] && !activeLesson(p,stage.id) && waits[stage.id]?.includes('本人判断')) {
    return {view:'learning',text:'记录本人判断 · '+gates[stage.id]};
  }
  if(stage.id==='topic' && !p.question) return {view:'innovation',text:'从研究范围提出可验证的问题'};
  return {view:stage.id, text:waits[stage.id] || '生成并核对'+stage.title+'的交接产物'};
}

export function stateMarkdown(p,waits={}) {
  const action=nextTask(p,waits);
  const adopted=(p.clips??[]).filter(c=>clipStatus(p,c)==='adopted');
  const data=stages.map(s=>{
    const a=selectedArtifact(p,s.id);
    return '- '+s.title+'　'+(a?line(a.body.title)+' · '+line(a.id)+' · SHA-256 '+a.checksum:'等待交接');
  });
  const last=p.contributions[0];
  return ['# '+line(p.name),'## 当前问题',line(p.question||p.scope||'尚未设定题目'),
    '## 本人最近的决定',last?line(last.text):'尚未记录本人决定。',
    '## 下一步',line(action.text),'## 六阶段采用版本',data.join('\n'),
    '## 需要核对的依据',[
      '本人采用 '+adopted.length+' 条高亮，关联稿段 '+linkedPassages(p).length+' 处。',
      '数据文件 '+p.datasets.length+' 份，原文卡 '+p.evidence.length+' 张。',
      ...p.datasets.map(d=>'- '+line(d.name)+' · SHA-256 '+d.digest),
    ].join('\n'),'本文档由项目记录生成。恢复研究请以本机版本和原件摘要为准。'].join('\n\n')+'\n';
}

// A reproducible archive contains the selected research outputs. Private notes,
// rejected alternatives, raw expert messages and local file paths stay in the store.
export function archiveSnapshot(p) {
  const copy=structuredClone(p);
  // The main thread also has compact copies of expert replies. Strip both
  // representations so that rejected material cannot reappear in the export.
  const privateReceipts = new Set(copy.artifacts.filter(a => a.body.discussionId).map(a => a.id));
  copy.artifacts = copy.artifacts.filter(a => !privateReceipts.has(a.id));
  for (const session of copy.sessions) {
    session.artifactIds = session.artifactIds.filter(id => !privateReceipts.has(id));
    session.messages = session.messages.filter(m => !privateReceipts.has(m.artifactId));
    if (privateReceipts.has(session.inherited?.artifactId)) session.inherited = null;
  }
  // Proposal text, instructions, dissent and decision reasons stay in the workspace.
  if (copy.writingDecisions) {
    copy.writingDecisions=copy.writingDecisions.filter(d=>d.decisionId===p.draft?.decisionId)
      .map(({decisionId,action,actor,at,oldId,newId,restoredFrom,checksum,claimId})=>
        ({decisionId,action,actor,at,oldId,newId,restoredFrom,checksum,claimId}));
  }
  delete copy.writingExample;
  delete copy.discussions;
  delete copy.investigations;
  delete copy.lessons;
  delete copy.assets;
  copy.events = copy.events.filter(event => !event.private &&
    ![...privateReceipts].some(id => event.detail?.includes(id)));
  if (copy.clips) {
    const linked=new Set(linkedPassages(p).filter(x=>x.state==='current').map(x=>x.clipId));
    copy.clips=copy.clips.filter(c=>linked.has(c.id)).map(c=>({
      id:c.id,ref:c.ref,version:c.version,revision:c.revision,locator:c.locator,start:c.start,end:c.end,
      type:c.type,stage:c.stage,actor:c.actor,status:c.status,at:c.at,digest:c.digest,page:c.page,
    }));
    copy.passageLinks=linkedPassages(p).filter(x=>x.state==='current');
  }
  return copy;
}
