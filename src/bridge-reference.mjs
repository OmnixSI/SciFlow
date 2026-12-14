import fs from 'node:fs';
import JSZip from 'jszip';
import { addEvent, hash, newId, newProject, now, parseCsv } from './domain.mjs';
import { datasetFromBytes } from './files.mjs';
import { runStage } from './workflow.mjs';

export const casePath = new URL('../resources/bridge-study/reference.zip', import.meta.url);
export const caseMeta = new URL('../resources/bridge-study/manifest.json', import.meta.url);
export const bundledStudy = () => fs.existsSync(casePath) && fs.existsSync(caseMeta);
const tableNames = {
  'bridge-matrix.csv':'六类参数与共同基准 · 84 组 × 601 个无量纲速度点',
  'bridge-peaks.csv':'每组主峰、动态与准静态挠度及加密误差',
  'bridge-branches.csv':'117 个车长上的两条局部共振带',
  'bridge-branch-refine.csv':'13 和 17 个奇数阶模态下的局部峰差',
  'bridge-independent.csv':'独立四阶 Runge–Kutta 积分与分段解析解',
  'bridge-history.csv':'基准主峰的跨中位移时程',
};
const sizes = [50484,84,117,14,98,3341];

export async function verifyStudy(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const manifest = await zip.file('SHA256SUMS.txt')?.async('string');
  if (!manifest || manifest.length>8192) throw new Error('未找到原题算例校验清单。');
  const files = new Map();
  for (const row of manifest.trim().split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})  ([\p{L}\p{N}._-]+)$/u.exec(row);
    if (!match || files.has(match[2])) throw new Error('算例文件清单格式不符。');
    const [,digest,name] = match;
    const bytes = await zip.file(name)?.async('nodebuffer');
    if (!bytes || hash(bytes)!==digest) throw new Error('算例校验失败 · '+name);
    files.set(name,bytes);
  }
  for (const [i,key] of Object.keys(tableNames).entries()) {
    const csv = files.get(key)?.toString('utf8');
    if (!csv || csv.trimEnd().split('\n').length !== sizes[i]+1) throw new Error('算例记录数不符 · '+key);
  }
  if (files.size !== 20 || !files.has('简支梁动力系数-审阅稿.docx') || !files.has('简支梁动力系数-答辩.pptx') ||
    !files.has('bridge-sources.json') || !files.has('reproduce.mjs')) throw new Error('参考成果不完整。');
  return files;
}

function readTable(bytes) {
  const {columns,rows} = parseCsv(bytes.toString());
  return rows.map((values,i)=>({row:i+1,...Object.fromEntries(columns.map((col,k)=>[col,values[k]]))}));
}

export function benchmarkSummary(files) {
  const peaks = readTable(files.get('bridge-peaks.csv'));
  const local = readTable(files.get('bridge-branch-refine.csv'));
  const checks = readTable(files.get('bridge-independent.csv'));
  const ends = local.filter(x=>x.odd_modes==='17' && ['30.51','30.52'].includes(x.car_m));
  const relative = Math.max(...checks.map(x=>Math.abs(Number(x.dafError))));
  if (ends.length!==2 || !(ends[0].gap>0 && ends[1].gap<0 && relative<6e-9) ||
    !ends.every(x=>local.some(y=>y.car_m===x.car_m && y.odd_modes==='13' && x.gap*y.gap>0))) {
    throw new Error('峰差与独立积分校验不符。');
  }
  const groups = peaks.map(({family,value,eta,DAF,speed_kmh,D_over_L,a_over_L,B_over_L,car_m,frequency_hz},index)=>({
    family, value:Number(value), index, eta:Number(eta), peak:Number(DAF), speed:Number(speed_kmh),
    lengthRatio:Number(D_over_L), axleRatio:Number(a_over_L), bogieRatio:Number(B_over_L),
    car:Number(car_m), frequency:Number(frequency_hz),
  }));
  return {groups,relative,ends:ends.map(x=>({row:x.row,car:Number(x.car_m),gap:Number(x.gap),
    first:Number(x.DAF_first),second:Number(x.DAF_second)}))};
}

export function readCase() {
  if (!bundledStudy()) throw new Error('源码环境请先运行 npm run prepare:bridge。');
  const buffer = fs.readFileSync(casePath);
  if (hash(buffer)!==JSON.parse(fs.readFileSync(caseMeta,'utf8')).sha256) throw new Error('原题算例包校验失败。');
  return buffer;
}

