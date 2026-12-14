// Exercise the unchanged 0.7 discussion path with the same question,
// permitted excerpts, response text and four calls as the sentence path.
// Count explicit relays at the service boundary, not clicks or human time.
import assert from 'node:assert/strict';
import { newProject } from '../src/domain.mjs';
import { planDiscussion, runDiscussion } from '../src/discussion.mjs';

export async function manualComparison({selection,evidence,suggested,settings}) {
  const question=selection.selection+'\n'+selection.requirement;
  const project=newProject({name:'固定回执 · 研讨对照',question,demo:true});
  project.provider='deepseek';
  // A 0.7 evidence card represents each authorized excerpt, including a
  // literal CSV excerpt. No surrounding cells, project names or notes.
  project.evidence=evidence.map((r,i)=>({id:'legacy-'+i,locator:'测试材料',title:r.id,excerpt:r.text}));
  const store={state:{settings,projects:[project]},project(id,fn){
    assert.equal(id,project.id);
    return fn(project);
  }};
  const plan=(roles,calls,text)=>planDiscussion(project,{question:text,roles,calls,stage:'writing',
    evidenceIds:project.evidence.map(r=>r.id),criterion:'保留条件、单位和反例。'},settings);
  const refs=evidence.map(r=>r.id);
  const responses=['本次据登记材料核对。','有哪些边界条件？','适用于所述条件。',suggested];
  const prompts=[];
  const deliver=(d,extra={})=>runDiscussion(store,project.id,d.id,{approval:d.fingerprint,...extra},{
    ask:async prompt=>{
      const payload=JSON.parse(prompt.split('\n').at(-1));
      assert.deepEqual(payload.materials.map(m=>[m.id,m.text]),evidence.map(m=>[m.id,m.text]));
      const finding=responses[prompts.length];
      prompts.push(payload);
      return {finding,refs,quotes:[]};
    },
  },new AbortController().signal);
  const first=plan([evidence[0].data?'data':'reader','skeptic'],3,question);
  await deliver(first);
  const [check,skeptic]=first.branches;
  assert.ok(first.branches.every(b=>b.messages.length===1));
  assert.equal(prompts.length,2);
  // Explicit relay 1 — copy the challenge to the evidence reviewer.
  const relays=[skeptic.messages[0].finding];
  await deliver(first,{branchId:check.id,question:relays[0]});
  assert.equal(prompts[2].followUp,relays[0]);
  assert.equal(check.messages.length,2);
  // Explicit relay 2 — open a writer discussion with the public replies.
  relays.push([check.messages[0],skeptic.messages[0],check.messages[1]].map(m=>m.finding).join('\n'));
  const last=plan(['writer'],1,question+'\n'+relays[1]);
  await deliver(last);
  assert.equal(prompts[3].question,question+'\n'+relays[1]);
  assert.equal(last.branches[0].messages[0].finding,suggested);
  assert.equal(first.calls+last.calls,4);
  return {relays:relays.length,calls:prompts.length};
}
