import { addEvent, clean, hash, inputsMatch, invalidate, newId, now, requireText, selectedArtifact } from './domain.mjs';
import { affectedSources, usesSource } from './revisions.mjs';
import { getClip, linkedPassages } from './clips.mjs';

export function exhibitArtifacts(p) {
  const primary = selectedArtifact(p,'figure');
  const stale = affectedSources(p);
  if (primary && (hash(JSON.stringify(primary.body)) !== primary.checksum || usesSource(primary, stale))) {
    throw new Error('主图来源已变化，请重新计算并核对图件。');
  }
  const additional = (p.exhibits ?? []).filter(x=>x.artifactId!==primary?.id).map(x=>{
    const a=p.artifacts.find(item=>item.id===x.artifactId);
    if(!a?.body.figure || hash(JSON.stringify(a.body))!==x.checksum || a.checksum!==x.checksum ||
       usesSource(a,stale)) {
      throw new Error('附图来源已变化，请先检查或移除该图。');
    }
    return a;
  });
  return [primary,...additional].filter(Boolean);
}

export function setExhibit(p,form) {
  const a=p.artifacts.find(x=>x.id===form.id && x.stage==='figure' && x.body.figure);
  if(!a) throw new Error('请选择已生成的图件版本。');
  const list=p.exhibits??=[];
  const match=list.findIndex(x=>x.artifactId===form.id);
  if(form.remove===true) {
    if(match<0) throw new Error('该图已从稿件移除。');
    list.splice(match,1);
  } else {
    if(hash(JSON.stringify(a.body))!==a.checksum || usesSource(a,affectedSources(p))) {
      throw new Error('请选择来源仍有效的图件。');
    }
    if(!inputsMatch(p,'figure',a.inputs) && form.checked!=='on') throw new Error('旧输入的图件需要本人确认对照口径和适用性。');
    const item={id:newId('exhibit'),artifactId:a.id,checksum:a.checksum,actor:p.actor,at:now(),
      purpose:requireText(form.purpose,'此图的论证职责',500),caption:clean(form.caption,300),historical:!inputsMatch(p,'figure',a.inputs)};
    if(match<0 && list.length>=8) throw new Error('一份稿件最多固定八幅附图。');
    if(match<0) list.push(item);
    else list[match]=item;
  }
  invalidate(p,'review','稿件图表组合更新');
  addEvent(p,form.remove?'取消固定图件':'固定稿件图件',a.body.summary,'writing');
}

export function verifyHandoff(store,p,form) {
  const item=selectedArtifact(p,form.stage);
  if(!item || item.id!==form.id) throw new Error('请打开当前采用版本。');
  const checks=[];
  function verify(condition,title) {
    if(!condition) throw new Error(title+'未通过，请重新生成该阶段。');
    checks.push(title);
  }
  verify(hash(JSON.stringify(item.body))===item.checksum,'产物摘要');
  verify(inputsMatch(p,item.stage,item.inputs) && item.inputs.every(dep=>
    hash(JSON.stringify(selectedArtifact(p,dep.stage)?.body))===dep.checksum),'上游交接');
  verify(!usesSource(item,affectedSources(p)),'输入来源版本');
  const refs=item.body.datasetRefs ?? [];
  for(const ref of refs) verify(hash(store.getBlob(ref.digest))===ref.digest, '数据文件 '+ref.id);
  const sources=p.evidence.filter(ev=>item.evidenceIds?.includes(ev.id));
  for(const c of sources) {
    verify(c.locator && c.excerpt,'证据定位 '+c.id);
    if(c.attachment) store.getBlob(c.attachment.digest);
  }
  const fig=item.body.figure;
  if(fig) {
    const d=p.datasets.find(x=>x.id===fig.dataId);
    verify(d?.digest===fig.dataHash && hash(store.getBlob(fig.dataHash))===d.digest,'原始数据');
    verify(fig.xUnit && fig.yUnit,'图表单位');
  }
  if(['writing','review','archive'].includes(item.stage)) {
    verify(p.draft && !p.draft.stale,'稿件版本');
    verify(!linkedPassages(p).some(x=>x.state!=='current'),'逐句依据');
    exhibitArtifacts(p);
  }
  const entry={ id:newId('release'),at:now(),actor:p.actor,artifactId:item.id,checksum:item.checksum,
    checks,stage:item.stage,reason:requireText(form.reason,'本人核对的内容与放行理由',1800) };
  (p.handoffs??=[]).push(entry);
  addEvent(p,'本人复核交接',item.body.title+' · '+checks.length+' 项核验',item.stage);
  return entry;
}

export function withCitations(p,section,numberFor) {
  const links=linkedPassages(p).filter(l=>l.section===section.key);
  if(links.some(l=>l.state!=='current')) throw new Error('稿段的引用依据待复核，请重新定位或解除关联。');
  const anchored=new Set(), markers=new Map();
  for(const link of links.sort((a,b)=>a.end-b.end)) {
    const clip=getClip(p,link.clipId);
    if(!['evidence','original'].includes(clip.ref.kind)) continue;
    const n=numberFor(clip.ref.id,clip);
    if (!n) throw new Error('所选原文未纳入本次文献范围，请核对证据卡。');
    anchored.add(clip.ref.id);
    const offset=link.end-(/[。.!?！？]$/u.test(link.quote)?1:0);
    if(!markers.has(offset)) markers.set(offset,new Set());
    markers.get(offset).add(n);
  }
  const unplaced=section.refs.filter(id=>!anchored.has(id)).map(id=>numberFor(id)).filter(Boolean);
  if(unplaced.length) {
    const end=section.text.trimEnd().length;
    const offset=end-(/[。.!?！？]$/u.test(section.text.slice(0,end))?1:0);
    if(!markers.has(offset)) markers.set(offset,new Set());
    for(const n of unplaced) markers.get(offset).add(n);
  }
  let text=section.text;
  for(const [pos,refs] of [...markers].sort(([a],[b])=>b-a)) text=text.slice(0,pos)+'['+[...refs].join(',')+']'+text.slice(pos);
  return text;
}
