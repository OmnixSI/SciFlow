import { addEvent, clean, hash, invalidate, newId, now, requireText, selectedArtifact } from './domain.mjs';
import { currentCards } from './revisions.mjs';
import { linkedPassages } from './clips.mjs';

export const gates = { topic:'对照原文', method:'预判实验', archive:'独立核算' };

function version(p,stage) {
  const inputs={
    topic:[p.question,p.scope,p.hypothesis,currentCards(p),p.papers.map(r=>[r.id,r.status])],
    method:[p.question,p.hypothesis,p.protocol,p.methods,p.links],
    archive:[p.draft?.id,p.selected.figure,p.comments,p.selected.review,linkedPassages(p).map(x=>[x.id,x.state])],
  };
  return hash(JSON.stringify(inputs[stage]));
}

export function activeLesson(p,stage) {
  const attempt=p.lessons?.findLast(x=>x.stage===stage);
  return attempt && attempt.version===version(p,stage)?attempt:null;
}

export function learningBlocker(p,stage) {
  if(!p.learning || !Object.hasOwn(gates,stage) || activeLesson(p,stage)) return '';
  return '请在「我的学习」完成本人判断 · '+gates[stage]+'。';
}

export function checkPoint(p) {
  const figure=selectedArtifact(p,'figure')?.body.figure;
  if(!figure || figure.points.length<2) return null;
  const [a,b]=figure.points;
  return { column:figure.y,unit:figure.yUnit,kind:figure.source,
    rowA:a.row,rowB:b.row,first:a.y,second:b.y,artifactId:p.selected.figure };
}

export function recordLesson(p,form) {
  const {stage}=form;
  if(!Object.hasOwn(gates,stage)) throw new Error('学习项目无效。');
  const reasoning=requireText(form.reasoning,'本人判断及依据',3000);
  const boundary=requireText(form.boundary,'适用边界或可以推翻判断的条件',2000);
  const entry={id:newId('study-step'),stage,at:now(),actor:p.actor,reasoning,boundary,version:version(p,stage)};
  if(stage==='topic') {
    const card=p.evidence.find(c=>c.id===form.evidenceId);
    if(!card?.locator || !card.excerpt || p.revisions?.some(x=>x.previous===card.id) ||
      p.papers.some(x=>x.id===card.paperId && x.status==='排除')) throw new Error('请先核读一条可定位的当前原文摘录。');
    const quote=requireText(form.quote,'支持你判断的原文短句',1500);
    if(!card.excerpt.includes(quote)) throw new Error('引文与所选证据卡不一致，请按原文摘录。');
    Object.assign(entry,{evidenceId:card.id,quote,locator:card.locator});
  }
  if(stage==='method') {
    if(!p.protocol) throw new Error('请先冻结 S6 方案。');
    entry.protocolId=p.protocol.id;
    entry.visibility=p.protocol.kind;
    entry.visibleData=p.datasets.map(d=>d.digest);
    entry.holdout=requireText(form.holdout,'未参与发现的验证条件或探索边界',1300);
  }
  if(stage==='archive') {
    const q=checkPoint(p);
    if(!q || !p.draft || p.draft.stale || !p.selected.review) throw new Error('请先生成当前图件、稿件并完成内审。');
    const difference=q.second-q.first;
    const answer=Number(requireText(form.answer,'独立计算的差值',80));
    if(!Number.isFinite(answer) || !Number.isFinite(difference) ||
        Math.abs(answer-difference)>Math.max(1e-12,Math.abs(difference)*0.0005)) {
      throw new Error('差值与图点不符。请用第二行减第一行，保留至少五位有效数字。');
    }
    entry.calculation={...q,answer,difference};
  }
  (p.lessons??=[]).push(entry);
  p.contributions.unshift({id:newId('note'),stage,actor:p.actor,at:entry.at,text:gates[stage]+' · '+reasoning});
  invalidate(p,'archive','本人更新研究判断');
  addEvent(p,'本人完成'+gates[stage],entry.id,stage);
  return entry;
}

export function addLessonFeedback(p,form) {
  const entry=p.lessons?.find(x=>x.id===form.id);
  if(!entry) throw new Error('这条本人判断已不存在。');
  (entry.feedback??=[]).push({at:now(),recordedBy:p.actor,text:requireText(form.text,'导师反馈或自我修订',3000)});
  invalidate(p,'archive','补充本人判断的复核记录');
}

export function freezeStudy(p,form) {
  if(!p.methods.length) throw new Error('先登记本研究的方法。');
  if(p.methods.length>1 && !p.links.length) throw new Error('多方法研究需要说明方法之间的连接。');
  const plan=requireText(form.plan,'验证方案与失败判据',5000);
  if(p.protocol) (p.protocolHistory??=[]).push(p.protocol);
  invalidate(p,'method','冻结了新方案');
  p.protocol={id:newId('plan'),at:now(),plan,links:structuredClone(p.links),methods:structuredClone(p.methods),
    kind:p.datasets.length?'探索性 · 冻结时已有登记数据':'预先计划 · 冻结时尚无登记数据',
    visibleData:p.datasets.map(d=>({id:d.id,kind:d.kind,digest:d.digest})),owner:p.actor,
    purpose:clean(form.purpose,1100),holdout:clean(form.holdout,1500),tolerance:clean(form.tolerance,900),
    deviation:clean(form.deviation,1500),dictionary:clean(form.dictionary,1800)};
  addEvent(p,'冻结验证方案',p.protocol.id+' · '+p.protocol.kind,'method');
}

export function learningSummary(p) {
  return {checks:Object.fromEntries(Object.keys(gates).map(k=>[k,activeLesson(p,k)?.id||''])),exercise:checkPoint(p)};
}
