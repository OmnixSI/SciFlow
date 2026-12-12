// Author-defined numeric pilot for comparing a prediction with a small set
// of computed values. No model-generated code is executed or adopted.
import {hash, newId, now, numericCsvValue, parseCsv} from './domain.mjs';
import {calculateColumn} from './csv-calculation.mjs';

function number(value, name) {
  const n=numericCsvValue(String(value));
  if (!Number.isFinite(n)) throw new Error('请填写有限数值的'+name+'。');
  return n;
}

function checked(value,name,max) {
  const source=typeof value==='string' ? value.trim() : '';
  if (!source || source.length>max) throw new Error(name+'需填写 1–'+max+' 个字符。');
  return source;
}

export function calculatePilot(form) {
  const title=checked(form.title,'要验证的预测',240);
  const unit=checked(form.unit,'结果单位',32);
  const raw=checked(form.raw,'输入表格',5400);
  const expected=number(form.expected,'预测值');
  const tolerance=number(form.tolerance,'绝对容差');
  if (tolerance<0) throw new Error('绝对容差不能小于零。');
  const {columns,rows}=parseCsv(raw);
  if (columns.length>8 || columns.some(c=>/[\r\n\[\]]/.test(c)||c.length>45) ||
      rows.length<2 || rows.length>20) throw new Error('试算限 2–8 列、2–20 组数值，列名不超过 45 字且不能有方括号或换行。');
  for (const [i,row] of rows.entries()) {
    for(const [j,value] of row.entries()) number(value,'第 '+(i+1)+' 行「'+columns[j]+'」');
  }
  const {csv,formula,used,missing}=calculateColumn(raw,{column:'计算值',formula:form.formula});
  if (missing || !used.length) throw new Error('每一行都需要可复算的结果。请核对列名、分母和缺失值。');
  const checks=parseCsv(csv).rows.map((row,i)=>{
    const value=number(row.at(-1),'计算结果');
    const delta=value-expected;
    if (!Number.isFinite(delta)) throw new Error('偏差超出数值范围，请调整单位。');
    // Decimal 4.2 - 4 may exceed 0.2 by a rounding error. Use the precision
    // of the operands only at the boundary of a nonzero tolerance.
    const eps=tolerance>0 ? Number.EPSILON*Math.max(Math.abs(expected),Math.abs(value),tolerance)*4 : 0;
    return {inputs:rows[i].map(Number),value,delta,outside:Math.abs(delta)-tolerance>eps};
  });
  const proof={title,unit,columns,expected,tolerance,formula,checks};
  return {...proof,raw,digest:hash(JSON.stringify([raw,proof]))};
}

export function recordPilot(study,form,actor) {
  const current=study.pilots?.at(-1);
  if ((form.previous||'')!==(current?.digest||'')) throw new Error('试算已有新版本，请刷新后再改。');
  const result=calculatePilot(form);
  if(current?.digest===result.digest) return current;
  const row={id:newId('pilot'),actor,at:now(),...result};
  (study.pilots??=[]).push(row);
  return row;
}

export function checkedPilot(study,digest) {
  const current=study.pilots?.at(-1);
  if(!current || !digest || current.digest!==digest) throw new Error('试算版本已变化，请重新核对。');
  const {raw,...data}=calculatePilot(current);
  if (data.digest!==digest || JSON.stringify(data.columns)!==JSON.stringify(current.columns) ||
      JSON.stringify(data.checks)!==JSON.stringify(current.checks)) {
    throw new Error('试算未通过复算，请核对输入表格和计算式。');
  }
  return data;
}
