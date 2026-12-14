// Deterministic checks are deliberately separate from the role summaries.
// A matching quotation/number is evidence of location, not semantic entailment.
const digits = /(?<![\w.])[-+−]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?(?![\d])/gi;
const number = token => Number(token.replace('−','-'));
const show = n => String(Number(Number(n).toPrecision(7)));
const unitSuffix = unit => unit && unit!=='无量纲' ? ' '+unit : '';
const units = /^(?:°[CF]|%|‰|μm|mm|km|cm|m|mg|kg|g|h|s|ms|Hz|kHz|kPa|MPa|GPa|Pa|mL|L|kN|N|W|kW|V|K|rad|dB|t|rpm|min)(?:[²³]|\/[a-zA-Zμ°]+[²³]?)?(?![a-zA-Z])/i;
const chineseUnits = /^(?:千米每小时|公里每小时|米每秒|千米|毫米|厘米|千克|公斤|小时|毫秒|赫兹|米|秒|克|吨|牛顿|摄氏度)/;
const unitAliases = new Map([['千米每小时','km/h'],['公里每小时','km/h'],['米每秒','m/s'],['千米','km'],
  ['毫米','mm'],['厘米','cm'],['千克','kg'],['公斤','kg'],['小时','h'],['毫秒','ms'],['赫兹','Hz'],
  ['米','m'],['秒','s'],['克','g'],['吨','t'],['牛顿','N'],['摄氏度','°C']]);
function unitAfter(text) {
  const rest = text.trimStart();
  const candidate = rest.match(units)?.[0] || rest.match(chineseUnits)?.[0] || '';
  return unitAliases.get(candidate) ?? candidate;
}

export function differences(proofs) {
  const rows = proofs.filter(x=>x.data);
  if (rows.length!==2) return [];
  const [a,b] = rows;
  return a.data.values.flatMap(x=>{
    const y = b.data.values.find(v=>v.key===x.key && x.unit && v.unit===x.unit);
    if (!y) return [];
    const delta = Number(x.value)-Number(y.value);
    if (!Number.isFinite(delta)) return [];
    return [{ key:x.key, label:x.label, unit:x.unit, value:show(delta), refs:[a.id,b.id],
      formula:a.id+' − '+b.id+' = '+show(x.value)+' − '+show(y.value)+' ≈ '+show(delta)+unitSuffix(x.unit) }];
  });
}

function exactOrRounded(raw,token) {
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isFinite(number(token))) return false;
  if (value === number(token)) return true;
  const significant = token.split(/[Ee]/)[0].replace(/\D/g,'').replace(/^0+/,'').length;
  return significant >= 3 && significant<=15 && Number(value.toPrecision(significant))===number(token);
}

function sourceNumbers(item) {
  if (item.data) return item.data.values;
  return [...item.text.matchAll(digits)].map(m=>({ value:m[0].replace('−','-'),unit:unitAfter(item.text.slice(m.index+m[0].length)) }));
}

