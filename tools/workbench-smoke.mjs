// node tools/workbench-smoke.mjs <Electron or installed SciFlow> <gallery folder>
// This test creates a fresh, local-only project. No remote provider, browser profile or personal workspace is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareGallery } from './research-gallery.mjs';
import { launchDesktop, waitFor } from './electron-fixture.mjs';
import { Store } from '../src/store.mjs';

const executable=path.resolve(process.argv[2]);
const gallery=path.resolve(process.argv[3]);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-07-qa-'));
const screenshots=[];
const app=test=>launchDesktop({root,gallery,executable,screenshots},test);
const notice = 'document.querySelector("#feedback")?.textContent';
const submit='#dialog[open] button[type=submit]';
const close='#dialog[open] button[data-do=closeDialog]';
const dialog='document.querySelector("#dialog")';
const button=op=>'[data-do="'+op+'"]';
const nav=id=>button('navigate')+'[data-id="'+id+'"]';
const input=(page,name,value)=>page.run('((f)=>{f.value='+JSON.stringify(value)+';f.dispatchEvent(new Event("input",{bubbles:true}));})('+dialog+'.querySelector("[name='+name+']"))');
async function calm(page) {
  await page.run('Promise.all(document.getAnimations().filter(x=>x.effect?.getTiming().iterations!==Infinity).map(x=>x.finished.catch(()=>{}))).then(()=>true)');
  await delay(140);
}
async function inspectChrome(page) {
  for(const [w,h] of [[1440,920],[1280,800],[1024,768],[950,680],[800,680],[720,570],[1440,920]]){
    await page.viewport(w,h);
    await calm(page);
    const result=await page.run('(()=>{const boxes=[...document.querySelectorAll(".topbar button,.brand img,.brand strong,.brand span")].filter(el=>el.offsetWidth>0).map(el=>({x:el.getBoundingClientRect().x,r:el.getBoundingClientRect().right,t:el.title||el.textContent})).sort((a,b)=>a.x-b.x);return boxes.filter((b,i)=>b.r>innerWidth+1||b.x<0||(i&&boxes[i-1].r>b.x+1))})()');
    assert.deepEqual(result,[],'toolbar collision at '+w+': '+JSON.stringify(result));
    assert.equal(await page.run('document.querySelectorAll(".window-control").length'),3);
  }
}
try {
  const fixture=prepareGallery(root);
  const store=new Store(path.join(root,'research'));
  store.update(s=>{s.active=fixture.id;});
  await app(async page=>{
    const {run,action,click,until,capture}=page;
    const meta=await action('init');
    assert.equal(meta.version,'0.7.0');
    await inspectChrome(page);
    await click(button('labFold'));
    await until('document.querySelector("#app").classList.contains("folded")');
    await click(button('labFold'));
    await click(nav('conversation'));
    await run('(()=>{const box=document.querySelector("#chat-input");box.value="@原文核对 @反证审查 恒密度下，风速加倍时如何核对动压的增幅？";box.dispatchEvent(new Event("input",{bubbles:true}));box.form.requestSubmit();})()');
    await until(dialog+'.querySelector("[name=question]")');
    assert.equal(await run(dialog+'.querySelector("[name=question]").value'),'恒密度下，风速加倍时如何核对动压的增幅？');
    assert.deepEqual(await run('[...'+dialog+'.querySelectorAll("[name^=role-]:checked")].map(x=>x.name)'),['role-reader','role-skeptic']);
    await click('#dialog input[name^=card-]');
    await calm(page);
    await capture('11-consent');
    await click(submit);
    await until(dialog+'.innerText.includes("确认本轮交接")');
    await click(submit);
    await until('document.querySelector(".branch-reply")');
    await calm(page);
    await capture('12-experts');
    await click('.inspector [data-do=labExpertSource]');
    await until(dialog+'.querySelector(".canonical-source")');
    await run('(()=>{const n=document.querySelector(".canonical-source").firstChild;const s=getSelection();s.setBaseAndExtent(n,0,n,Math.min(34,n.length));n.parentElement.dispatchEvent(new PointerEvent("pointerup",{bubbles:true}));})()');
    await click('[data-do=labKeep][data-id=save]');
    await click(submit);
    await until('document.querySelector(".rail-card [data-do=labJump]")');
    await click('.rail-card [data-do=labJump]');
    await until('document.querySelector("mark[data-jump]")');
    await capture('13-anchor');
    await click(close);
    await click(button('labDecide'));
    await click('#dialog [name^=turn-]');
    await input(page,'reason','用恒定密度复核读数，向实测推广前需控制密度变化。');
    await click(submit);
    await until('document.querySelectorAll(".chat-turn").length===2');
    await calm(page);
    await capture('14-conversation');
    await click(button('labStudy'));
    await input(page,'queries','Dynamic Pressure\nBernoulli pressure\n动压');
    await input(page,'endpoint','逐行核对 q，允许偏差 0.01 Pa');
    await click(submit);
    await until('document.querySelector(".search-step")');
    await click('.inspector [data-do=labSearch]');
    await click(submit);
    const complete=await waitFor(async()=>{
      const state=await action('init');
      return !state.job && state.project.investigations?.at(-1)?.log.length===3 && state;
    },'three local queries',55000);
    const study=complete.project.investigations.at(-1);
    assert.ok(study.log.every(row=>row.method.includes('BGE')),JSON.stringify(study.log));
    assert.equal(study.records.length,1);
    await calm(page);
    await capture('15-novelty');
    await click(button('labTrial'));
    for(const [key,value] of Object.entries({title:'风速翻倍时，密度变化是否影响动压比？',unit:'无量纲',
      expected:'4',tolerance:'0.2',raw:'v1,v2,密度比\n10,20,0.9\n10,20,1\n10,20,1.1',formula:'[密度比] * ([v2] / [v1])^2'})){
      await input(page,key,value);
    }
    await calm(page);
    await capture('15-pilot-setup');
    await click(submit);
    await until('document.querySelector(".trial-values")');
    await run('document.querySelector(".pilot-card").scrollIntoView({behavior:"instant",block:"center"})');
    await calm(page);
    assert.deepEqual(await run('[...document.querySelectorAll(".trial-percent")].map(c=>c.innerText)'),['-10%','0%','+10%']);
    await capture('15-pilot');
    const tested=(await action('init')).project.investigations[0].pilots[0];
    assert.deepEqual(tested.checks.map(r=>r.value),[3.6,4,4.4]);
    assert.deepEqual(tested.checks.map(r=>r.outside),[true,false,true]);
    await run('document.querySelector(".study-heading").scrollIntoView({behavior:"instant",block:"center"})');
    await click('.nearby [data-do=labNeighbour]');
    await input(page,'reason','原文给出常密度公式，未能确认这里的比较设计。');
    await click(submit);
    await until('document.querySelector(".study-heading").textContent.includes("已核读 1")');
    await click('[data-island=expand]');
    await click('[data-island=mode][data-value=waiting]');
    await click('[data-island=detach]');
    await page.withIsland(async floating=>{
      await floating.until('document.querySelector("#float .island-main")');
      assert.equal(await floating.run('typeof window.sciflow'),'undefined');
      await floating.click('[data-island=expand]');
      await floating.click('[data-value=usage]');
      await floating.until('document.querySelector(".island-list").innerText.includes("检索请求")');
      assert.ok(!await floating.run('document.body.innerText.includes("恒密度")'));
      await floating.capture('16-detached');
      await floating.run('setTimeout(()=>document.querySelector("[data-island=attach]").click(),60)');
    });
    await waitFor(async()=>!(await action('init')).island.detached,'return desktop island');
    const result=await action('init');
    assert.equal(result.project.clips.length,1);
    assert.equal(result.research.analyses[study.id].checked,1);
    assert.ok(!result.job);
    assert.equal(await run(notice) || '','');
    await action('method',{title:'恒密度动压计算',input:'风速',inputUnit:'m/s',output:'动压',outputUnit:'Pa',
      conditions:'固定空气密度，仅比较给定工况。',source:fixture.evidence[0].id});
    await action('freeze',{plan:'比较 20 与 10 m/s 工况的动压比。',dictionary:'风速 m/s，空气密度 kg/m³',tolerance:'0.01 Pa'});
    await action('derive',{dataId:fixture.datasets[0].id,formula:'0.5 * [air_density_kg_m3] * [wind_speed_m_s]^2',
      column:'dynamic_pressure_pa',unit:'Pa',x:'wind_speed_m_s',xUnit:'m/s',evidenceId:fixture.evidence[0].id,
      assumptions:'恒定空气密度，三组设定工况。'});
    await action('auto');
    const done=await waitFor(async()=>{
      const s=await action('init');
      return !s.job&&s;
    },'automatic progression');
    assert.equal(Object.keys(done.project.selected).length,6,done.notice?.text);
    const graph=done.project.artifacts.find(a=>a.id===done.project.selected.figure);
    assert.deepEqual(graph.body.figure.points.map(x=>Math.round(x.y*100)),[6125,24500,55125]);
    await action('clearNotice');
    await click(nav('route'));
    await click('[data-do=labNode][data-id=topic]');
    await until('document.querySelector(".inspector [data-do=labHandoff]")');
    await calm(page);
    await capture('17-route');
    await click('.inspector [data-do=labHandoff]');
    await input(page,'reason','核对恒定空气密度的计算公式、输入单位与证据定位。');
    await click(submit);
    await until('!'+dialog+'.open');
    await click(nav('library'));
    await click('[data-do=labGroup][data-id=figure]');
    await until('document.querySelector(".file-figure")');
    await click(button('labFileInfo'));
    await calm(page);
    await capture('18-library');
    await click('.file-figure');
    await until(dialog+'.querySelector(".canonical-source")');
    assert.match(await run(dialog+'.innerText'),/dynamic_pressure_pa/);
    await click(close);
    await click('[data-do=labGroup][data-id=data]');
    await until('document.querySelector(".source-grid")');
    await click('[data-do=labRow][data-file="1"]');
    await until(dialog+'.querySelector(".canonical-source")');
    await click(button('labSaveSelection'));
    await click(submit);
    await until('!'+dialog+'.open');
    await click(nav('learning'));
    await click(button('labDrawer'));
    if (await run('!!document.querySelector(".inspector")')) await click(button('labDrawer'));
    await calm(page);
    await capture('19-learning');
    await click('[data-do=labLesson][data-id=archive]');
    await input(page,'answer','183.75');
    await input(page,'reasoning','245 减去 61.25，动压增加 183.75 Pa。');
    await input(page,'boundary','恒定密度，适用于上述教学工况。');
    await click(submit);
    await until('!'+dialog+'.open');
    const end=await action('init');
    assert.ok(end.research.learning.checks.archive);
    assert.equal(end.project.handoffs.length,1);
    assert.equal(end.project.clips.length,2);
  });
  await app(async page=>{
    const state=await page.action('init');
    assert.equal(state.project.clips.length,2);
    assert.equal(state.project.discussions[0].decision.status,'defer');
    assert.equal(state.project.investigations[0].reviews.length,1);
    assert.equal(state.project.investigations[0].pilots[0].checks[2].value,4.4);
    assert.equal(state.settings.appearance.mode,'warm');
    assert.equal(state.settings.appearance.texture,'dots');
  });
  console.log(JSON.stringify({project:fixture.name,screenshots,semantic:'BGE × 3',restart:true,windowControls:true}));
} finally {
  fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
}
