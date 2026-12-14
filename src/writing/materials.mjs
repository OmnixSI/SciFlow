import { hash, numericCsvValue, parseCsv, selectedArtifact } from '../domain.mjs';
import { sourceNames } from '../flow.mjs';
import { columnInfo } from '../series.mjs';
import { calculateColumn } from '../csv-calculation.mjs';
import { usableEvidence } from '../research-decisions.mjs';
import { addClip, clipStatus, getClip, reviewClip } from '../clips.mjs';
import { readSource, sourceIdentity } from '../sources.mjs';

const relations = ['support','limit','counter'];
const digest = data => hash(JSON.stringify(data));
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
export const proofKinds = ['evidence','original','point','row'];

// Do not accept a renderer-supplied excerpt, unit, locator or calculated number.
export function materialSpec(spec) {
  if (!spec || !validId(spec.id) || !['clip','card','row','point','peak','minimum'].includes(spec.kind)) {
    throw new Error('请选择本项目的摘录、证据或数据行。');
  }
  const { id,kind,localOnly,relation } = spec;
  const result = { id,kind,localOnly:localOnly===true,relation:relations.includes(relation) ? relation : 'support' };
  if (kind === 'row' || kind === 'point') {
    if (!Number.isSafeInteger(spec.row) || spec.row < 1) throw new Error('请选择有效数据行。');
    result.row = spec.row;
  }
  if (['row','point','peak','minimum'].includes(kind)) {
    if (!Array.isArray(spec.columns) || !spec.columns.length || spec.columns.length > 12 ||
        spec.columns.some(key=>typeof key !== 'string' || !key.trim() || key.length>120) ||
        spec.columns.length !== new Set(spec.columns).size) throw new Error('请明确选择要使用的列，最多 12 列。');
    result.columns = [...spec.columns];
    if (spec.caption) {
      if (typeof spec.caption!=='string' || !/^[\p{L} ·-]{1,24}$/u.test(spec.caption)) {
        throw new Error('工况简称请用不超过 24 个汉字或字母。数值请从原表选择。');
      }
      result.caption=spec.caption.trim();
    }
  }
  return result;
}

function currentSource(p,ref) {
  const source = sourceIdentity(p,ref);
  if (source.excluded || source.nextId) throw new Error('材料已更新或被排除，请重新定位。');
  if (!source.datasetId && !usableEvidence(p).some(x=>x.id===ref.id)) throw new Error('文献没有纳入本轮证据，请先核对筛选状态。');
  return source;
}

// Cheap invalidation on project changes. Before sending or committing we
// additionally read the protected bytes and reconstruct the complete proof.
export function assertMaterialCurrent(p,scope) {
  const source=currentSource(p,scope.source);
  if (source.version!==scope.version) throw new Error('依据版本已变化，请重新核对原文。');
  const owner=source.datasetId ? p.datasets.find(d=>d.id===source.datasetId) : p.evidence.find(e=>e.id===source.ref.id);
  if (!scope.localOnly && (owner?.localOnly || owner?.attachment?.localOnly)) throw new Error('材料权限已收紧，请改用本地规则。');
  if (scope.clipId) {
    const clip=getClip(p,scope.clipId);
    if (clip.revision!==scope.revision || clipStatus(p,clip)!==scope.status || clip.decisions.length!==scope.decision ||
        (!scope.localOnly && clip.localOnly)) throw new Error('原文定位或采用状态已改变，请重新授权。');
  }
}

function table(store,p,id,cache) {
  if (cache.has(id)) return cache.get(id);
  const d = p.datasets.find(x=>x.id===id);
  if (!d) throw new Error('数据集不属于本项目。');
  const raw = store.getBlob(d.digest).toString('utf8');
  const { rows,columns } = parseCsv(raw);
  if (rows.length !== d.count || digest(columns) !== digest(d.columns)) throw new Error('数据登记与 CSV 原件不符。');
  if (d.calculation) {
    const r = d.calculation;
    const parent = p.datasets.find(x=>x.id===r.inputId && x.digest===r.inputDigest);
    if (!parent || hash(calculateColumn(store.getBlob(parent.digest).toString('utf8'),r).csv)!==d.digest) {
      throw new Error('派生列与输入不符，请重新计算。');
    }
  }
  const value = { d,rows,columns };
  cache.set(id,value);
  return value;
}

function quantity(p,d,key,value) {
  const figure = selectedArtifact(p,'figure')?.body.figure;
  const plot = figure?.dataId === d.id ? figure : p.plot?.dataId === d.id ? p.plot : null;
  const known = columnInfo(key);
  const unit = (d.calculation?.column === key ? d.calculation.unit : '') ||
    (plot?.x === key ? plot.xUnit : [plot?.y,plot?.compareY].includes(key) ? plot.yUnit : '') || known.unit;
  if (known.unit && known.unit !== unit) throw new Error('列名与图表单位不符，请先核对 '+key+'。');
  return { key, label:known.label, value, unit };
}

