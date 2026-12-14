import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { demoProject } from '../src/files.mjs';
import { addClip, reviewClip, clipImpact } from '../src/clips.mjs';
import { readSource } from '../src/sources.mjs';
import { planDiscussion, runDiscussion, decideDiscussion, discussionPreview } from '../src/discussion.mjs';

async function setup(t, provider = 'local') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-branches-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const store = new Store(dir), p = demoProject(store);
  p.provider = provider;
  p.scope = 'private scope for other research';
  const src=await readSource(store,p,{kind:'evidence',id:p.evidence[0].id});
  const clip=addClip(p,src,{quote:'两类误差',note:'不得发送的笔记',type:'evidence'});
  const form={question:'单位是什么？',roles:['data','reader','skeptic'],clipIds:[clip.id],stage:'topic',
    criterion:'给出必要原句与反例',calls:8};
  store.update(s=>{s.projects.push(p);s.active=p.id;});
  const plan = options => store.project(p.id, x => planDiscussion(x, { ...form, ...options },store.state.settings));
  return {store,p,form,plan,clip};
}

test('scoped discussions cap concurrency, isolate histories, keep dissent and require human adoption',async t=>{
  const {store,p,plan}=await setup(t,'deepseek');
  const d=plan();
  const preview=discussionPreview(d);
  assert.equal(preview.references.length,1);
  assert.equal(preview.references[0].text,'两类误差');
  let active=0,peak=0;const calls=[];
  const io={async ask(prompt){
    calls.push(prompt);
    assert.doesNotMatch(prompt,/不得发送的笔记|private scope|按同一温度工况/);
    const n=++active;peak=Math.max(peak,n);
    await new Promise(ok=>setTimeout(ok,8));
    active--;
    return {finding:'回话'+calls.length, counter:'少数意见', next:'核对原文', refs:[preview.references[0].id,'forged']};
  }};
  const run=options=>runDiscussion(store,p.id,d.id,{approval:d.fingerprint,...options},io,new AbortController().signal);
  await assert.rejects(run({approval:''}),/确认/);
  await run();
  assert.equal(peak,2);
  assert.equal(calls.length,3);
  await run();
  assert.equal(calls.length,3);
  const {branches}=store.active.discussions[0];
  assert.equal(store.active.sessions[0].messages.length,1);
  assert.ok(branches.every(b=>b.messages[0].refs.length===1));
  assert.ok(calls.every(x=>!x.includes('少数意见')));
  await run({branchId:branches[1].id,question:'继续核对单位'});
  assert.match(calls.at(-1),/少数意见/);
  assert.equal(store.active.discussions[0].branches[1].messages.length,2);
  assert.equal(store.active.discussions[0].branches[0].messages.length,1);
  assert.equal(store.active.sessions[0].messages.length,1);
  const message=branches[2].messages[0];
  const source=await readSource(store,store.active,{kind:'branch',id:d.id,branchId:branches[2].id,messageId:message.id});
  assert.match(source.text,/少数意见/);
  const decision={id:d.id,decision:'adopt',reason:'保留条件边界',messageIds:[message.id]};
  assert.throws(()=>decideDiscussion(store.active,{...decision,messageIds:['forged']}),/回答/);
  store.project(p.id,project=>decideDiscussion(project,decision));
  assert.equal(store.active.sessions[0].messages.length,2);
  assert.match(store.active.sessions[0].messages.at(-1).response,/少数意见/);
  assert.throws(()=>decideDiscussion(store.active,decision),/决定/);
  assert.equal(store.active.selected.topic,undefined);
});

test('a failed expert retries independently and revoked references block subsequent calls', async t=>{
  const {store,p,plan,clip}=await setup(t,'codex');
  const d=plan();let n=0;
  const run=()=>runDiscussion(store,p.id,d.id,{approval:d.fingerprint},{ask:async()=>{
    if (++n===2)throw Error('timeout');
    return {finding:'已经核对'};
  }},new AbortController().signal);
  await run();
  assert.equal(store.active.discussions[0].status,'partial');
  await run();
  assert.equal(n,4);
  assert.equal(store.active.discussions[0].status,'done');
  store.project(p.id,x=>reviewClip(x,{id:clip.id,status:'withdrawn',reason:'版本不合',
    impact:clipImpact(x,clip.id).checksum}));
  await assert.rejects(run(),/授权|变化/);
  assert.equal(n,4);
});

test('offline reviewer works from selected evidence only without a provider',async t=>{
  const {store,p,plan}=await setup(t);
  const d=plan({roles:['data','skeptic'],clipIds:[],evidenceIds:[p.evidence[0].id]});
  const signal=new AbortController().signal;
  await runDiscussion(store,p.id,d.id,{}, {ask(){assert.fail('network');}},signal);
  const result=store.active.discussions[0];
  assert.equal(result.status,'done');
  assert.match(result.branches[1].messages[0].text,/反例|推翻|适用/);
  assert.equal(result.calls,0);
  assert.throws(()=>plan({roles:['not-a-role']}),/专家/);
  assert.throws(()=>plan({clipIds:['another-project']}),/当前项目/);
});

