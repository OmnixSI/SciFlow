// Developer acceptance for the released, offline bridge example.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launchDesktop} from './electron-fixture.mjs';

const executable=path.resolve(process.argv[2]);
const gallery=path.resolve(process.argv[3]);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-07-bridge-'));
const screenshots=[];
const close='#dialog[open] [data-do=closeDialog]';
const plot='document.querySelector("#ref-slider")';
const source='document.querySelector(".canonical-source")';
const runPage=task=>launchDesktop({root,gallery,executable,screenshots},task);
try {
  await runPage(async page=>{
    const {click,until,action,run,capture,viewport}=page;
    await click('[data-do=openReference]');
    await until(plot);
    const s=await action('init');
    const p=s.project;
    assert.ok(s.hasReference);
    assert.deepEqual(p.datasets.map(item=>item.count),[50484,84,117,14,98,3341]);
    assert.equal(p.reference.groups.length,84);
    assert.equal(p.reference.ends[0].row,12);
    assert.equal(p.reference.ends[1].row,14);
    assert.equal(p.assets.length,13);
    assert.equal(p.evidence.length,3);
    assert.equal(p.draft,null);
    assert.deepEqual(Object.keys(p.selected),['topic','method','figure']);
    assert.equal(p.provider,'local');
    assert.ok(!p.handoffs?.length);
    await delay(280);
    await capture('20-bridge');
    await click('.swap-read[data-file="12"]');
    await until(source);
    assert.match(await run(source+'.textContent'),/gap = 0.0006715725/);
    await delay(270);
    await capture('21-refine');
    await click(close);
    await click('.swap-read[data-file="14"]');
    await until(source+'.textContent.includes("gap = -0.004553")');
    await click(close);
    await click('#ref-source');
    await until(source);
    assert.match(await run(source+'.textContent'),/car_m = 30.6/);
    await click(close);
    for (const family of ['span','axle','bogie','damping','frequency']) {
      await click('[data-do=labRefFamily][data-id="'+family+'"]');
      await until(plot);
    }
    await until('document.querySelector(".ref-readout").textContent.includes("451.80 km/h")');
    await run(plot+'.value=0;'+plot+'.dispatchEvent(new Event("input",{bubbles:true}))');
    await click('#ref-peak');
    assert.equal(await run(plot+'.value'),'402');
    await viewport(720,620);
    await delay(270);
    assert.ok(await run('document.querySelector(".main").scrollWidth<=document.querySelector(".main").clientWidth+1'));
    await capture('22-bridge-compact');
    await viewport(1440,920);
    await click('[data-do=labRefFile][data-id="'+p.assets.find(a=>a.name.startsWith('Fig5')).id+'"]');
    await until('document.querySelector(".file-read img")?.naturalWidth>0');
    await delay(300);
    await capture('23-map');
    await click('[data-do=navigate][data-id=reference]');
    await click('[data-do=labRefDiscuss]');
    await until('document.querySelector("#dialog [name=question]")?.value.includes("-0.004553")');
    await click(close);
    assert.equal((await action('init')).project.discussions?.length||0,0);
  });
  await runPage(async page=>{
    const s=await page.action('init');
    await page.click('[data-do=navigate][data-id=reference]');
    await page.until(plot);
    const id=await page.action('reference');
    assert.equal(id,s.active);
    assert.equal((await page.action('init')).projects.length,1);
  });
  console.log(JSON.stringify({dataPoints:50484,groups:84,independent:98,restart:true,screenshots}));
} finally { fs.rmSync(root,{recursive:true,force:true,maxRetries:3}); }
