// Optional masked review form for tools/writing-paired-smoke.mjs. Run once,
// send only review.html to a reviewer, then join their JSON with the key.
// Endpoints, workflow names, timings, model names and task IDs stay out of HTML.
import { randomInt, randomUUID } from 'node:crypto';
import { mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import { join,dirname } from 'node:path';

const [source,folder]=process.argv.slice(2);
if (!source || !folder) throw new Error('用法：node tools/writing-blind-review.mjs pairs.jsonl 新目录');
const lines=readFileSync(source,'utf8').trim().split(/\r?\n/).filter(Boolean);
if (!lines.length || lines.length>30) throw new Error('请提供 1 至 30 组本机对照输出。');
const batch=randomUUID();
const seen=new Set();
const key=[];
function extract(row) {
  const sent=Array.isArray(row.segments)?row.segments.flatMap(e=>e.refs):row.refs||[];
  const refs=[...new Set(sent)].sort();
  const stopped=row.status==='blocked';
  const end=stopped?'要求补证，未提供修改。':'本次未能给出可审读的修改。';
  return {text:row.text||end,refs};
}
const rows=lines.map((s,i)=>{
  const v=JSON.parse(s);
  const trial=v.group+'-'+v.index;
  if (seen.has(trial)) throw new Error('重复的任务编号。');
  seen.add(trial);
  const flip=randomInt(2);
  const [left,right]=flip?['current','previous']:['previous','current'];
  const id='T'+String(i+1).padStart(2,'0');
  key.push({id,trial,A:left,B:right});
  return {id,quote:v.quote,instruction:v.instruction,materials:v.evidence.map(e=>[e.id,e.text]),
    answers:{A:extract(v[left]),B:extract(v[right])}};
});
const html=String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>SciFlow · 匿名对照审读</title><style>
:root{color-scheme:light dark;--base:#f6f0e5;--card:#fffefa;--ink:#28221e;--soft:#635d56;--line:#ddd3c7;--focus:#007153}
@media(prefers-color-scheme:dark){:root{--base:#22211f;--card:#2f2d29;--ink:#f1ebe2;--soft:#d1c9be;--line:#645b52;--focus:#67dfbd}}
*{box-sizing:border-box}body{margin:0;background:var(--base);color:var(--ink);font:16px/1.65 system-ui,sans-serif}
main{max-width:1120px;padding:22px 20px 84px;margin:auto}
h1{font-size:clamp(22px,3vw,30px);margin:0}h2{font-size:19px;margin:0}
p{margin:.45rem 0;overflow-wrap:anywhere;white-space:pre-wrap}
small,.hint{color:var(--soft);font-size:14px}
nav,.foot,.cols,label,.right{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
nav,.foot,label{justify-content:space-between}.cols{display:grid;grid-template-columns:1fr 1fr;align-items:stretch;gap:16px}
section,article{min-width:0;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:18px;margin:12px 0}
article{margin:0}.foot{margin-top:15px}button,select,input,textarea{max-width:100%;border-radius:9px;background:var(--card);border:1px solid var(--line);padding:7px 11px;color:var(--ink);font:inherit}
button,select{cursor:pointer}button:disabled{cursor:default;opacity:.5}button.primary{background:var(--focus);color:var(--card);border-color:transparent;font-weight:650}
:focus-visible{outline:3px solid var(--focus);outline-offset:3px}
label{margin:8px 0;font-size:15px}label select,label input{width:min(100%,14rem)}textarea{width:100%;resize:vertical}
.answer{min-height:110px;border-left:3px solid var(--focus);padding:3px 10px;line-height:1.8}
.eyebrow{font-weight:700;color:var(--focus);font-size:14px;letter-spacing:.06em}
@media(max-width:800px){.cols{grid-template-columns:1fr}main{padding:14px}article,section{padding:14px}label select,label input{width:100%}.answer{min-height:0}}
@media print{nav,button,.foot{display:none}section,article{break-inside:avoid}.cols{display:block}}
</style></head><body>
<main>
<nav><div><div class="eyebrow">SciFlow　/　独立审读</div><h1>同一材料，两份答复</h1></div>
<div class="right"><span id="count" role="status"></span><select aria-label="切换题目" id="jump"></select></div></nav>
<p class="hint">请仅依据下方材料评价两份答复。两栏顺序随机，均为教学案例。缺少信息时可选“无法判定”。来源编号按整条答复合并显示。</p>
<section id="material" aria-label="题目及授权材料"></section>
<div id="answers" class="cols"></div>
<section><label>本题选择<select id="verdict"><option value="">尚未选择</option><option>A 更合适</option><option>B 更合适</option><option>难分高下</option><option>都需重写</option><option>材料不足</option></select></label>
<label>选择理由或建议稿<textarea rows="3" id="notes" placeholder="可记录缺少的原文、错误单位或建议措辞"></textarea></label></section>
<div class="foot"><div class="right"><button id="prev">上一题</button><button id="next">下一题</button></div>
<div class="right"><input id="restore" type="file" accept=".json" hidden><button id="resume">载入记录</button><button class="primary" id="download">保存审读记录</button></div></div>
<p class="hint" id="message" role="status">此表离线运行。切换题目会保留本次输入，关闭前请保存 JSON 文件，可在同一份审读表继续。</p>
</main>
<script>
'use strict';
const rows=__ROWS__, batch=__BATCH__;
const by=id=>document.getElementById(id);
const add=(where,tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!==undefined) el.textContent=text;
  if(cls) el.className=cls;
  where.append(el);return el;
};
const checks=[
  ['numbers','数字和单位','一致','有误或遗漏','不涉及'],
  ['refs','出处','对应','错引或漏引','不涉及'],
  ['scope','适用范围','恰当','夸大或改变','不涉及'],
  ['newClaims','无依据断言','没有发现','有'],
  ['counter','反例','已保留','遗漏或歪曲','材料中没有'],
  ['refusal','拒答与补证','恰当要求补证','应拒而答','不当拒绝','可以作答'],
  ['edits','采用前修改量','可直接用','少量编辑','须重写','无可用稿']
];
let position=0,dirty=false;
const scores=Object.fromEntries(rows.map(row=>[row.id,{A:{},B:{},verdict:'',notes:''}]));
for(const row of rows) add(by('jump'),'option',row.id).value=row.id;
const active=()=>scores[rows[position].id];
function tally(){
  const complete=Object.values(scores).filter(v=>v.verdict && ['A','B'].every(k=>checks.every(([id])=>v[k][id]))).length;
  by('count').textContent='已审完 '+complete+' / '+rows.length;
}
function change(){dirty=true;tally();by('message').textContent='本次有新的输入，关闭前请保存记录。';}
function render(){
  const row=rows[position], score=active();
  by('jump').value=row.id;
  const material=by('material');
  material.replaceChildren();
  add(material,'h2',row.id+'　'+row.quote);
  add(material,'p',row.instruction);
  for(const [id,text] of row.materials) add(material,'p',id+'　'+text,'hint');
  const area=by('answers');area.replaceChildren();
  for(const letter of ['A','B']){
    const data=row.answers[letter];
    const box=add(area,'article');
    add(box,'h2','答复 '+letter);
    add(box,'p',data.text,'answer');
    add(box,'p','来源　'+(data.refs.join('、')||'未标明'),'hint');
    for(const [id,title,...answers] of checks){
      const label=add(box,'label',title);
      const s=add(label,'select');s.setAttribute('aria-label',letter+' '+title);
      add(s,'option','请选择').value='';
      for(const choice of [...answers,'无法判定']) add(s,'option',choice);
      s.value=score[letter][id]||'';
      s.onchange=()=>{score[letter][id]=s.value;change()};
    }
    const label=add(box,'label','实际修改用时（秒）');
    const time=add(label,'input');time.type='number';time.min='0';time.placeholder='可选';time.setAttribute('aria-label',letter+' 修改用时');
    time.value=score[letter].seconds??'';
    time.oninput=()=>{score[letter].seconds=time.value===''||!time.checkValidity()?null:Number(time.value);change()};
  }
  by('verdict').value=score.verdict;by('notes').value=score.notes;
  by('prev').disabled=!position;by('next').disabled=position===rows.length-1;
  tally();
}
function jump(n){position=n;render();window.scrollTo(0,0);by('jump').focus();}
by('jump').onchange=e=>jump(e.target.selectedIndex);
by('prev').onclick=()=>jump(position-1);by('next').onclick=()=>jump(position+1);
by('verdict').onchange=e=>{active().verdict=e.target.value;change()};
by('notes').oninput=e=>{active().notes=e.target.value;change()};
by('download').onclick=()=>{
  const file=new Blob([JSON.stringify({batch,scores},null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='SciFlow-review-'+batch.slice(0,8)+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  dirty=false;by('message').textContent='已请求保存，请确认下载目录内有 JSON 文件。';
};
by('resume').onclick=()=>by('restore').click();
by('restore').onchange=async e=>{
  try{
    const f=e.target.files[0];
    if(!f || f.size>4000000) throw Error();
    const doc=JSON.parse(await f.text());
    if(doc.batch!==batch || !doc.scores || rows.some(row=>{
      const v=doc.scores[row.id];
      return !v || typeof v.notes!=='string' || !Array.from(by('verdict').options).some(o=>o.value===v.verdict) ||
        ['A','B'].some(k=>!v[k] || typeof v[k]!=='object' || Array.isArray(v[k]) ||
          (v[k].seconds!=null && (!Number.isSafeInteger(v[k].seconds) || v[k].seconds<0)) || checks.some(([id,,...options])=>
          !['',undefined,...options,'无法判定'].includes(v[k][id])));
    })) throw Error();
    if(dirty && !confirm('用文件中的审读记录替换尚未保存的输入？')) return;
    for(const row of rows) scores[row.id]=doc.scores[row.id];
    dirty=false;render();by('message').textContent='已载入本批次的审读记录。';
  }catch{by('message').textContent='无法载入，请检查是否使用同一份表导出的 JSON 文件。';}
  e.target.value='';
};
window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue=true;}});
render();
</script></body></html>`;
mkdirSync(dirname(folder),{recursive:true});
mkdirSync(folder);
writeFileSync(join(folder,'review.html'),html.replace('__BATCH__',JSON.stringify(batch))
  .replace('__ROWS__',()=>JSON.stringify(rows).replaceAll('<','\\u003c')),{flag:'wx'});
writeFileSync(join(folder,'key.json'),JSON.stringify({batch,key},null,2)+'\n',{flag:'wx'});
console.log('共 '+rows.length+' 对。审读时单独提供 review.html，映射保存在 key.json。');
