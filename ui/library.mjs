import { stages, sourceNames } from '../src/flow.mjs';
import { glyph } from './glyphs.mjs';
import { closestPoint, drawPlot } from './plots.mjs';

const groups=[
  ['all','全部成果','folder'],['source','原文与摘录','book'],['data','研究数据','table'],['figure','分析图表','plot'],
  ['product','阶段成果','box'],['export','已导出','download'],['asset','本地文件','clip'],
];
const size=n=>n>=1048576 ? (n/1048576).toFixed(1)+' MiB':n>=1024?(n/1024).toFixed(1)+' KiB':n+' B';
const iconFor=f=>({png:'plot',jpg:'plot',svg:'plot',plot:'plot',pptx:'screen',csv:'table',pdf:'book',draft:'pen'})[f.ext] || 'file';

export function library(ctx) {
  const {ui,root,modal,button,small,note,row,tag,none,escape:e,read,save,navigate,render,formDialog,field,check,
    readDialog,stageOf,drawerFrame,output,time,show,success}=ctx;
  const files=()=>ctx.data.research.files;
  const find=id=>files().find(f=>f.id===id);
  const group=()=>ui.fileGroup||'all';
  function filtered() {
    return files().filter(f=>(group()==='all'||f.group===group())&&(!ui.fileQuery||
      (f.name+' '+f.claim+' '+f.ext).toLowerCase().includes(ui.fileQuery.toLowerCase())));
  }
  function preview(f) {
    if (!f) return none('当前分类没有成果','运行研究阶段或从本机选择已有文件。');
    const artifact=f.kind==='artifact'?output(f.id):null;
    const figure=artifact?.body.figure;
    const data=f.kind==='row'?ctx.p.datasets.find(x=>x.id===f.id):null;
    const controls=small('属性','labFileInfo',f.id,'info')+
      (f.kind!=='artifact'?small('另存为','labDownload',f.id,'download'):'');
    const bar=row(
      (f.kind==='original'?small('阅读与划选','labSource',f.id,'book',false,'original'):'')+
      (f.group==='source'?small('核对摘录','labSource',f.id,'mark'):'')+
      (f.group==='data'?small('打开数据','labTable',f.id,'table')+small('选择绘图列','labPlot',f.id,'plot'):'')+
      (figure?small('查看原始数据','labTable',figure.dataId,'link')+small('固定到稿件','labExhibit',f.id,'plus'):'')+
      (f.kind==='artifact'?small('来源节点','labOrigin',f.id,'branch'):'')+
      (f.kind==='asset'&&!f.copy?small('保存项目副本','labCopy',f.id,'box')+small('重新关联','labReconnect',f.id,'link'):'')+
      (['source','data'].includes(f.group)?small('标明新版本','labRevision',f.id,'branch'):''));
    const text=artifact?'<p class="preserve">'+e(artifact.body.summary)+'</p>'+
      (artifact.body.draft?.sections||[]).map(x=>'<p class="preserve">'+e(x.text)+'</p>').join(''):'';
    return '<header><div><h2>'+e(f.name)+'</h2>'+note([stageOf(f.stage)?.title,
      data?sourceNames[data.kind]:f.ext.toUpperCase(),f.count?f.count+' 行':f.copy?'项目副本':f.kind!=='artifact'?'原地索引':'交接记录'].join(' · '))+
      '</div>'+row(controls)+'</header><div class="file-read" data-preview-id="'+e(f.id)+'" data-page="'+(ui.fileFrom||1)+'">'+
      (figure?'<canvas class="file-figure" data-figure="'+e(f.id)+'" aria-label="选择图中读数"></canvas>'+
        note('单击图中读数，核对原始行。')+text:artifact?text:note('正在核对文件与登记摘要…'))+'</div><footer>'+bar+'</footer>';
  }
  function page() {
    const count=g=>files().filter(f=>g==='all'||f.group===g).length;
    const found=filtered();
    const f=found.find(f=>f.id===ui.fileId)||found[0];
    const heading='<div class="surface-head">'+row(glyph('folder')+'<b>研究成果</b><span>/</span>'+e(ctx.p.name))+
      row((ctx.data.lastExport?small('导出目录','openExport','','open'):'')+small('索引文件','labAddFile','','plus'))+'</div>';
    const tree=groups.map(([id,title,icon])=>'<button type="button" data-do="labGroup" data-id="'+id+
      '" class="file-group'+(group()===id?' active':'')+'">'+glyph(icon,17)+'<span>'+title+'</span><small>'+count(id)+'</small></button>').join('');
    const list=found.map(file=>'<button type="button" data-do="labFile" data-id="'+e(file.id)+'" aria-pressed="'+(f===file)+'">'+
      glyph(iconFor(file),21)+'<span><b>'+e(file.name)+'</b><small>'+
      e(file.ext.toUpperCase()+' · '+(file.count?file.count+' 行':file.selected?'当前采用':file.at?time(file.at):stageOf(file.stage)?.short))+
      '</small></span></button>').join('');
    return heading+'<div class="library-pad"><div class="file-browser"><nav class="source-tree" aria-label="成果来源">'+
      '<h3>来源与产物</h3>'+tree+'</nav><div class="file-list"><div class="file-search">'+glyph('search',16)+
      '<input type="search" data-lab-change="fileQuery" placeholder="搜索项目成果" aria-label="搜索项目成果" value="'+e(ui.fileQuery)+'"></div>'+
      '<div class="file-items">'+(list || note('没有匹配项'))+'</div></div><section class="file-preview-area">'+preview(f)+'</section></div></div>';
  }
  function info() {
    const f=find(ui.drawer.id);
    if (!f) return '';
    const links=(ctx.p.clips??[]).filter(c=>c.ref.id===f.id||c.datasetId===f.id);
    const ref=output(f.sourceId);
    return drawerFrame('file','成果信息','',
      '<h3>'+e(f.name)+'</h3><article class="rail-card">'+row(tag(f.ext.toUpperCase())+tag(f.copy?'副本':f.kind==='artifact'?'交接记录':'原地索引'))+
      note([stageOf(f.stage).title,f.bytes?size(f.bytes):'',f.at?time(f.at):''].filter(Boolean).join(' · '))+
      '<small>SHA-256</small><code>'+e(f.digest)+'</code>'+(f.claim?'<blockquote>'+e(f.claim.slice(0,400))+'</blockquote>':'')+'</article>'+
      (ref?'<article class="rail-card"><h3>'+e(ref.body.title)+'</h3>'+note(ref.id)+small('定位来源节点','labOrigin',ref.id,'branch')+'</article>':'')+
      links.map(c=>'<article class="rail-card"><header>'+glyph('link',16)+'<b>关联论断与摘录</b></header><p>'+e(c.claim||c.quote)+'</p>'+
        small('回到原件','labJump',c.id,'arrow')+'</article>').join('')+
      note('原地索引不移动文件。预览时校验内容，移位后须重新选择同一版本。'));
  }
  function tableMarkup(t,where) {
    const next=t.from+t.rows.length;
    const pageButton=(label,start,symbol)=>small(label,where,t.id,symbol,false,start);
    const rows=t.rows.map((cells,i)=>'<tr data-row="'+(t.from+i)+'"><td>'+
      small('第 '+(t.from+i)+' 行','labRow',t.id,'mark',false,t.from+i)+'</td>'+cells.map(c=>'<td>'+e(c)+'</td>').join('')+'</tr>').join('');
    return '<div class="data-nav">'+row(tag(t.from+'–'+(next-1)+' / '+t.count+' 行')+small('跳转','labFindRow',t.id,'search'))+
      row((t.from>1?pageButton('上页',Math.max(1,t.from-30),'back'):'')+(next<=t.count?pageButton('下页',next,'arrow'):''))+'</div>'+
      '<div class="table-scroll attachment-grid source-grid"><table><thead><tr><th>保留原始行</th>'+
      t.columns.map(c=>'<th>'+e(c)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
  }
  function connectPlot(canvas,artifactId,points) {
    canvas.tabIndex=0;
    canvas.setAttribute('role','button');
    canvas.title='单击图中点定位数据，按回车查看数据表';
    canvas.onclick=event=>{
      const r=canvas.getBoundingClientRect();
      const closest=closestPoint(points,(event.clientX-r.left)*canvas.width/r.width,(event.clientY-r.top)*canvas.height/r.height);
      ctx.clips.showSource({kind:'point',id:artifactId,row:closest.row}).catch(ctx.error);
    };
    canvas.onkeydown=event=>{
      if(event.key==='Enter') ctx.handle('labTable',output(artifactId).body.figure.dataId).catch(ctx.error);
    };
  }
  function attach() {
    const host=root.querySelector('[data-preview-id]');
    if(!host||host.dataset.bound) return;
    host.dataset.bound='1';
    const id=host.dataset.previewId;
    const f=find(id);
    const canvas=host.querySelector('.file-figure');
    if(canvas) return connectPlot(canvas,id,drawPlot(canvas,output(id).body.figure));
    if(f?.kind==='artifact') return;
    read('preview',{id,from:ui.fileFrom||1}).then(file=>{
      if (!host.isConnected) return;
      if (file.table) host.innerHTML=tableMarkup(file.table,'labFilePage');
      else if (file.image) {
        const img=new Image();
        img.src=file.image;
        img.alt=f.name;
        host.replaceChildren(img);
      } else {
        const body=document.createElement('pre');
        body.className='file-text';
        body.textContent=file.text;
        if (f.group==='source') body.dataset.source=JSON.stringify({kind:f.kind,id});
        host.replaceChildren(body);
      }
    }).catch(error=>{ if(host.isConnected) host.innerHTML=none('无法预览',error.message); });
  }
  function select(id,from=1) {
    ui.fileId=id;
    ui.fileFrom=Number(from)||1;
    if (ui.drawer?.type==='file') ui.drawer.id=id;
    render();
  }
  async function table(id,from) {
    const t=await read('rows',{id,from:Number(from)||1});
    readDialog(t.name,tableMarkup(t,'labTable')+note('行号不含表头。原件 SHA-256　'+t.digest),true);
  }
  function addFile() {
    return formDialog('登记项目文件',field('stage','关联研究阶段',ctx.stageOf(ui.view)?.id||'archive',
      {choices:stages.map(s=>[s.id,s.title])})+field('claim','用途或关联论断')+check('copy','在项目内保存独立副本',false),
      async f=>{
        const ids=await save('addFiles',f);
        if (!ids) return false;
        ui.fileGroup='all';ui.fileQuery='';ui.fileId=ids[0];ui.fileFrom=1;
        navigate('library');
      },{submit:'选择本机文件',text:'默认保留原位置。支持 PDF、DOCX、PPTX、图片、CSV、代码和文本，每份上限 40 MiB。登记的文件不会自动发给模型。'});
  }
  const actions={
    labGroup:id=>{ui.fileGroup=id;select('');},labFile:id=>select(id),labFilePage:(id,from)=>select(id,from),
    labDownload:id=>save('download',{id}),labAddFile:addFile,labFileInfo:id=>show('file',{id}),
    labOrigin:id=>{ const a=output(id);ui.routeNode=a.stage;navigate('route');show('node',{id:a.stage,artifactId:id}); },
    labRow:(id,n)=>ctx.clips.showSource({kind:'row',id,row:Number(n)}),labTable:table,
    labFindRow:id=>formDialog('跳至原始行',field('row','行号（不含表头）','1',{required:true,type:'number'}),
      async f=>{await table(id,f.row);return false;},{submit:'查看'}),
    labPlot:id=>{ui.plotData=id;navigate('figure');return ctx.handle('plotEdit',id);},
    labReconnect:async id=>{if(await save('reconnect',{id})!==false) { root.querySelector('[data-preview-id]')?.removeAttribute('data-bound');select(id);success('文件校验一致，已重新关联。'); }},
    labCopy:async id=>{const copy=await save('copy',{id});select(copy);success('已保留独立项目副本。');},
  };
  return { actions,attach,page,info,connectPlot,query:q=>{ui.fileQuery=q.trim();select('');} };
}
