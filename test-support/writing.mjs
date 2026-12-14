import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Store } from '../src/store.mjs';
import { newId } from '../src/domain.mjs';
import { demoProject } from '../src/files.mjs';
import { stages } from '../src/flow.mjs';
import { runStage } from '../src/workflow.mjs';
import { WritingCoordinator } from '../src/writing/coordinator.mjs';

export async function seedWriting(store,extra=()=>{}) {
  const p=demoProject(store);
  p.links.push({from:p.methods[0].id,to:p.methods[1].id,reason:'同温度',test:'同一工况'});
  p.protocol={ id:'plan',plan:'比较配对工况。\n\n以独立温度记录为参照。' };
  extra(p);
  store.update(state=>{state.projects.push(p);state.active=p.id;});
  for (const s of stages) await runStage(store,p.id,s.id,{ autoPick:true },{progress(){},key(){}},new AbortController().signal);
  return store.active;
}

export async function writingFixture(t,io={},extra) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-writing-'));
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}));
  const store=new Store(dir), p=await seedWriting(store,extra);
  const c=new WritingCoordinator(store,io);
  const projectId=p.id;
  const get=()=>c.open({projectId}).work;
  const stamp=()=>{const {baseDraftId,workRev}=get();return {projectId,baseDraftId,workRev};};
  const card={kind:'card',id:p.evidence[0].id};
  const peak={kind:'peak',id:p.datasets[0].id,columns:['corrected_error_mm','temperature_c']};
  const selection=(section='results')=>{
    const quote=get().values[section].split('\n')[0];
    return {...stamp(),section,quote,start:0,end:quote.length,materials:[peak],intent:'check',continuous:true,mode:'local'};
  };
  const authorize=async (args={})=>{
    const plan=await c.preview({...selection(args.section),...args});
    return c.authorize({projectId,planId:plan.planId,confirm:true,scopeHash:plan.scopeHash,cross:args.cross});
  };
  const action=r=>({projectId,runId:r.runId,generation:r.generation});
  const run=async args=>{const r=await authorize(args); await c.run(action(r)); return r;};
  const choice=(r,actionName='accept')=>({...stamp(),...action(r),proposalId:r.proposal?.id,decisionId:newId('decision'),
    action:actionName,adopt:true,reason:'原行与单位一致。'});
  return {c,dir,store,p,get,stamp,card,peak,selection,authorize,action,run,choice};
}

export const fixedReply=step=>({
  summary:'判断 '+step,refs:['R1'],limits:['边界 '+step],
  ...(step==='challenge'?{question:'能否确认？'}:{}),
  ...(step==='patch'?{segments:[{text:'修正前后采用相同参照。',refs:['R1']}]}:{}),
});