export function resolveRow(store,p,spec,cache) {
  const figure = spec.kind === 'point' && p.artifacts.find(a=>a.id===spec.id)?.body.figure;
  if (spec.kind==='point' && !figure) throw new Error('找不到该图件，请先核对主图。');
  const { d,rows,columns } = table(store,p,figure?.dataId || spec.id,cache);
  const indexes = spec.columns.map(key=>columns.indexOf(key));
  if (indexes.includes(-1)) throw new Error('数据列已变化，请重选。');
  let row = spec.row, count = 0, ties = 0;
  const stat = ['peak','minimum'].includes(spec.kind) ? spec.kind : 'row';
  if (stat !== 'row') {
    let extreme;
    for (const [i,cells] of rows.entries()) {
      const value = numericCsvValue(cells[indexes[0]]);
      if (!Number.isFinite(value)) continue;
      count++;
      if (!row || (stat==='peak' ? value > extreme : value < extreme)) {
        row = i+1;
        extreme = value;
        ties = 1;
      } else if (value === extreme) ties++;
    }
    if (!row) throw new Error('所选列没有可计算的数值。');
  }
  const source = currentSource(p,{kind:figure?'point':'row',id:spec.id,row});
  const cells = rows[row-1];
  source.text = columns.map((key,i)=>key+' = '+cells[i]).join('\n');
  const values = indexes.map(i=>quantity(p,d,columns[i],cells[i]));
  if (values.some(v=>!Number.isFinite(numericCsvValue(v.value)))) throw new Error('选择的行含空值或非数值，请改选行或列。');
  if (figure) {
    const point = figure.points.find(x=>x.row===row);
    if (point.x !== numericCsvValue(cells[columns.indexOf(figure.x)]) ||
        point.y !== numericCsvValue(cells[columns.indexOf(figure.y)])) throw new Error('图点与原始数据不符。');
  }
  const record = { category:sourceNames[d.kind], stat, values, row,
    ...(count ? { count,ties,method:(stat==='peak'?'最大':'最小')+'值，忽略非数值，并列取首行' } : {}) };
  return { source, text:values.map(v=>v.key+' = '+v.value+(v.unit?' '+v.unit:'')).join('\n'), record };
}

async function resolveOne(store,p,spec,i,cache) {
  let source, text, record, clip, quote, start = 0;
  let localOnly = spec.localOnly;
  if (spec.kind === 'clip') {
    clip = getClip(p,spec.id);
    if (!proofKinds.includes(clip.ref.kind) || ['stale','withdrawn'].includes(clipStatus(p,clip))) {
      throw new Error('仅可使用当前的原文、证据卡、原始行或图点，不能引用模型答复。');
    }
    currentSource(p,clip.ref);
    source = await readSource(store,p,clip.ref);
    if (source.text.slice(clip.start,clip.end) !== clip.quote) throw new Error('摘录无法逐字定位，请重新选择。');
    start = clip.start;
    text = quote = clip.quote;
    if (source.datasetId) {
      const { d,rows,columns } = table(store,p,source.datasetId,cache);
      const row = source.ref.row;
      const values = columns.map((k,j)=>quantity(p,d,k,rows[row-1][j])).filter(v =>
        Number.isFinite(numericCsvValue(v.value)) && text.split('\n').includes(v.key+' = '+v.value));
      if (!values.length) throw new Error('数值高亮须包含完整的列名与数值。也可直接选数据行。');
      record = {category:sourceNames[d.kind],stat:'row',row,values};
    }
  } else if (spec.kind === 'card') {
    source = currentSource(p,{kind:'evidence',id:spec.id});
    quote = text = source.text;
  } else {
    ({ source,text,record } = resolveRow(store,p,spec,cache));
    quote = source.text;
  }
  const owner = source.datasetId ? p.datasets.find(d=>d.id===source.datasetId) : p.evidence.find(e=>e.id===source.ref.id);
  localOnly ||= !!(clip?.localOnly || owner?.localOnly || owner?.attachment?.localOnly);
  if (source.digest && !source.datasetId) store.getBlob(source.digest);
  if (!text?.trim() || !source.locator || quote.length>8000) throw new Error('每条依据须有明确定位且不超过 8,000 字符，请缩小摘录。');
  const relation = clip?.type==='counter' || owner?.relation==='反证' ? 'counter' : spec.relation;
  const id = 'R'+(i+1);
  const proof = { id, relation, text, ...(spec.caption?{caption:spec.caption}:{}), ...(record ? { data:record } : {}) };
  const scope = { source:source.ref, version:source.version, localOnly, proof:digest(proof), clipId:clip?.id,
    revision:clip?.revision, status:clip?.status, decision:clip?.decisions?.length,
    range:[start,quote.length], page:clip?.page };
  const view = { ...proof, title:source.title, locator:clip?.page?'第 '+clip.page+' 页':source.locator,
    kind:source.ref.kind, version:source.version, digest:source.digest, adopted:clip?.status==='adopted',
    localOnly, range:record ? '登记的 CSV' : source.ref.kind==='original'?'原件选段':'证据卡摘录' };
  return { spec,source,quote,start,clip,proof,scope,view };
}

export async function materialsFor(store,p,specs) {
  if (!Array.isArray(specs) || specs.length<1 || specs.length>10) throw new Error('请勾选 1 至 10 条材料。');
  const items = [], cache = new Map(), seen = new Set();
  for (const [i,raw] of specs.entries()) {
    const item = await resolveOne(store,p,materialSpec(raw),i,cache);
    const key = digest([item.source.version,item.start,item.proof.text]);
    if (seen.has(key)) throw new Error('同一段材料重复选择，请保留一条。');
    seen.add(key);
    items.push(item);
  }
  return items;
}

// Called only within the transaction which also replaces the selected range.
export function adoptMaterial(p,item,claim,reason) {
  let clip = item.clip ? getClip(p,item.clip.id) : addClip(p,item.source,{
    quote:item.quote,start:item.start,version:item.source.version,
    type:item.source.datasetId ? 'result' : item.proof.relation==='counter' ? 'counter' : 'evidence',
  });
  if (clipStatus(p,clip)!=='adopted') {
    reviewClip(p,{id:clip.id,status:'adopted',claim,reason});
  }
  if (item.scope.localOnly) clip.localOnly = true;
  return clip;
}