// Only a bundled, build-verified file is accepted. This is not a generic importer.
// Nothing in the archive is run by Electron.
export function attachReferenceSources(p,files) {
  p.evidence=JSON.parse(files.get('bridge-sources.json')).map(row=>({
    id:newId('evidence'),title:row.citation,doi:row.doi,locator:row.locator,
    excerpt:row.excerpt,relation:'背景',note:row.use,at:now(),sourceChecksum:row.attachmentSha256,
  }));
  p.methods=[{id:newId('method'),title:'移动轴列 · 逐模态叠加',input:'跨度、频率、列车几何、速度、阻尼与轴重',
    inputUnit:'m、Hz、m/s、kN',output:'跨中挠度动力系数',outputUnit:'无量纲',
    conditions:'线弹性简支梁，等轴重、恒速，按同一轴列在本跨的准静力峰值归一化。',source:'SciFlow · 原题复算'}];
  p.protocol={id:newId('plan'),at:now(),methods:p.methods,links:[],kind:'探索性 · 复现算例',
    plan:'统一速度比 0.2 至 1.4。按参数单独扫描，加密峰区，用独立积分复核 98 个点。'};
}

export async function openReference(store) {
  const before=store.state.active;
  const buffer = readCase();
  const digest = hash(buffer);
  const existing = store.state.projects.find(p=>p.reference?.digest===digest);
  if (existing) {
    store.update(s=>{s.active=existing.id;});
    return existing.id;
  }
  const files = await verifyStudy(buffer);
  const summary = benchmarkSummary(files);
  const p = newProject({
    name:'简支梁 · 高速列车过桥',actor:'研究者',demo:true,
    question:'桥梁跨度、频率和列车几何如何影响简支梁的动力系数？',
    scope:'32 m、4 Hz、8 辆、等轴重恒速工况为共同基准。按 η = v/(f₁D) 统一速度轴，扫描跨度、基频、车长、轴距、转向架中心距与阻尼。',
    hypothesis:'主峰可能在两个重复激励带之间换位。若加密和独立积分不支持峰差变号，则该算例的换位判据需要修正。',
  });
  for (const [name,description] of Object.entries(tableNames)) {
    const d=datasetFromBytes(store,name,files.get(name),'simulation',description);
    d.bytes=files.get(name).length;
    p.datasets.push(d);
  }
  const [matrix,,,refine] = p.datasets;
  p.reference = { ...summary,digest:store.putBlob(buffer),matrix:matrix.id,refine:refine.id };
  p.assets=[];
  for (const [name,bytes] of files) {
    if (Object.hasOwn(tableNames,name) || name==='reproduce.mjs') continue;
    const ext = name.split('.').at(-1);
    const stage = ext==='svg'?'figure':['pptx','docx'].includes(ext)?'writing':'archive';
    p.assets.push({name,ext,stage,id:newId('file'),digest:store.putBlob(bytes),bytes:bytes.length,copy:true,at:now(),
      claim:'原题参考成果 · '+name,exported:true});
  }
  attachReferenceSources(p,files);
  p.plot={dataId:p.datasets[2].id,x:'car_m',xUnit:'m',y:'DAF_first_minus_second',yUnit:'无量纲',mark:'line'};
  p.journal='研究生课程报告';
  p.journalGuide='先提交 Word 审阅稿。证据定位至原文，参数比较以无量纲图为主。';
  addEvent(p,'原题参考成果已核验','20 份文件通过 SHA-256。原文卡包含带页码摘录，未打包全文。','topic');
  // Stage locally in memory so a missing skill or an interrupted load never
  // leaves a half-imported project as the active research workspace.
  const staging=Object.create(store);
  staging.state={settings:store.state.settings,projects:[p],active:p.id};
  staging.project=(id,fn)=>fn(p,staging.state);
  // Imported results are separate from the editable project. Do not record any
  // human review, sign-off or publication on the user's behalf.
  for (const stage of ['topic','method','figure']) {
    await runStage(staging,p.id,stage,{autoPick:true,request:'复现参考算例的阶段输入与计算结果。'},{progress(){}},new AbortController().signal);
  }
  store.update(state=>{
    if (before!==state.active) throw new Error('项目已切换，未覆盖当前项目。');
    state.projects.push(p);
    state.active=p.id;
  });
  return p.id;
}

export function referenceSeries(store,p,index) {
  const ref=p.reference, group=ref?.groups[index];
  if (!group || !Number.isSafeInteger(index)) throw new Error('请选择原题算例中的参数组。');
  const d=p.datasets.find(x=>x.id===ref.matrix);
  const start=index*601;
  const lines=store.getBlob(d.digest).toString('utf8').trimEnd().split('\n');
  const cols=lines[0].split(',');
  const series=lines.slice(start+1,start+602).map((line,i)=>{
    const values=line.split(',');
    const value=key=>Number(values[cols.indexOf(key)]);
    if (values.length!==cols.length || values[0]!==group.family || value('value')!==group.value ||
        Math.abs(value('eta')-(100+i)/500)>1e-10 || !Number.isFinite(value('DAF'))) throw new Error('参数组与原数据不符。');
    return {eta:value('eta'),speed:value('speed_kmh'),y:value('DAF'),row:start+i+1};
  });
  if (series.length!==601 || Math.abs(Math.max(...series.map(v=>v.y))-group.peak)>1e-10) throw new Error('峰值与原数据不符。');
  return series;
}
