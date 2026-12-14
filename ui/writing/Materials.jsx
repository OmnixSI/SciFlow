import React,{useMemo,useState} from 'react';
import {currentDatasets,currentCards} from '../../src/revisions.mjs';
import {plotLabels} from '../../src/series.mjs';
import {Icon} from './ActionButton.jsx';

const names={support:'支持',limit:'限制',counter:'反例'};
const same=(a,b)=>a.id===b.id && a.kind===b.kind && a.row===b.row && String(a.columns)===String(b.columns);
export const dataType='application/x-sciflow-material';

export function sourceName(p,spec) {
  if (spec.kind==='clip') return p.clips?.find(c=>c.id===spec.id)?.title;
  if (spec.kind==='card') return p.evidence.find(e=>e.id===spec.id)?.title;
  const dataset=spec.kind==='point'?p.artifacts.find(a=>a.id===spec.id)?.body.figure?.dataId:spec.id;
  return (p.datasets.find(d=>d.id===dataset)?.name||'未定位数据')+' · '+(
    spec.kind==='peak'?'最大值':spec.kind==='minimum'?'最小值':'第 '+spec.row+' 行');
}

export function Candidates({project,materials,update}) {
  return materials.length>0 && <div className="w-candidates">
    {materials.map((spec,i)=>{
      const set=changes=>update(materials.map((m,j)=>j===i?{...m,...changes}:m));
      return <div className="w-candidate" key={i}>
        <div className="w-row"><span className="w-ref">R{i+1}</span><b>{sourceName(project,spec)}</b>
          <button className="w-icon" aria-label={'移除材料 R'+(i+1)} onClick={()=>update(materials.filter((_,j)=>i!==j))}><Icon name="close"/></button>
        </div>
        {spec.columns && <><small>{spec.columns.join(' · ')}</small>
          <input aria-label={'材料 R'+(i+1)+' 的工况简称'} placeholder="工况简称（可选，将随材料发送）" maxLength={24}
            value={spec.caption||''} onChange={e=>set({caption:e.target.value})}/></>}
        <div className="w-row">
          <select aria-label={'材料 R'+(i+1)+' 的关系'} value={spec.relation||'support'} onChange={e=>set({relation:e.target.value})}>
            {Object.entries(names).map(([k,v])=><option value={k} key={k}>{v}</option>)}
          </select>
          <label className="w-check"><input type="checkbox" checked={spec.localOnly===true} onChange={e=>set({localOnly:e.target.checked})}/>仅在本机核对</label>
        </div>
      </div>;
    })}
  </div>;
}

function RowSelector({project:p,add,materials}) {
  const datasets=currentDatasets(p);
  const artifact=p.artifacts.find(a=>a.id===p.selected.figure);
  const fig=artifact?.body.figure;
  const [id,select]=useState(fig?.dataId || datasets[0]?.id);
  const d=datasets.find(x=>x.id===id)||datasets[0];
  const suggested=data=>fig && [fig.y,fig.x].every(k=>data?.numeric?.includes(k))?[fig.y,fig.x]:data?.numeric?.slice(0,2)||[];
  const [columns,set]=useState(()=>suggested(d));
  const [kind,method]=useState('peak');
  const [row,choose]=useState(1);
  if (!d) return <p className="w-hint">在方法与实验中登记 CSV 后，即可按列复算。</p>;
  const selected=d.id===fig?.dataId;
  const first=columns[0] || '';
  const spec={kind,id:kind==='point'?artifact?.id:d.id,columns,...(['point','row'].includes(kind)?{row}:{})};
  return <div className="w-picker">
    <label>数据集<select value={d.id} aria-label="数据集" onChange={e=>{
      const next=datasets.find(x=>x.id===e.target.value);
      select(next.id);set(suggested(next));choose(1);method('peak');
    }}>{datasets.map(x=><option key={x.id} value={x.id}>{x.name} · {x.count} 行</option>)}</select></label>
    <div className="w-two">
      <label>核对方式<select value={kind} onChange={e=>{method(e.target.value);if(e.target.value==='point')choose(fig.points[0].row);}}>
        <option value="peak">列最大值</option><option value="minimum">列最小值</option><option value="row">指定数据行</option>
        {selected && <option value="point">当前图点</option>}
      </select></label>
      {kind==='point'?<label>图点所在行<select value={row} onChange={e=>choose(Number(e.target.value))}>
        {fig.points.map(x=><option key={x.row} value={x.row}>第 {x.row} 行 · {x.x}</option>)}</select></label>:
        kind==='row'?<label>数据行<input aria-label="数据行" type="number" value={row||''} min="1" max={d.count}
          onChange={e=>choose(Number(e.target.value))}/></label>:
        <label>主列<select aria-label="复算列" value={first} onChange={e=>set([e.target.value,...columns.filter(c=>c!==e.target.value).slice(0,11)])}>
          {d.numeric.map(k=><option key={k} value={k}>{k}</option>)}</select></label>}
    </div>
    <details><summary>使用 {columns.length} 列 · {columns.join('、')||'请选择'}</summary>
      <div className="w-column-list">{d.numeric.map(k=><label key={k} className="w-check">
        <input type="checkbox" checked={columns.includes(k)} disabled={k===first && ['peak','minimum'].includes(kind)}
          onChange={e=>set(e.target.checked?[...columns,k]:columns.filter(x=>x!==k))}/>{k}</label>)}</div>
    </details>
    {selected && <small>{plotLabels(fig).x}　·　{plotLabels(fig).y}</small>}
    <button type="button" className="w-secondary" data-add-data disabled={!first||materials.some(x=>same(x,spec))} onClick={()=>add(spec)}>
      <Icon name="plus"/>加入本轮材料</button>
  </div>;
}

