// node tools/writing-smoke.mjs <installed SciFlow or Electron executable> <gallery folder>
// A real isolated desktop profile, no network calls or user project access.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {launchDesktop,waitFor} from './electron-fixture.mjs';
import {bridgeExercise} from '../test-support/writing-studies.mjs';
import {Store} from '../src/store.mjs';
import {WritingCoordinator} from '../src/writing/coordinator.mjs';
import {linkedPassages} from '../src/clips.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-writing-'));
const gallery=path.resolve(process.argv[3]);
const executable=path.resolve(process.argv[2]);
const screenshots=[];
const nav=view=>'[data-do=navigate][data-id='+view+']';
const app=fn=>launchDesktop({executable,root,gallery,screenshots},async page=>{
  try {await fn(page);}
  catch (error) {
    console.error((await page.run('document.body.innerText')).slice(-700));
    await page.capture('diagnostic');
    throw error;
  }
});
const field=(page,name,value)=>page.run('((el)=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(el,'+
  JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}));})(document.querySelector("'+name+'"))');
const hotkey=async(page,key,modifiers=0)=>{
  const keys={Escape:['Escape',27],'=':['Equal',187],'-':['Minus',189],'0':['Digit0',48],Tab:['Tab',9]};
  const [code,keyCode]=keys[key] || ['Key'+key.toUpperCase(),key.toUpperCase().charCodeAt(0)];
  for (const type of ['rawKeyDown','keyUp']) await page.command('Input.dispatchKeyEvent',{type,modifiers,key,code,
    windowsVirtualKeyCode:keyCode,nativeVirtualKeyCode:keyCode});
};
const openWriter=async page=>{
  await page.click(nav('manuscript'));
  await page.until('document.querySelector(".w-paper")?.offsetWidth');
};
async function checkBounds(page) {
  await delay(160);
  const bad=await page.run(`[...document.querySelectorAll(".w-bar,.w-reader,.w-inspector,.w-paper,.w-footer,.w-outline,.w-inspector-tabs,.w-selection-bar,.w-group,.w-editor")].filter(el=>{
    const r=el.getBoundingClientRect();
    return r.width && (r.left< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1 && !el.closest('.w-reader') || el.scrollWidth>el.clientWidth+3);
  }).map(el=>[el.className,el.offsetWidth,el.scrollWidth])`);
  assert.deepEqual(bad,[]);
}
const methods='[data-editor=methods] .ProseMirror';
const atEnd=async page=>{
  await page.run(`(()=>{const el=document.querySelector('`+methods+`');el.focus();const sel=getSelection();sel.selectAllChildren(el);sel.collapseToEnd();})()`);
  await delay(90);
};
const saved='document.querySelector(".w-save-state")?.dataset.sync==="saved"';
const profile=path.join(root,'research');
try {
  const {selection}=await bridgeExercise(new Store(profile));
  let accepted,paused;
  await app(async page=>{
    const {click,run,until,capture,viewport,action}=page;
    const initial=await action('init');
    assert.equal(initial.project.draft.id,selection.baseDraftId);
    await openWriter(page);
    assert.ok(await run('document.querySelector("[data-effect=ultra]").disabled'));
    await checkBounds(page);
    await capture('01-writing');
    await click('[data-outline=results]');
    await run(`(()=>{const p=document.querySelector("[data-editor=results] p");p.parentNode.focus();
      getSelection().setBaseAndExtent(p.firstChild,0,p.firstChild,p.firstChild.length);})()`);
    await until('document.querySelector(".w-selection-bar")');
    await capture('02-select');
    await click(nav('conversation'));
    await openWriter(page);
    await until('document.querySelector(".w-selection-bar")');
    await click('[data-intent=check]');
    await click('[data-add-data]');
    await run(`(()=>{const s=document.querySelector('[aria-label="数据集"]');
      s.value=[...s.options].find(o=>o.textContent.includes('局部加密')).value;
      s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
    await click('[data-add-data]');
    await until('document.querySelectorAll(".w-candidate").length===2');
    await run(`Array.from(document.querySelectorAll('.w-candidate input[type=text],.w-candidate input[maxlength]')).forEach((el,i)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,i?'加密候选峰':'常规网格');
      el.dispatchEvent(new Event('input',{bubbles:true}));})`);
    await until('document.querySelector(".w-candidate input[maxlength]")?.value==="常规网格"');
    await capture('03-scope');
    await click('[data-plan]');
    await until('document.querySelector(".w-arithmetic")?.textContent.includes("0.216 km/h")');
    await run('document.querySelector("[data-authorize]").scrollIntoView({block:"nearest"})');
    await capture('04-proof');
    await click('[data-authorize]');
    await until('document.querySelector(".w-status")?.textContent.includes("待作者判断")');
    await click('[data-pane=team]');
    await until('document.querySelectorAll(".w-receipt").length===4');
    await click('#receipt-challenge summary');
    await capture('05-thread');
    await click('[data-pane=patch]');
    await until('document.querySelector(".w-diff")?.textContent.includes("361.224")');
    await checkBounds(page);
    await capture('06-change');
    assert.equal((await action('init')).project.draft.id,selection.baseDraftId);
    await click('[data-island=expand]');
    await click('[data-island=detach]');
    await page.withIsland(async island=>{
      await island.until('document.querySelector("#float .island-main")');
      assert.equal(await island.run('typeof window.sciflow'),'undefined');
      await island.click('[data-island=expand]');
      await island.until('document.querySelector(`[data-island="writing.focus"]`)');
      assert.doesNotMatch(await island.run('document.body.innerText'),/高速铁路|常规网格|361\.44|\.csv|共振/);
      await island.capture('07-island');
      await island.run('setTimeout(()=>document.querySelector("[data-island=attach]").click(),40)');
    });
    await waitFor(async()=>!(await action('init')).island.detached,'island attached');
    await viewport(740,760);
    await checkBounds(page);
    await capture('08-drawer');
    await hotkey(page,'Escape');
    await until('!document.querySelector(".w-inspector")');
    await page.command('Emulation.clearDeviceMetricsOverride');
    const mod=process.platform==='darwin'?4:2;
    await hotkey(page,'0',mod);
    await delay(150);
    const width=await run('innerWidth');
    for (let i=0;i<5;i++) await hotkey(page,'=',mod);
    await until('Math.abs(innerWidth*2-'+width+')<=2');
    await checkBounds(page);
    await capture('09-page-zoom');
    await hotkey(page,'0',mod);
    await until('Math.abs(innerWidth-'+width+')<=1');
    await page.command('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
    await until('matchMedia("(forced-colors:active)").matches');
    await run('document.querySelector(\'[aria-label="切换大纲"]\').focus()');
    await hotkey(page,'Tab');
    await until('document.activeElement!==document.querySelector(\'[aria-label="切换大纲"]\') && document.activeElement.matches(".w-bar button")');
    await checkBounds(page);
    await page.command('Emulation.setEmulatedMedia',{features:[]});
    await page.command('Emulation.setDeviceMetricsOverride',{width:400,height:430,deviceScaleFactor:2,mobile:false});
    await checkBounds(page);
    await capture('09-zoom');
    await viewport(1440,960);
    if (!await run('!!document.querySelector(".w-inspector")')) await click('[aria-label="切换检查器"]');
    await click('[data-pane=patch]');
    await click('[data-adopt]');
    await field(page,'[data-reason]','按两组登记行核对车速与动力系数。');
    await click('[data-accept]');
    await until('document.querySelectorAll(".w-cite").length===2');
    await until(saved);
    const after=await action('init');
    assert.notEqual(after.project.draft.id,selection.baseDraftId);
    assert.equal(after.project.draftHistory.length,initial.project.draftHistory.length+1);
    assert.deepEqual(after.research.links.map(l=>l.state),['current','current']);
    assert.equal(after.project.selected.review,undefined);
    assert.equal(after.project.selected.archive,undefined);
    assert.ok(after.project.draft.sections.find(s=>s.key==='results').text.includes('361.224 km/h'));
    accepted=after.project.draft.id;
    await click('[data-outline=results]');
    await click('.w-cite');
    await until('document.querySelector(".w-quote-link")');
    await capture('10-accepted');
    console.log('Confirmed keyboard focus, forced colors, 200% page zoom, narrow viewport');
    console.log('Confirmed selection, sources, proposed changes, floating privacy and author decision');
    await action('saveAppearance',{mode:'t3/vesper/dark',accent:null,texture:'solid'});
    await until('document.documentElement.dataset.appearance==="t3/vesper/dark"');
    await capture('11-dark');
    await atEnd(page);
    const editor='document.querySelector("'+methods+'")';
    const before=await run(editor+'.textContent');
    await page.command('Input.imeSetComposition',{text:'组词',selectionStart:2,selectionEnd:2});
    await delay(650);
    await page.command('Input.insertText',{text:'组词完成。'});
    await until(editor+'.textContent.endsWith("组词完成。")');
    await until(saved);
    await hotkey(page,'z',process.platform==='darwin'?4:2);
    await until(editor+'.textContent==='+JSON.stringify(before));
    await atEnd(page);
    await run(`(()=>{const d=new DataTransfer();d.setData('text/plain','第一行。\\r\\n\\r\\n第二行。');
      d.setData('text/html','<strong>不应插入富文本样式</strong>');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));})()`);
    await until(editor+'.lastChild?.textContent==="第二行。"');
    assert.equal(await run(editor+'.children.length'),3);
    await run(`(()=>{const el=`+editor+`;const p=el.firstChild.lastChild;
      getSelection().setBaseAndExtent(p,p.length-4,el.lastChild.firstChild,4)})()`);
    await until('document.querySelector(".w-selection-bar") && document.querySelector(".w-footer").textContent.includes("已选 10 字")');
    await click(nav('route'));
    await openWriter(page);
    await until(saved);
    await atEnd(page);
    await page.command('Input.insertText',{text:'末次输入。'});
  });
  await app(async page=>{
    const state=await page.action('init');
    assert.equal(state.settings.appearance.mode,'t3/vesper/dark');
    assert.equal(state.project.draft.id,accepted);
    assert.equal(linkedPassages(state.project).length,2);
    await openWriter(page);
    const c=new WritingCoordinator(new Store(profile));
    const work=c.open({projectId:selection.projectId}).work;
    assert.ok(work.values.methods.endsWith('第一行。\n\n第二行。末次输入。'));
    assert.ok(!/组词|富文本/.test(work.values.methods));
    await page.until('document.querySelector("[data-editor=methods]").innerText.includes("末次输入。")');
    await page.click('[data-save-version]');
    await page.until('document.querySelector(".w-save-state")?.textContent.includes("与作者稿同步")');
    await page.click('[aria-label="版本记录"]');
    await page.until('document.querySelectorAll(".w-history").length===4');
    await page.click('.w-history:nth-of-type(2) summary');
    await page.click('.w-history[open] button');
    await waitFor(async()=> (await page.action('init')).project.draftHistory.length===4,'restore as version 5');
    const restored=await page.action('init');
    assert.notEqual(restored.project.draft.id,accepted);
    assert.equal(restored.project.writingDecisions.at(-1).restoredFrom,accepted);
    assert.deepEqual(restored.research.links.map(l=>l.state),['current','current']);
    console.log('Confirmed IME, undo, plain clipboard, cross-paragraph selection, close, restart and restore');

    // Close the real desktop with an unfinished round, then check that an
    // explicit resume after a cold start never repeats the first receipts.
    const projectId=restored.project.id;
    const {work:latest}=await page.action('writing',{op:'open',projectId});
    const quote=latest.values.results.split('。')[0]+'。';
    const preview=await page.action('writing',{op:'plan',projectId,baseDraftId:latest.baseDraftId,
      workRev:latest.workRev,section:'results',start:0,end:quote.length,quote,materials:selection.materials,
      mode:'local',intent:'check',continuous:false});
    const task=await page.action('writing',{op:'authorize',projectId,planId:preview.planId,scopeHash:preview.scopeHash,confirm:true});
    const inspect=()=>page.action('writing',{op:'inspect',projectId,runId:task.runId});
    await waitFor(async()=> (await inspect()).status==='paused' && !(await page.action('init')).job,'first round saved');
    const partial=await inspect();
    assert.equal(partial.done,2);
    paused={projectId,runId:task.runId,draftId:restored.project.draft.id,ids:partial.messages.map(m=>m.messageId)};
  });
  await app(async page=>{
    const {projectId,runId,draftId,ids}=paused;
    const inspect=()=>page.action('writing',{op:'inspect',projectId,runId});
    const pending=await inspect();
    assert.equal(pending.status,'paused');
    assert.deepEqual(pending.messages.map(m=>m.messageId),ids);
    await openWriter(page);
    await page.until('document.querySelector(".w-status")?.textContent.includes("2 / 4")');
    await page.click('[data-resume]');
    await page.until('document.querySelector(".w-status")?.textContent.includes("3 / 4")');
    await page.click('[data-resume]');
    await page.until('document.querySelector(".w-status")?.textContent.includes("待作者判断")');
    const complete=await inspect();
    assert.equal(complete.done,4);
    assert.deepEqual(complete.messages.slice(0,2).map(m=>m.messageId),ids);
    assert.equal(complete.requests.length,4);
    assert.equal((await page.action('init')).project.draft.id,draftId);
    console.log('Confirmed cold-start recovery from 2/4 receipts to 4/4, no duplicate dispatch or automatic commit');
  });
  console.log(JSON.stringify({version:'0.8.0',screenshots}));
} finally {
  fs.rmSync(root,{recursive:true,force:true});
}
