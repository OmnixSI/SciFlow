// Keep author-defined input, recomputation and advice visibly separate.
import {deviationPercent,reviewSections} from '../src/pilot-report.mjs';
const format=n=>String(Number(n.toPrecision(9)));
const percent=(row,target)=>{
  const pct=deviationPercent(row.value,target);
  return pct==null?'—':(pct>0?'+':'')+format(pct)+'%';
};
export function pilotTools(ctx,study,model) {
  const {escape:e,field,fieldPair,formDialog,small,save,note,tag,row,card,time}=ctx;

  function entry(id) {
    const d=study(id), last=d.pilots?.at(-1);
    return formDialog(last?'调整参数试算':'试算最小验证',
      field('title','要验证的预测',last?.title,{required:true,placeholder:'固定哪些条件，比较什么量？'})+
      field('raw','输入 CSV · 首行写列名，每行一组参数',last?.raw,{area:true,rows:5,required:true})+
      note('2–8 列、2–20 行数值，用英文逗号分隔。示例表头为 x1,x2，列名写在方括号中。')+
      fieldPair(field('formula','计算式',last?.formula,{required:true,placeholder:'[x2] / [x1]'}),
        field('unit','结果单位',last?.unit,{required:true,placeholder:'如 Pa 或 无量纲'}))+
      fieldPair(field('expected','预测值',last?.expected,{required:true,placeholder:'如 4'}),
        field('tolerance','绝对容差',last?.tolerance,{required:true,placeholder:'如 0.2'}))+
      note('计算值与预测值的绝对差大于容差，标记为「超出」。例如 4 ± 0.2。'),
      async form=>{
        await save('pilot',{...form,id,previous:last?.digest||''});
        requestAnimationFrame(()=>document.querySelector('.pilot-card')?.scrollIntoView({block:'center'}));
      },
      {wide:true,submit:'在本机试算',text:'保存为独立试算版本，无需模型。计算结果用于核对预测，不能替代实测证据。'});
  }

  function table(trial) {
    const titles=[...trial.columns,'计算值','偏差','相对偏差','核对'];
    const numeric=n=>'<td title="'+e(String(n))+'">'+e(format(n))+'</td>';
    return '<h3>'+e(trial.title)+'</h3>'+
      '<div class="pilot-rule"><code>'+e(trial.formula)+'</code><strong>预测　'+e(format(trial.expected))+
      ' ± '+e(format(trial.tolerance))+'　'+e(trial.unit)+'</strong></div>'+
      '<div class="matrix-scroll"><table class="nearby trial-values"><thead><tr>'+
      titles.map(t=>'<th scope="col">'+e(t)+'</th>').join('')+'</tr></thead><tbody>'+
      trial.checks.map(c=>'<tr>'+c.inputs.map(numeric).join('')+numeric(c.value)+numeric(c.delta)+
        '<td class="trial-percent">'+e(percent(c,trial.expected))+'</td>'+
        '<td>'+tag(c.outside?'超出':'范围内',c.outside?'amber':'green')+'</td></tr>').join('')+'</tbody></table></div>'+
      note(trial.expected===0?'预测值为零，相对偏差无定义。按绝对容差核对。':'相对偏差 = (计算值 − 预测值) ÷ |预测值| × 100%。按绝对容差核对。')+
      note('本机公式试算 · '+time(trial.at)+' · SHA-256 '+trial.digest.slice(0,16)+'…');
  }
  function panel(d) {
    const previous=d.pilots?.slice(0,-1).reverse() || [];
    const t=d.pilots?.at(-1);
    if(!t) return '';
    return card('参数试算 · 第 '+d.pilots.length+' 版',table(t)+
      row(small('调整参数','labTrial',d.id,'pen')+small('请 AI 核对试算','labTrialAdvice',d.id,'bulb',false,t.digest))+
      (previous.length?'<details><summary>查看先前版本 · '+previous.length+'</summary>'+previous.map(table).join('')+'</details>':''),
      tag(t.checks.length+' 组 · '+t.checks.filter(c=>c.outside).length+' 组超出','amber'),'pilot-card');
  }
  function review(d,stale) {
    const a=d.assessment;
    if(!a) return '';
    const {visible,inspect}=reviewSections(a);
    const version=d.pilots?.findIndex(t=>t.digest===a.pilotDigest)??-1;
    const trial=d.pilots?.[version];
    const paragraph=x=>'<div class="trial-comment"><strong>'+e(x.label)+'</strong><p>'+e(x.text)+'</p></div>';
    const modelText=visible.map(paragraph).join('')+
      (inspect.length?'<details class="trial-unverified"><summary>AI 原话含数值，展开核对 · '+inspect.length+' 项</summary>'+
        note('这些数值未通过公式核验。请逐项对照本机试算，确认单位、分母与范围。')+
        inspect.map(paragraph).join('')+'</details>':'');
    const report=trial ? '<div class="trial-summary"><strong>本机试算 · 第 '+(version+1)+' 版　'+
      trial.checks.filter(c=>c.outside).length+' / '+trial.checks.length+' 组超出容差</strong>'+
      '<div class="trial-badges">'+trial.checks.map((c,i)=>'<span>第 '+(i+1)+' 组　<b>'+e(format(c.value))+
        '</b>　'+e(percent(c,trial.expected))+'</span>').join('')+'</div></div>' :
      (a.pilotDigest ? note('找不到本次评阅使用的试算版本，请重新核对。') :
        d.pilots?.length?note('本次评阅没有附上试算表。'):'');
    const body=report+modelText;
    return stale?'<details class="trial-unverified"><summary>材料已变更，查看旧版评阅</summary>'+body+'</details>':body;
  }

  function nextStep(d,stale) {
    const t=d.pilots?.at(-1);
    if(t) return '本机试算第 '+d.pilots.length+' 版，共 '+t.checks.length+' 组，'+
      t.checks.filter(c=>c.outside).length+' 组超出容差。';
    const next=!stale && !d.assessment?.pilotDigest && d.assessment?.next;
    return next?'AI 建议，待核对 · '+next:d.directions[0]?.pilot;
  }
  return {panel,review,nextStep,actions:{labTrial:entry,labTrialAdvice:(id,digest)=>model(id,true,digest)}};
}
