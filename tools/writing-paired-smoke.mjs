// Optional human-review material. No keys, remote providers or real projects.
// node tools/writing-paired-smoke.mjs 9931 ModelId [first index 1..10] [last index]
// Each index runs three paired tasks with up to 24 real local model calls.
// The two arms share resources. Wall times are diagnostic, not a speed ranking.
import assert from 'node:assert/strict';
import { newProject } from '../src/domain.mjs';
import { planDiscussion, runDiscussion } from '../src/discussion.mjs';
import { localTarget } from '../src/local-model.mjs';
import { writingFixture } from '../test-support/writing.mjs';
import { comparisons, comments } from '../test-support/writing-prompts.mjs';

const [port,model,first='1',last=first]=process.argv.slice(2);
const inference=localTarget({port,model});
assert.ok(/^(10|[1-9])$/.test(first) && /^(10|[1-9])$/.test(last) && +first<=+last);

async function discussion(input,settings) {
  const question=input.selection+'\n'+input.requirement;
  const p=newProject({name:'本机演练',question,demo:true});
  p.provider='loopback';
  p.inference=inference;
  p.evidence=input.evidence.map((r,i)=>({id:'record-'+i,title:r.id,locator:'教学材料',excerpt:r.text}));
  const store={state:{settings,projects:[p]},project(id,fn){assert.equal(id,p.id);return fn(p);}};
  const out={calls:0,relays:0,steps:[]};
  const plan=(roles,calls,text)=>{
    const d=planDiscussion(p,{question:text,roles,calls,minutes:15,stage:'writing',criterion:'保留条件、单位和反例。',
      evidenceIds:p.evidence.map(r=>r.id)},settings);
    assert.deepEqual(d.references.map(r=>[r.id,r.text]),input.evidence.map(r=>[r.id,r.text]));
    return d;
  };
  const send=async(d,extra={})=>{
    await runDiscussion(store,p.id,d.id,{approval:d.fingerprint,...extra},{},AbortSignal.timeout(900000));
    out.calls=p.discussions.reduce((n,a)=>n+a.calls,0);
    for (const branch of d.branches) {
      if (extra.branchId && branch.id!==extra.branchId) continue;
      const a=branch.attempts.at(-1),answer=branch.messages.at(-1);
      if (a?.error || !answer) throw new Error(a?.error || '未收到答复');
      out.steps.push({role:branch.role,text:answer.finding,refs:answer.refs,counter:answer.counter});
    }
  };
  try {
    const d=plan([input.evidence[0].data?'data':'reader','skeptic'],3,question);
    await send(d);
    const [check,skeptic]=d.branches;
    out.relays++;
    await send(d,{branchId:check.id,question:skeptic.messages[0].finding});
    const answer=[check.messages[0],skeptic.messages[0],check.messages[1]].map(m=>m.finding).join('\n');
    out.relays++;
    const final=plan(['writer'],1,question+'\n'+answer);
    await send(final);
    const message=final.branches[0].messages[0];
    return {...out,status:'answered',text:message.finding,refs:message.refs};
  } catch (e) {return {...out,status:'failed',reason:e.message};}
}

async function paired(group,i) {
  const cleanups=[];
  try {
    const f=await writingFixture({after:cb=>cleanups.push(cb)});
    const lit=group==='literature',review=group==='revision';
    const [topic,...claims]=comparisons[i];
    const section=lit?'discussion':review?'methods':'results';
    const quote=lit?topic+'在所有条件下都有优势。':review?'基线误差没有变化。':'修正误差在各个温度下都相同。';
    const instruction=lit?'分别陈述两份摘录的条件和观察结果，保留反例。':
      (review?comments[i]+'。':'')+'用一句话报告所选教学合成数据行的温度和'+(review?'基线':'修正')+'误差，逐项保留单位，不推断趋势。';
    const materials=lit?[0,1].map(n=>({kind:'card',id:'example-'+n,relation:n?'counter':'support'})):[
      {kind:'row',id:f.peak.id,row:1+i+(review?10:0),columns:[review?'baseline_error_mm':'corrected_error_mm','temperature_c']}];
    f.store.project(f.p.id,p=>{
      p.inference=inference;
      if (lit) claims.forEach((claim,n)=>p.evidence.push({id:'example-'+n,title:'教学摘录 · '+topic,
        excerpt:claim+'。',locator:'教学段落',relation:n?'反证':'背景'}));
      if (review) p.comments.push({id:'review-note',text:comments[i],section,response:'',requiresCheck:true,draftId:p.draft.id});
    });
    f.c.save({...f.stamp(),changes:{[section]:quote}});
    const plan=await f.c.preview({...f.selection(section),materials,mode:'model',provider:'loopback',instruction,
      budget:{minutes:15,calls:4},intent:lit?'counter':review?'comment':'check',...(review?{commentId:'review-note'}:{})});
    const input=JSON.parse(plan.prompts[0].text.split('\n').at(-1));
    const {projectId,baseDraftId}=f.stamp();
    const r=await f.c.authorize({projectId,planId:plan.planId,scopeHash:plan.scopeHash,confirm:true});
    const started=Date.now();
    const writing=async()=>{
      await f.c.run(f.action(r));
      assert.equal(f.store.active.draft.id,baseDraftId);
      assert.equal(f.get().values[section],quote);
      if (r.status==='review') {
        assert.equal(r.calls,4);
        assert.equal(r.messages.find(m=>m.step==='reply').replyTo,r.messages.find(m=>m.step==='challenge').messageId);
      }
      return {status:r.status,reason:r.reason,calls:r.calls,relays:0,text:r.proposal?.text,segments:r.proposal?.ops,
        steps:r.messages.map(({step,summary,limits,question,refs,caution})=>({step,summary,limits,question,refs,caution}))};
    };
    const [current,previous]=await Promise.all([writing(),discussion(input,f.store.state.settings)]);
    console.log(JSON.stringify({group,index:i+1,model,elapsedMs:Date.now()-started,quote,instruction,
      evidence:input.evidence,current,previous}));
  } finally {cleanups.forEach(fn=>fn());}
}

for (let i=+first-1;i<+last;i++) {
  for (const group of ['data','literature','revision']) await paired(group,i);
}