export function overclaim(text,sources) {
  const material=sources.map(s=>s.text).join('\n');
  for (const match of text.matchAll(/\b(R\d+)\s*(?:中|的摘录)?(?:未说明|未给出|未明确|未交代|未报告|未提(?:及|供)|没有说明)(?:参与者)?(?:分组|随机)/g)) {
    const excerpt=sources.find(s=>s.id===match[1])?.text;
    if (excerpt && /分组|随机分配|自行选择|自选|自主选择/.test(excerpt)) {
      return match[1]+' 已描述分组或选择方法，请回到摘录检查此条判断。';
    }
  }
  if (/显著|统计学意义|置信区间|p\s*[<=>≤≥]\s*\d/i.test(text) &&
      !/显著|统计学意义|置信区间|p\s*[<=>≤≥]\s*\d/i.test(material)) {
    return '材料未报告统计检验，请保留原来的观察措辞，避免增写显著性结论。';
  }
  if (/自行选择|自主选择|自选/.test(material) && /导致|提高了|提升了|致使|直接改善|因果效应/.test(text)) {
    return '自选分组的观察结果不能单独支持因果表述。';
  }
  if (sources.length && sources.every(s=>s.data)) {
    const excludedPeak=/(?:没有|并无|不存在|无|排除了)(?:其他|更多|别的|更[高低大]|第二|额外|其余)[^，。！？]{0,8}(?:峰|极值|响应)/;
    const fullSpan=/(?:扫描|采样|计算|试验)(?:范围|区间|全程)(?:覆盖|涵盖|为|从|达)[^，。！？]*\d/;
    const assertions=text.split(/[。！？]/).filter(x=>!/(?:无法|不能|难以|尚未|未能|不足以|是否|能否|不应)/.test(x));
    if (assertions.some(x=>excludedPeak.test(x)||fullSpan.test(x))) {
      return '所给数据可定位采样点，不能据此确定完整扫描区间或排除其余峰值。';
    }
  }
  if (sources.every(s=>s.data) && /(?:整个|全|该|此|上述|所选)?(?:区间|范围|曲线|全程)[^。]{0,20}(?:平缓|单调|始终|处处|线性|均匀)|(?:变化平缓|全程单调|完全线性)/.test(text)) {
    return '离散取值的接近不能证明整段曲线的趋势。请核对区间内的其余数据。';
  }
  if (sources.some(s=>s.relation==='counter') && /(?:未观察到|未检出|无显著|没有显著)[^。]{0,25}(?:证明|表明|故|因此)[^。]{0,16}(?:等效|相同|没有影响)/.test(text)) {
    return '未检出差异不能直接说明等效。请核对研究设计和检验界值。';
  }
  return '';
}

function checkText(text,sources) {
  const caution=overclaim(text,sources);
  if (caution) throw new Error(caution);
  if (/\[\s*\d+(?:\s*[,\-，]\s*\d+)*\s*\]|(?:doi\s*[:：]?\s*|doi\.org\/|10\.\d{4,9}\/)|https?:\/\/|第\s*\d+\s*页/iu.test(text)) {
    throw new Error('请移除手写页码、序号、链接或 DOI。引用由已登记的出处生成。');
  }
  const quantities = sources.flatMap(sourceNumbers);
  const derived = differences(sources);
  const items = [...quantities,...derived];
  for (const m of text.matchAll(digits)) {
    const after = text.slice(m.index+m[0].length);
    const unit = unitAfter(after);
    const matches = items.filter(q=>exactOrRounded(q.value,m[0]));
    if (!matches.length) throw new Error('依据中未找到数值 '+m[0]+' 或对应复算结果。');
    if (!matches.some(q=>{
      const required = q.unit==='无量纲' ? '' : q.unit;
      if (!required || unit) return required===unit;
      return after.trimStart().startsWith(required) && !/^[a-zA-Z/]/.test(after.trimStart().slice(required.length));
    })) throw new Error('数值 '+m[0]+' 的单位与依据不同或缺失。请核对列与单位。');
    const context = text.slice(Math.max(0,m.index-70),m.index).split(/[，。；、]/).at(-1);
    const named = quantities.filter(q=>q.key && (context.includes(q.label)||context.includes(q.key)));
    if (named.length && !matches.some(q=>named.some(n=>n.key===q.key))) throw new Error('数值与列名不对应，请核对 '+m[0]+' 的字段。');
  }
  const data = sources.filter(s=>s.data);
  if (data.length && data.length===sources.length && !/[0-9]/.test(text)) {
    throw new Error('单纯数据依据须注明经核对的数值和适用范围。');
  }
  if (data.length && !data.some(s=>s.data.category==='实测') && /实测|现场测得|实地测得/.test(text)) {
    throw new Error('选中的数据类型不能支持实测表述。');
  }
  if (data.length && data.length===sources.length && /唯一|理论极值|精确极值|全局最优|因果关系|必然/.test(text)) {
    throw new Error('离散数据无法支撑唯一性、全局性或因果断言，请缩小范围。');
  }
  if (data.length && /最大|最小|峰值|极值/.test(text) &&
      !data.some(s=>s.data.stat===(text.includes('最小')?'minimum':'peak'))) {
    throw new Error('单行记录不能证明极值。请选择按列复算的最大值或最小值。');
  }
}

