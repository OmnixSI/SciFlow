import { glyph } from './glyphs.mjs';

const families={
  car:['车长 D',25,'m',30.6],span:['跨度 L',32,'m',40],frequency:['基频 f₁',4,'Hz',5],
  axle:['轴距 a',2.5,'m',3.5],bogie:['转向架中心距 B',17.5,'m',21],damping:['阻尼比 ζ',0.02,'%',0.04],
};
const measurement=(family,v)=> (family==='damping'?Number((v*100).toFixed(3)):v)+' '+families[family][2];

function draw(base,line) {
  const top=Math.ceil(Math.max(...line.map(x=>x.y),...base.map(x=>x.y))*2)/2;
  const x=i=>44+776*i/600;
  const y=n=>250-228*n/top;
  const path=values=>values.map((v,i)=>(i?'L':'M')+x(i).toFixed(2)+' '+y(v.y).toFixed(2)).join(' ');
  const grid=Array.from({length:5},(_,i)=>{
    const n=top*i/4;
    return '<path d="M44 '+y(n)+'H820"/><text x="34" y="'+(y(n)+4)+'" text-anchor="end">'+Number(n.toFixed(2))+'</text>';
  }).join('')+Array.from({length:7},(_,i)=>'<text x="'+x(i*100)+'" y="272" text-anchor="middle">'+((i+1)/5).toFixed(1)+'</text>').join('');
  return '<svg class="reference-chart" viewBox="0 0 850 307" role="img" aria-label="挠度动力系数随速度比的变化，可用下方滑块读取原始数据">'+
    '<g class="ref-grid">'+grid+'<text x="44" y="13">DAF</text><text x="432" y="300" text-anchor="middle">速度比 η = v / ( f₁ D )</text></g>'+
    '<path class="ref-line ref-base" d="'+path(base)+'"/><path class="ref-line ref-current" d="'+path(line)+'"/>'+
    '<g class="ref-point"><path d="M0 22V250"/><circle r="5"/></g></svg>';
}

