// Explicit, opt-in desktop test. Run only against an already running local
// service that the operator trusts. There is no network or model discovery.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {localTarget} from '../src/local-model.mjs';
import {Store} from '../src/store.mjs';
import {prepareGallery} from './research-gallery.mjs';
import {launchDesktop,waitFor} from './electron-fixture.mjs';

const [, ,app,folder,port,model] = process.argv;
if (!app || !folder || !port || !model) throw new Error('Pass a desktop executable, gallery, local port and exact model ID');
const inference=localTarget({port,model});
const executable=path.resolve(app),gallery=path.resolve(folder);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-local-model-'));
const control=op=>'[data-do="'+op+'"]';
const nav=view=>control('navigate')+'[data-id="'+view+'"]';
const submit='#dialog[open] button[type=submit]';
const dialog='document.querySelector("#dialog")';
const input=(page,name,value)=>page.run('((f)=>{f.value='+JSON.stringify(value)+';f.dispatchEvent(new Event("input",{bubbles:true}));})('+dialog+'.querySelector("[name='+name+']"))');
const launch=test=>launchDesktop({root,executable,gallery},test);

async function finished(page,name,timeout=375000) {
  const result=await waitFor(async()=>{
    const state=await page.action('init');
    if(state.job) await delay(400);
    else return state;
  },name,timeout);
  assert.notEqual(result.notice?.type,'error',name+' · '+result.notice?.text);
  console.log('Completed',name);
  return result;
}