test('an aborted delivery can be resumed from a durable checkpoint and stale replies are rejected',async t=>{
  const {store,p,plan}=await setup(t,'codex');
  const d=plan({roles:['skeptic']});
  const controller=new AbortController();
  await assert.rejects(runDiscussion(store,p.id,d.id,{approval:d.fingerprint},{ask:async()=>{
    controller.abort(); return {finding:'late'};
  }},controller.signal),/abort/i);
  const renewed=new Store(store.root);
  assert.equal(renewed.active.discussions[0].branches[0].messages.length,0);
  await runDiscussion(renewed,p.id,d.id,{approval:d.fingerprint},{ask:async()=>({finding:'可采信的新回执'})},
    new AbortController().signal);
  assert.equal(renewed.active.discussions[0].branches[0].messages.length,1);
  const q=renewed.active.discussions[0];
  assert.match(q.branches[0].messages[0].text,/新回执/);
  renewed.project(p.id,x=>{x.provider='local';});
  await assert.rejects(runDiscussion(renewed,p.id,d.id,{}, {},new AbortController().signal),/模型|授权/);
});

test('local model changes invalidate pending expert approval even when provider stays the same',async t=>{
  const {store,p,plan}=await setup(t,'loopback');
  store.project(p.id,project=>{project.inference={port:9931,model:'qwen'};});
  const d=plan();
  assert.equal(d.model,'qwen · 127.0.0.1:9931');
  const run=()=>runDiscussion(store,p.id,d.id,{approval:d.fingerprint},
    {ask(){assert.fail('a substituted model must receive no prompt');}},new AbortController().signal);
  store.project(p.id,project=>{project.inference.port=8080;});
  await assert.rejects(run(),/模型已变化/);
  store.project(p.id,project=>{project.inference.port=9931;project.discussions[0].inference.model='replacement';});
  await assert.rejects(run(),/模型已变化/);
});

test('exact source quotes stay separate from model assertions and only the human summary need return to chat',async t=>{
  const {store,p,plan}=await setup(t,'deepseek');
  const d=plan({roles:['reader']});
  const signal=new AbortController().signal;
  const ask=async()=>({finding:'模型假设输入按线性过程变化',boundary:'待确认的额外条件',
    quotes:[{id:'R1',quote:'两类误差'}, {id:'R1',quote:'两类误差'}, {id:'R1',quote:'虚构的实验结论'},
      {id:'R10',quote:'两类误差'}, {id:'R1',quote:'两类'}]});
  await runDiscussion(store,p.id,d.id,{approval:d.fingerprint},{ask},signal);
  const project=store.active;
  const reply=project.discussions[0].branches[0].messages[0];
  assert.deepEqual(reply.quotes,[{id:'R1',quote:'两类误差'}]);
  assert.deepEqual(reply.refs,['R1']);
  assert.match(reply.text,/待核条件/);
  const src=await readSource(store,project,{kind:'branch',id:d.id,branchId:d.branches[0].id,messageId:reply.id});
  assert.throws(()=>addClip(project,src,{type:'evidence',quote:reply.finding}),/原文/);
  decideDiscussion(project,{id:d.id,decision:'defer',messageIds:[reply.id],summaryOnly:'on',reason:'先回查误差定义'});
  const main=project.sessions[0].messages.at(-1);
  assert.match(main.response,/先回查误差定义/);
  assert.doesNotMatch(main.response,/模型假设|线性过程|额外条件/);
  assert.deepEqual(project.discussions[0].decision.selected,[reply.id]);
  assert.equal(project.draft,null);
});

test('literature reviewers can return separate bounded conditions without relaxing quote or receipt checks',async t=>{
  const {store,p,plan}=await setup(t,'loopback');
  store.project(p.id,project=>{project.inference={port:9931,model:'qwen'};});
  const d=plan({roles:['reader'],calls:1});
  const boundary=Object.freeze(['自主选择纸张组','随机分组','未观察到明确差异']);
  let calls=0;
  const ask=async()=>{
    calls++;
    return Object.freeze({finding:'两组适用条件不同。',boundary,refs:['R1','unapproved'],
      quotes:[{id:'R1',quote:'两类误差'},{id:'R1',quote:'随机分组'}]});
  };
  await runDiscussion(store,p.id,d.id,{approval:d.fingerprint},{ask},new AbortController().signal);
  const live=store.active.discussions.find(e=>e.id===d.id);
  assert.equal(live.branches[0].status,'done',live.branches[0].attempts[0].error);
  const reply=live.branches[0].messages[0];
  assert.equal(reply.boundary,'自主选择纸张组；随机分组；未观察到明确差异');
  assert.deepEqual(reply.refs,['R1']);
  assert.deepEqual(reply.quotes,[{id:'R1',quote:'两类误差'}]);
  assert.match(reply.text,/待核条件/);
  assert.equal(live.calls,1);
  assert.equal(calls,1);
  assert.equal(store.active.draft,null);
});

test('nested, blank, malformed or excessive condition lists cannot enter an expert reply',async t=>{
  const {store,p,plan}=await setup(t,'deepseek');
  for (const boundary of [[{}],[0],['甲',null],[['乙']],[' '],['\0'],['\ud800'],Array(13).fill('丙'),['甲'.repeat(1200),'乙']]) {
    const d=plan({roles:['reader'],calls:1});
    const ask=async()=>({finding:'待核查。',boundary});
    await runDiscussion(store,p.id,d.id,{approval:d.fingerprint},{ask},new AbortController().signal);
    const branch=store.active.discussions.find(e=>e.id===d.id).branches[0];
    assert.equal(branch.status,'failed');
    assert.equal(branch.messages.length,0);
    assert.match(branch.attempts[0].error,/格式|条件/);
  }
});