export function reference(ctx) {
  const {root,ui,small,row,tag,note,read,call,button,render,navigate,success}=ctx;
  const base=()=>ctx.p.reference;
  const family=()=>ui.refFamily||'car';
  const group=()=>base().groups[ui.refGroup] || base().groups.find(g=>g.family===family() && g.value===families[family()][3]);
  function page() {
    if(!base()) return null;
    const ref=base(),g=group(),key=family();
    const [,fixed]=families[key];
    const choices=ref.groups.filter(c=>c.family===key||c.index===0).sort((a,b)=>(a.value||fixed)-(b.value||fixed));
    const materials=(ctx.p.assets??[]).filter(x=>x.exported);
    const file=(ext,label,icon,prefix='')=>{
      const item=materials.find(x=>x.ext===ext && x.name.startsWith(prefix));
      return item?small(label,'labRefFile',item.id,icon):'';
    };
    const branches=ref.ends.map(v=>'<button class="swap-read" data-do="labRow" data-id="'+ref.refine+'" data-file="'+v.row+
      '" title="查看峰差原始数据"><b>'+v.car+' m</b><span>ΔDAF　'+(v.gap>0?'+':'')+v.gap.toFixed(6)+'</span>'+glyph('right',16)+'</button>').join('');
    const options=choices.map(c=>'<option value="'+c.index+'"'+(c===g?' selected':'')+'>'+measurement(key,c.value||fixed)+(c.index?'':' · 基准')+'</option>').join('');
    const controls=Object.entries(families).map(([name,[title]])=>small(title,'labRefFamily',name,'',key===name)).join('');
    return '<header class="surface-head">'+row(glyph('plot')+'<b>算例复现</b><span>/</span> 高速铁路简支梁')+
      row(small('成果库','navigate','library','folder')+small('保存完整复算包','labRefSave','','download'))+'</header>'+
      '<div class="research-pad ref-pad"><div class="study-heading"><div><div class="mini-title">'+glyph('flask',16)+
      '恒速移动轴列　·　84 组参数　·　50,484 个工况点</div><h1>列车过桥时，哪条共振带控制主峰？</h1>'+
      note('以同一轴列的准静力跨中峰值归一化。每次只改变一个参数，比较同一速度比下的响应。')+'</div></div>'+
      '<section class="card ref-body"><div class="ref-picker"><div>'+controls+'</div><select aria-label="选择参数值" id="ref-value">'+options+'</select></div>'+
      '<div class="ref-legend"><span>基准　'+measurement(key,fixed)+'</span><span>当前　'+measurement(key,g.value||fixed)+'</span>'+
      '<small>D/L = '+g.lengthRatio.toFixed(3)+'　a/L = '+g.axleRatio.toFixed(3)+'　B/L = '+g.bogieRatio.toFixed(3)+'</small></div>'+
      '<div class="ref-panel"><div class="ref-data" aria-busy="true"><p>正在核对数据原件…</p></div>'+
      '<div class="ref-side"><h3>工况读数</h3><div class="ref-readout" aria-live="polite"></div>'+
      '<button type="button" class="sf-tool" id="ref-peak">'+glyph('pin',16)+'定位主峰</button>'+
      '<button type="button" class="btn secondary" id="ref-source">查看原始行</button></div></div></section>'+
      '<div class="research-summary ref-cards"><article><div class="mini-title">'+glyph('branch',16)+'局部加密　/　17 个奇数阶模态</div>'+
      '<h3>车长相差 1 cm，两带峰差变号</h3><div class="swap-values">'+branches+'</div>'+
      note('ΔDAF 为 η ≈ 1 带减去 η ≈ 0.5 带的峰值。此区间对应本算例的几何与阻尼。')+'</article>'+
      '<article><div class="mini-title">'+glyph('check',16)+'独立复算　/　98 个积分点</div><h3>两种解法的最大相对差为 '+
      (ref.relative*1e9).toFixed(2)+' × 10⁻⁹</h3>'+note('分段解析解与四阶 Runge–Kutta 积分逐点比较。13 个奇数阶模态下也观察到相同变号。')+
      row(small('复算明细','labTable',ctx.p.datasets.find(x=>x.name==='bridge-independent.csv').id,'table')+
        file('svg','跨中时程','plot','Fig7'))+'</article>'+
      '<article><div class="mini-title">'+glyph('folder',16)+'成果与复现</div><h3>先审阅 Word，再决定定稿</h3>'+
      note('参考报告、答辩稿和 7 幅矢量图保留在成果库。完整包附数据、离线交互图和复算脚本。')+
      row(file('docx','审阅稿','file')+file('pptx','答辩稿','screen')+file('svg','参数热图','plot','Fig5'))+'</article></div>'+
      '<div class="ref-actions">'+row(tag('原题参考版本')+note('后续修改保存在研究项目中，不改写随附参考结果。'))+
      button('讨论换位机制','labRefDiscuss','secondary')+'</div></div>';
  }
  function attach() {
    const host=root.querySelector('.ref-data');
    if(!host || host.dataset.bound) return;
    host.dataset.bound='1';
    const g=group();
    root.querySelector('#ref-value').onchange=event=>{
      ui.refGroup=Number(event.target.value);render();
    };
    Promise.all([read('referenceSeries',{index:0}),read('referenceSeries',{index:g.index})]).then(([baseline,data])=>{
      if (!host.isConnected) return;
      const peak=data.findIndex(v=>v.y===g.peak);
      host.innerHTML=draw(baseline,data)+'<input aria-label="速度比工况" id="ref-slider" type="range" min="0" max="600" step="1">';
      host.removeAttribute('aria-busy');
      const svg=host.querySelector('svg'),mark=svg.querySelector('.ref-point'),field=host.querySelector('input');
      const output=root.querySelector('.ref-readout');
      const max=Math.ceil(Math.max(...data.map(x=>x.y),...baseline.map(x=>x.y))*2)/2;
      const move=i=>{
        const point=data[i];
        field.value=String(i);
        mark.setAttribute('transform','translate('+(44+776*i/600)+' 0)');
        mark.querySelector('circle').setAttribute('cy',250-228*point.y/max);
        output.innerHTML='<strong>'+point.y.toFixed(5)+'</strong><span>DAF'+(i===peak?' · 主峰':'')+'</span>'+
          '<p>η　'+point.eta.toFixed(3)+'</p><p>'+point.speed.toFixed(2)+' km/h</p>';
      };
      field.oninput=()=>move(Number(field.value));
      svg.onclick=event=>{
        const {left,width}=svg.getBoundingClientRect();
        move(Math.min(600,Math.max(0,Math.round(((event.clientX-left)*850/width-44)*600/776))));
      };
      root.querySelector('#ref-peak').onclick=()=>move(peak);
      root.querySelector('#ref-source').onclick=()=>ctx.clips.showSource({kind:'row',id:base().matrix,row:data[Number(field.value)].row}).catch(ctx.error);
      move(peak);
    }).catch(error=>{if(host.isConnected)host.textContent=error.message;});
  }
  return {page,attach,actions:{
    labRefFamily:id=>{ui.refFamily=id;delete ui.refGroup;render();},
    labRefSave:async()=>{if(await call('saveReference',{projectId:ctx.p.id}))success('原题复算包已保存。');},
    labRefFile:id=>{ui.fileGroup='export';ui.fileId=id;ui.fileQuery='';navigate('library');},
    labRefDiscuss:()=>ctx.experts.plan({roles:['data','skeptic'],stage:'figure',
      question:'车长 30.51 m 和 30.52 m 的两带峰差为何变号？哪些独立条件能检验峰值换位是否可预测？\n'+
        '来源 bridge-branch-refine.csv，17 个奇数阶模态、每周期 1440 点，ΔDAF＝第一带峰值减第二带峰值。\n'+
        base().ends.map(v=>'数据第 '+v.row+' 行，D = '+v.car+' m，第一带 '+v.first+'，第二带 '+v.second+'，ΔDAF = '+v.gap).join('\n')}),
  }};
}
