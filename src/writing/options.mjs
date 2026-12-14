// UI-safe configuration and labels. A provider name is not evidence of an
// available reasoning tier. The current adapters cannot attest to Ultra.
export const cooperationModes = { local:'本地规则', model:'同模型分工', cross:'跨模型复核', manual:'手动交接' };
export const intents = { check:'核对这句话', rewrite:'据此改写', draft:'据此起草', counter:'补充反例', comment:'回应导师', link:'关联依据' };
export const roles = { check:'依据核对', challenge:'反证审查', writer:'论文写作' };
export const steps = ['check','challenge','reply','patch'];
export const labels = { check:'独立核对', challenge:'反证质询', reply:'定向答复', patch:'修改提案' };
export const states = { authorized:'已授权', running:'运行中', pausing:'本步后暂停', paused:'已暂停', waiting:'等待回填',
  interrupted:'待恢复', uncertain:'送达未知', failed:'待处理', blocked:'需补证', cancelled:'已取消', frozen:'已冻结',
  review:'待作者判断', accepted:'已入稿', rejected:'已拒绝', deferred:'已暂缓', expired:'授权已到期' };
export const finalStates = ['cancelled','accepted','rejected','frozen','expired'];
export const modelProviders = ['loopback','deepseek','codex'];
export const defaults = { enabled:true, allowAuto:true, allowCross:false, mode:'local', continuous:true,
  calls:6, minutes:5, input:96000, output:24000, retention:30, check:'loopback',challenge:'loopback',writer:'loopback' };
export const ranges = { calls:[1,12], minutes:[1,30], input:[1000,500000], output:[256,96000], retention:[1,365] };

export function options(value = {}) {
  const result = {};
  for (const [key,fallback] of Object.entries(defaults)) {
    const v = value[key] ?? fallback;
    const valid = Object.hasOwn(ranges,key) ? Number.isSafeInteger(v) && v>=ranges[key][0] && v<=ranges[key][1] :
      key === 'mode' ? typeof v==='string' && Object.hasOwn(cooperationModes,v) :
      Object.hasOwn(roles,key) ? modelProviders.includes(v) : typeof v==='boolean';
    if (!valid) throw new Error('协作设置无效，请检查模型、预算与保留天数。');
    result[key] = v;
  }
  if (!result.allowAuto) result.continuous = false;
  if (!result.allowCross && result.mode==='cross') throw new Error('请先明确允许跨模型转交。');
  return result;
}

export const ultra = { available:false, reason:'当前连接无法确认 Ultra 推理档位。多轮核对可在写作范围中单独设置。' };
export const defaultsDisplay = { feedback:'system', textSize:17, lineHeight:1.9, focus:false };
export function writingDisplay(value = {}) {
  return { feedback:['system','reduced','off'].includes(value.feedback)?value.feedback:'system',
    textSize:[16,17,18,19,20].includes(value.textSize)?value.textSize:17,
    lineHeight:[1.7,1.8,1.9,1.95,2].includes(value.lineHeight)?value.lineHeight:1.9,
    focus:value.focus===true };
}