export function validatePatch(segments,proofs) {
  if (!Array.isArray(segments) || !segments.length || segments.length>24) throw new Error('请提交 1 至 24 个句段。');
  const candidates = new Map(proofs.map(p=>[p.id,p]));
  const used = new Set();
  let offset = 0;
  const ops = segments.map(part=>{
    if (!part || Object.keys(part).some(k=>!['text','refs'].includes(k)) || typeof part.text!=='string' ||
        !part.text.trim() || !part.text.isWellFormed() || /[\0\r]/.test(part.text) || !Array.isArray(part.refs) ||
        !part.refs.length || part.refs.some(id=>!candidates.has(id)) || part.refs.length>10) {
      throw new Error('每个改写片段须列出授权范围内的来源编号。');
    }
    const refs = [...new Set(part.refs)];
    const sources = refs.map(id=>candidates.get(id));
    checkText(part.text,sources);
    for (const id of refs) used.add(id);
    const start = offset;
    offset += part.text.length;
    if (offset > 8000) throw new Error('本次建议超过 8,000 字符，请缩小选区。');
    return { start,end:offset,text:part.text,refs };
  });
  if (proofs.some(p=>p.relation==='counter' && !used.has(p.id))) {
    throw new Error('提案遗漏了已指定的反例，请补充适用条件并标明反例来源。');
  }
  return { ops, refs:[...used], text:ops.map(o=>o.text).join('') };
}

export function rowSentence({data,caption}) {
  const [first,...others] = data.values;
  const display = v=>show(v.value)+unitSuffix(v.unit);
  const measure = v=>v.label+'为 '+display(v);
  const group=caption?'「'+caption+'」的':'这组';
  if (data.stat==='row') return group+data.category+'记录中，'+data.values.map(measure).join('，')+'。';
  return '在'+group+data.category+'数据中，'+first.label+(/[A-Za-z]$/.test(first.label)?' ':'')+'的'+(data.stat==='peak'?'最大':'最小')+
    '采样值为 '+display(first)+(others.length?'，对应'+others.map(measure).join('，'):'')+
    (data.ties>1?'（存在并列取值）':'')+'。';
}

// Local mode only constructs auditable excerpts and data statements.
// No simulated participants, inferred mechanisms, or discipline-specific cases.
export function ruleStep(step,plan,proofs) {
  const refs = proofs.map(x=>x.id);
  const data = proofs.some(x=>x.data);
  const limits = data ? ['采样取值适用于已登记的数据和工况，模型假设须由作者核对。'] :
    ['只核对摘录位置。研究设计、因果关系和结论强度由作者判断。'];
  switch (step) {
    case 'check': return { refs,summary:data?'按原始行核对数值、单位和派生列。':'选中摘录已与项目登记的文本逐字比对。',limits };
    case 'challenge': return { refs,summary:'检查结论是否超过材料范围。',limits,
      question:data?'这些取值能否排除未采样位置出现更高或更低的响应？':'分组方式、观察条件或相反材料是否限制了推论？' };
    case 'reply': return { refs,summary:data?'不能。可报告采样范围内的值，连续区间的极值需另行验证。':
      '仅凭匹配不能确认这些条件相同。保留不同材料的观察结果，分别标明出处。',limits };
    case 'patch': return { refs,summary:plan.intent==='link'?'保持选句，逐条关联来源。':'按已核对的材料组织候选文字。',limits,
      segments:plan.intent==='link' ? [{text:plan.anchor.quote,refs}] : proofs.map(p=>({
        text:p.data ? rowSentence(p) : (p.relation==='counter'?'另一份材料记载，':'')+p.text+(/[。！？.!?]$/.test(p.text)?'':'。'),
        refs:[p.id],
      })) };
    default: throw new Error('核对步骤无效。');
  }
}
