// Optional, self-contained onboarding projects. All sampling and teaching
// content lives here, never in the manuscript editor or collaboration engine.
import {addArtifact,addSession,adopt,basis,currentInputs,hash,newProject,parseCsv} from './domain.mjs';
import {datasetFromBytes} from './files.mjs';
import {attachReferenceSources,readCase,verifyStudy} from './bridge-reference.mjs';
import {runStage} from './workflow.mjs';
import {canonicalDraft} from './writing/text.mjs';
import {WritingJournal} from './writing/journal.mjs';

async function quantitative(store) {
  const bytes=readCase();
  const files=await verifyStudy(bytes);
  const p=newProject({name:'写作练习 · 采样峰值',demo:true,
    question:'常规网格的最大读数可以确定唯一的共振速度吗？',
    scope:'跨度 32 m、基频 4 Hz、车长 25 m，8 辆等轴重列车匀速过桥。以同一轴列在本跨的最大准静态位移归一化。',
    hypothesis:'加密采样会改变报告的峰位，比较时需要说明扫描范围。'});
  attachReferenceSources(p,files);
  p.protocol.plan='对照原题基准工况的常规扫描与两条候选峰带的加密记录。只在所给记录范围内比较。';
  p.journal='研究生课程报告';
  p.journalGuide='先提供 Word 审阅稿，保留工况、量纲和逐句依据。';
  const {columns,rows}=parseCsv(files.get('bridge-matrix.csv').toString());
  const baseline=rows.filter(row=>row[0]==='base').map(row=>['speed_kmh','DAF'].map(k=>row[columns.indexOf(k)]));
  const refined=parseCsv(files.get('bridge-branches.csv').toString()).rows.find(row=>Number(row[0])===25);
  if (baseline.length!==601 || !refined) throw new Error('练习所需的原题数据不完整。');
  const register=(name,records,description)=>datasetFromBytes(store,name,Buffer.from('speed_kmh,DAF\n'+records.map(r=>r.join(',')).join('\n')+'\n'),
    'simulation','基准工况 · 车长 25 m，恒速移动荷载。'+description);
  const base=register('常规网格.csv',baseline,'bridge-matrix.csv 中 family 为 base 的 601 点。');
  const fine=register('局部加密.csv',[[refined[3],refined[2]],[refined[6],refined[5]]],
    'bridge-branches.csv 中车长 25 m 的两个候选峰。仅含各峰的数值和车速，不含全部加密网格。');
  p.datasets.push(base,fine);
  p.plot={dataId:base.id,x:'speed_kmh',xUnit:'km/h',y:'DAF',yUnit:'无量纲',mark:'line'};
  const staging=Object.create(store);
  staging.state={settings:store.state.settings,projects:[p],active:p.id};
  staging.project=(id,fn)=>fn(p,staging.state);
  for (const stage of ['topic','method','figure','writing']) {
    await runStage(staging,p.id,stage,{autoPick:true},{progress(){}},new AbortController().signal);
  }
  const quote='该桥的共振车速为 361.44 km/h。';
  const goal='比较两组采样峰值，判断能否确定唯一的共振车速。';
  const paragraphs={
    introduction:'高速列车通过简支梁时，轴列的重复激励使桥梁响应随车速变化。确定峰位有助于选择需要加密计算的工况。',
    methods:'取跨度 32 m、基频 4 Hz 及车长 25 m 为基准，采用移动荷载模型。以同一轴列的最大准静态位移为分母，计算跨中位移动力系数。',
    results:quote+'\n两组结果采用相同的车辆编组、轴重和阻尼。',
    discussion:'加密记录列出两条候选峰带的局部峰值。比较时应同时说明车长、计算范围与取样方式。',
  };
  const draft=canonicalDraft({title:'高速铁路简支梁动力响应的峰位分析',purpose:goal,keywords:'简支梁；移动荷载；动力系数；采样峰值',
    abstract:'在同一移动荷载模型下，比较常规采样和峰区加密得到的动力系数与峰位，确定需要进一步核验的速度范围。',
    conclusion:'峰区加密有助于区分采样步长造成的偏移与参数引起的峰带迁移。',
    sections:p.draft.sections.map(s=>({...s,text:paragraphs[s.key]}))});
  const inputs=currentInputs(p,'writing');
  const session=addSession(p,'writing','选句练习 · 待核对的示例稿');
  const artifact=addArtifact(p,session,{provider:'local',module:null,request:goal,inputs,
    body:{title:'采样峰值 · 写作练习',summary:'示例稿包含待核对的结果句。',draft,product:true,refs:inputs.map(a=>a.id)}});
  artifact.basis=basis(p,'writing');
  adopt(p,artifact.id);
  p.writingExample={kind:'bridge',goal,packageDigest:hash(bytes),selection:{section:'results',quote,intent:'rewrite',
    instruction:'R1 为常规网格，R2 为两个加密候选值中的较高者。各写一句，保留动力系数与对应车速，突出采样范围。数值取七位有效数字。',
    materials:[base,fine].map((d,i)=>({kind:'peak',id:d.id,columns:['DAF','speed_kmh'],caption:i?'加密候选峰':'常规网格'}))}};
  return p;
}

function qualitative() {
  const quote='纸质阅读会提高次日回忆成绩。';
  const p=newProject({name:'写作练习 · 相反证据',question:'阅读媒介是否影响次日回忆？',scope:'虚构教学材料',hypothesis:quote,demo:true});
  p.evidence.push({id:'ev-exercise-a',title:'教学摘录 A · 自主选择',locator:'练习 A 第一段',relation:'背景',
    excerpt:'参与者自行选择阅读媒介，纸质组次日回忆成绩较高。'},
    {id:'ev-exercise-b',title:'教学摘录 B · 随机分组',locator:'练习 B 第一段',relation:'反证',
      excerpt:'随机分组后未观察到明确的次日回忆成绩差异。'});
  p.writingExample={kind:'literature',goal:'用两段虚构摘录练习保留反例，区分观察结果和因果解释。',selection:{
    section:'introduction',quote,intent:'counter',instruction:'两份材料均为虚构教学摘录。各写一句，不将观察差异解释成因果，不把未检出差异写成等效。',
    materials:p.evidence.map((card,i)=>({kind:'card',id:card.id,relation:i?'counter':'support'}))}};
  return p;
}

export async function openWritingExample(store,kind) {
  if (!['bridge','literature'].includes(kind)) throw new Error('请选择有效的写作练习。');
  const before=store.state.active;
  const existing=store.state.projects.find(p=>p.writingExample?.kind===kind);
  if (existing) {
    store.update(s=>{s.active=existing.id;});
    return existing.id;
  }
  const p=kind==='bridge'?await quantitative(store):qualitative();
  if (store.state.active!==before) throw new Error('项目已切换，请重新打开练习。');
  if (kind==='literature') new WritingJournal(store).save(p,{projectId:p.id,baseDraftId:'',workRev:0,
    changes:{introduction:p.writingExample.selection.quote}});
  return store.update(s=>{
    s.active=s.projects.find(project=>project.writingExample?.kind===kind)?.id || p.id;
    if (s.active===p.id) s.projects.push(p);
    return s.active;
  });
}