function score(text,quote) {
  const terms=quote.match(/[a-zA-Z_]{2,}|\d+(?:\.\d+)?|[\p{Script=Han}]{2}/gu) || [];
  return terms.slice(0,32).filter(term=>text.includes(term)).length;
}

export function Materials({project:p,research,materials,update,quote,open,initial}) {
  const [query,filter]=useState('');
  const [tab,select]=useState(initial||'cards');
  const rows=useMemo(()=>{
    const cards=currentCards(p).map(c=>({id:c.id,title:c.title,summary:c.excerpt,where:c.locator,relation:c.relation,
      spec:{kind:'card',id:c.id,relation:c.relation==='反证'?'counter':'support'}}));
    const clips=(p.clips||[]).filter(c=>['evidence','original','row','point'].includes(c.ref.kind)).map(c=>({
      id:c.id,title:c.title,summary:c.quote,where:c.page?'第 '+c.page+' 页':c.locator,
      relation:({saved:'已保留',verified:'已核对',adopted:'已采用',withdrawn:'已撤回',stale:'待重定位'})[research.clips[c.id]],
      stale:['withdrawn','stale'].includes(research.clips[c.id]),spec:{kind:'clip',id:c.id,relation:c.type==='counter'?'counter':'support'}}));
    return (tab==='cards'?cards:clips).filter(c=>(c.title+c.summary).toLowerCase().includes(query.trim().toLowerCase()))
      .map(c=>({...c,score:score(c.summary||'',quote||'')})).sort((a,b)=>b.score-a.score);
  },[p,tab,query,research,quote]);
  const add=spec=>update([...materials,spec]);
  return <div className="w-materials">
    <div className="w-segments">{[['cards','原文卡'],['clips','保留夹'],['data','数据与图点']].map(([key,label])=>
      <button key={key} data-material-tab={key} aria-pressed={tab===key} onClick={()=>select(key)}>{label}</button>)}</div>
    {tab==='data'?<RowSelector project={p} add={add} materials={materials}/>:<>
      {(rows.length>4||query) && <input type="search" value={query} aria-label="筛选材料" placeholder="筛选标题与摘录" onChange={e=>filter(e.target.value)}/>}
      <div className="w-source-list">
        {rows.slice(0,60).map(c=>{
          const checked=materials.some(m=>same(m,c.spec));
          return <div className={'w-source-row'+(checked?' chosen':'')} key={c.id}
            draggable={!c.stale} onDragStart={e=>e.dataTransfer.setData(dataType,JSON.stringify(c.spec))}>
            <label className="w-source-choice">
              <input type="checkbox" checked={checked} disabled={c.stale || !c.summary || (!checked && materials.length>=10)}
                onChange={e=>e.target.checked?add(c.spec):update(materials.filter(m=>!same(m,c.spec)))}/>
              <span><strong>{c.title}</strong><small>{c.relation} · {c.where}</small></span>
            </label>
            <p>{c.summary}</p>
            <button className="w-inline" onClick={()=>open(c.spec)}>{c.stale?'重新定位':'查看出处'} <Icon name="open" size={13}/></button>
          </div>;
        })}
        {!rows.length && <p className="w-hint">{query?'没有匹配摘录。':tab==='clips'?'可从文献、原始数据行或图点保留高亮。':'请先在选题与证据阶段登记原文卡。'}</p>}
        {rows.length>60 && <small>显示前 60 项，可按关键词缩小范围。</small>}
      </div></>}
  </div>;
}

export function Proof({item,onOpen}) {
  return <div className="w-proof">
    <div className="w-row"><span className="w-ref">{item.id}</span><b>{item.title}</b><span>{names[item.relation]}</span></div>
    {item.caption && <small>作者标注 · {item.caption}</small>}
    <small>{item.locator} · {item.range}{item.localOnly?' · 限本机':''}</small>
    {item.data?<><div className="w-values">{item.data.values.map(v=>
      <div key={v.key}><span>{v.label}</span><strong>{Number(Number(v.value).toPrecision(8))} {v.unit}</strong></div>)}</div>
      <small>{item.data.category}{item.data.count?' · '+item.data.count+' 个有效数值 · '+item.data.method:''}</small></>:<blockquote>{item.text}</blockquote>}
    <details><summary>原始字段与版本</summary><pre>{item.text}</pre><code>{item.version}</code></details>
    <div className="w-row"><small>{item.adopted?'已采用':'候选 · 待作者采用'}</small>{onOpen && <button onClick={onOpen} className="w-inline">回到出处<Icon name="open" size={13}/></button>}</div>
  </div>;
}
