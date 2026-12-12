import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { caseMeta, casePath, bundledStudy, verifyStudy, benchmarkSummary } from '../src/bridge-reference.mjs';
import { hash } from '../src/domain.mjs';
import { writeAtomic } from '../src/store.mjs';

const root=fileURLToPath(new URL('../', import.meta.url));
const inputs=[...fs.readdirSync(path.join(root,'tools')).filter(x=>x.startsWith('bridge-')).sort().map(x=>'tools/'+x),
  'src/train-bridge.mjs','src/paper-word.mjs','src/paper-slides.mjs','docs/bridge-reproduction.md','docs/bridge-study/case.csv'];
const source=hash(inputs.map(name=>name+hash(fs.readFileSync(path.join(root,name)))).join('\n'));
const existing=bundledStudy() && JSON.parse(fs.readFileSync(caseMeta,'utf8'));
const supplied=process.argv[2];
let buffer;
if (supplied) buffer=fs.readFileSync(supplied);
else if (existing && existing.source===source) {
  const bytes=fs.readFileSync(casePath);
  if (hash(bytes)===existing.sha256) buffer=bytes;
}
if (!buffer) {
  const {exportStudy}=await import('./bridge-report.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sciflow-study-'));
  try {
    console.log('首次准备内置案例，正在计算 50,484 个网格点并独立复核。');
    buffer=fs.readFileSync((await exportStudy(dir))+'.zip');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
const files=await verifyStudy(buffer);
const { groups,relative }=benchmarkSummary(files);
const sha256=hash(buffer);
if (supplied || existing?.source!==source || existing?.sha256!==sha256 || hash(fs.readFileSync(casePath))!==sha256) {
  writeAtomic(fileURLToPath(casePath),buffer);
  writeAtomic(fileURLToPath(caseMeta),JSON.stringify({sha256,source,files:files.size},null,2)+'\n');
}
console.log('原题算例　'+groups.length+' 组 · 98 个独立复算点 · 最大相对差 '+relative.toExponential(3)+' · SHA-256 '+sha256);
