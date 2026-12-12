// Checks the final release resource, including all row anchors used by the UI.
import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.mjs';
import {openReference,referenceSeries,verifyStudy,casePath} from '../src/bridge-reference.mjs';
import {readSource} from '../src/sources.mjs';
import {previewLibrary} from '../src/library.mjs';
import JSZip from 'jszip';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-verify-study-'));
try {
  const store=new Store(dir);
  const id=await openReference(store);
  const p=store.active, ref=p.reference;
  assert.equal(ref.groups.length,84);
  const rows=new Set();
  const baseline=referenceSeries(store,p,0);
  let maxDiff=0;
  for (const group of ref.groups) {
    const data=referenceSeries(store,p,group.index);
    for(const [i,pt] of data.entries()) {
      assert.ok(pt.y>0 && Math.abs(pt.speed-3.6*pt.eta*group.car*group.frequency)<1e-10);
      if (group.family==='frequency') maxDiff=Math.max(maxDiff,Math.abs(pt.y-baseline[i].y));
      rows.add(pt.row);
    }
    const peak=data.reduce((a,b)=>b.y>a.y?b:a);
    assert.equal(peak.eta,group.eta);
    assert.equal(peak.speed,group.speed);
  }
  assert.ok(maxDiff<1e-8);
  assert.equal(rows.size,50484);
  assert.equal(Math.min(...rows),1);
  assert.equal(Math.max(...rows),50484);
  for(const x of ref.ends) {
    const source=await readSource(store,p,{kind:'row',id:ref.refine,row:x.row});
    assert.ok(source.text.includes('gap = '+x.gap) && source.text.includes('car_m = '+x.car));
  }
  for (const item of p.assets.filter(x=>['docx','pptx'].includes(x.ext))) {
    const content=await previewLibrary(store,p,{id:item.id});
    assert.ok(content.text.length>1000 && content.text.includes('动力系数'));
  }
  assert.equal(await openReference(store),id);
  assert.equal(store.state.projects.length,1);
  const zip=await JSZip.loadAsync(fs.readFileSync(casePath));
  zip.file('bridge-peaks.csv','changed');
  await assert.rejects(verifyStudy(await zip.generateAsync({type:'nodebuffer'})),/校验失败/);
  console.log(JSON.stringify({groups:ref.groups.length,rows:rows.size,maximumFrequencyDifference:maxDiff,
    maximumRK4Difference:ref.relative,ends:ref.ends.map(x=>[x.row,x.car,x.gap]),verifiedDigest:ref.digest}));
} finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}); }