try {
  const fixture=prepareGallery(root);
  const store=new Store(path.join(root,'research'));
  store.update(s=>{s.active=fixture.id;});
  await launch(async page=>{
    const {click,run,until,action}=page;
    await page.command('Emulation.setDeviceMetricsOverride',{width:1440,height:920,deviceScaleFactor:2,mobile:false});
    const capture=async name=>{
      await run('Promise.all(document.getAnimations().filter(x=>x.effect?.getTiming().iterations!==Infinity).map(x=>x.finished.catch(()=>{}))).then(()=>true)');
      await delay(180);
      await page.capture(name);
    };
    const confirm=async()=>{
      await click(submit);
      await until('!'+dialog+'.open');
    };
    // Select the service through the desktop UI. The empty pairing message
    // is the first and only request before selecting any research evidence.
    await click(nav('settings'));
    await click('[data-do=settingsTab][data-id=models]');
    await capture('model-options');
    await click(control('pairModel'));
    await input(page,'port',port);
    await input(page,'model',model);
    await click('#dialog [name=authorized]');
    await capture('local-model');
    await confirm();
    const pair=await finished(page,'model pairing');
    assert.equal(pair.project.provider,'loopback');
    assert.deepEqual(pair.project.inference,inference);
    await capture('model-ready');
    await click(nav('conversation'));
    const question='恒密度下，风速从 10 变为 20 m/s，动压如何变化？说明判断依据与适用条件。';
    await run('((box)=>{box.value='+JSON.stringify('@原文核对 @反证审查 '+question)+';box.dispatchEvent(new Event("input",{bubbles:true}));box.form.requestSubmit();})(document.querySelector("#chat-input"))');
    await click('#dialog input[name^=card-]');
    await capture('model-experts');
    await click(submit);
    await until(dialog+'.innerText.includes("确认本轮交接")');
    await capture('model-confirm');
    await confirm();
    const expert=await finished(page,'independent experts',325000);
    const d=expert.project.discussions[0];
    assert.equal(d.branches.length,2);
    assert.equal(d.calls,2);
    assert.equal(d.status,'done',JSON.stringify(d.branches.map(b=>b.attempts.at(-1)?.error)));
    assert.ok(d.branches.every(b=>b.messages.length===1));
    assert.equal(d.decision,undefined);
    await capture('model-answer');
    await click(control('labCompareBranches'));
    await until(dialog+'.open');
    await capture('model-branches');
    await click('#dialog [data-do=closeDialog]');
    await click('.inspector [data-do=labDecide]');
    await click('#dialog [name^=turn-]');
    assert.equal(await run(dialog+'.querySelector("[name=summaryOnly]").checked'),true);
    await input(page,'reason','只采用定义式在恒密度下的代入结果，额外条件须另查原文。');
    await confirm();
    const main=await action('init');
    assert.equal(main.project.discussions[0].decision.summaryOnly,true);
    assert.ok(!main.project.sessions.flatMap(s=>s.messages).at(-1).response.includes(d.branches[0].messages[0].finding));
    await capture('model-decision');
    console.log(JSON.stringify(d.branches.map(b=>({role:b.role,reply:b.messages[0].text}))));
    await click(control('labStudy'));
    await input(page,'question','风速翻倍时，第二组的密度变化会让动压比偏离 4 多少？');
    await input(page,'comparison','q = ½ ρ v²。已知 q₂/q₁ = 4ρ₂/ρ₁。固定第一组 10 m/s，ρ₁ = 1.225 kg/m³。');
    await input(page,'endpoint','第二组 20 m/s，改变 ρ₂。动压比偏离 4 超过 5% 时标记。');
    await input(page,'data','教学输入。拟设 ρ₂/ρ₁ 为 0.90、1、1.10，无实测数据。');
    await input(page,'resources','CSV 表格、数值计算');
    await input(page,'rights','available');
    await input(page,'time','一天');
    await input(page,'risks','仅为算例。探索密度读数的误差效应和报警误判两个方向，各写一条，严禁宣称首创。');
    await input(page,'queries','Dynamic pressure\nBernoulli pressure\n动压');
    await capture('model-scope');
    await confirm();
    await click('.inspector [data-do=labSearch]');
    await capture('model-queries');
    await confirm();
    const retrieval=await finished(page,'local semantic search');
    const study=retrieval.project.investigations[0];
    assert.equal(study.log.length,3);
    assert.ok(study.log.every(x=>x.status==='done'&&x.method.includes('BGE')));
    assert.equal(study.calls,0);
    assert.equal(study.records.length,1);
    await capture('model-search');
    await click('.nearby [data-do=labNeighbour]');
    for (const field of ['object','approach','metric']) await input(page,field,'已有');
    await input(page,'reason','原文可核对动压定义式。该摘录没有给出密度变化的算例，需另查近邻研究。');
    await capture('model-compare');
    await confirm();
    await click(control('labCriteria'));
    await capture('model-feasible');
    await run('document.querySelector(".direction-card").scrollIntoView({behavior:"instant",block:"center"})');
    await click(control('labIdeas'));
    await capture('model-ideas-consent');
    await confirm();
    const ideas=await finished(page,'AI directions');
    const options=ideas.project.investigations[0].directions;
    assert.ok(options.length>=2 && options.every(c=>c.provider==='loopback' && c.falsifier && c.pilot));
    assert.equal(ideas.project.question,fixture.question);
    console.log(JSON.stringify(options.map(c=>[c.title,c.pilot,c.falsifier])));
    await run('document.querySelector(".direction-card").scrollIntoView({behavior:"instant",block:"start"})');
    await capture('model-ideas');
    await run('document.querySelector(".study-heading").scrollIntoView({behavior:"instant",block:"center"})');
    await click(control('labTrial'));
    const trial={title:'固定第一组密度，第二组密度变化时，动压比仍在 4 ± 0.2 内吗？',unit:'无量纲',
      raw:'v1,v2,密度比\n10,20,0.90\n10,20,1.00\n10,20,1.10',
      formula:'[密度比] * ([v2] / [v1])^2',expected:'4',tolerance:'0.2'};
    for (const [key,value] of Object.entries(trial)) await input(page,key,value);
    await capture('model-trial-setup');
    await confirm();
    await until('document.querySelector(".trial-values")');
    await run('document.querySelector(".pilot-card").scrollIntoView({behavior:"instant",block:"center"})');
    await capture('model-trial');
    await click(control('labTrialAdvice'));
    await until(dialog+'.innerText.includes("pilot")');
    await capture('model-advice-consent');
    await confirm();
    const review=await finished(page,'AI feasibility');
    const investigation=review.project.investigations[0];
    const advice=investigation.assessment;
    assert.equal(investigation.modelCalls,2);
    assert.equal(investigation.localModelCalls,2);
    assert.equal(advice.pilotDigest,investigation.pilots[0].digest);
    assert.deepEqual(investigation.pilots[0].checks.map(r=>r.value),[3.6,4,4.4]);
    assert.ok(advice.advice && advice.next && advice.counter && advice.refs.every(id=>study.records.some(r=>r.id===id)));
    assert.equal(review.project.question,fixture.question);
    assert.equal(review.project.draft,null);
    assert.equal(review.project.evidence.length,1);
    console.log(JSON.stringify(advice));
    await run('[...document.querySelectorAll("h2")].find(x=>x.innerText.includes("AI 评阅意见")).scrollIntoView({behavior:"instant",block:"center"})');
    assert.deepEqual(await run('[...document.querySelectorAll(".trial-percent")].map(c=>c.innerText)'),['-10%','0%','+10%']);
    assert.equal(await run('document.querySelector(".trial-summary")?.innerText.includes("2 / 3 组超出容差")'),true);
    assert.equal(await run('document.querySelectorAll(".trial-unverified[open]").length'),0);
    await capture('model-advice');
    await run('document.querySelector(".study-heading").scrollIntoView({behavior:"instant",block:"center"})');
    await click('[data-island=expand]');
    await capture('model-progress');
    await click('[data-island=detach]');
    await page.withIsland(async floating=>{
      await floating.until('document.querySelector("#float .island-main")');
      await floating.click('[data-island=expand]');
      await floating.command('Emulation.setDeviceMetricsOverride',{width:348,height:310,deviceScaleFactor:2,mobile:false});
      await delay(480);
      await floating.capture('model-wait');
      await capture('model-away');
      await floating.click('[data-value=usage]');
      await floating.until('document.querySelector(".island-list").innerText.includes("检索请求")');
      await delay(350);
      await floating.capture('model-usage');
      await floating.run('setTimeout(()=>document.querySelector("[data-island=attach]").click(),60)');
    });
    await waitFor(async()=>!(await action('init')).island.detached,'dock progress island');
    await action('clearNotice');
  });
  await launch(async page=>{
    const s=await page.action('init');
    assert.deepEqual(s.project.inference,inference);
    assert.equal(s.project.investigations[0].modelCalls,2);
    assert.equal(s.project.discussions[0].branches.length,2);
    assert.equal(s.project.question,fixture.question);
    console.log('Verified saved model choice, two independent expert replies, three BGE rounds, directions and feasibility after restart');
  });
} finally {
  fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
}
