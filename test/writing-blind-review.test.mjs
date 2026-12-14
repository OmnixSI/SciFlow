import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

test('offline review separates answer keys and identifiers, preserves material as text and refuses to overwrite a batch',t=>{
  const root=mkdtempSync(join(tmpdir(),'review-fixture-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const input=join(root,'pairs.jsonl'), output=join(root,'forms','first');
  const generate=()=>spawnSync(process.execPath,[
    fileURLToPath(new URL('../tools/writing-blind-review.mjs',import.meta.url)),input,output,
  ],{encoding:'utf8'});
  const quote='材料 </script> <em> 作为普通文字。';
  const pair={model:'ExampleModelDoNotReveal',group:'data',index:1,quote,instruction:'限于本组条件。',
    evidence:[{id:'R1',text:quote}],current:{text:'一',segments:[{refs:['R1']},{refs:['R1']}]},
    previous:{text:'二',refs:['R1']}};
  writeFileSync(input,JSON.stringify(pair)+'\n');
  const run=generate();
  assert.equal(run.status,0,run.stderr);
  const view=readFileSync(join(output,'review.html'),'utf8');
  const key=JSON.parse(readFileSync(join(output,'key.json'),'utf8'));
  assert.doesNotMatch(view,/ExampleModelDoNotReveal|data-1|"current"|"previous"|<em>/);
  assert.equal(view.match(/<\/script>/g).length,1);
  assert.equal(key.key.length,1);
  const [row]=JSON.parse(view.match(/^const rows=(.*), batch=/m)[1]);
  assert.equal(row.quote,quote);
  assert.deepEqual(row.materials,[['R1',quote]]);
  assert.equal(row.id,key.key[0].id);
  assert.notEqual(key.key[0].A,key.key[0].B);
  for(const side of ['A','B']){
    assert.equal(row.answers[side].text,pair[key.key[0][side]].text);
    assert.deepEqual(row.answers[side].refs,['R1']);
  }
  assert.notEqual(generate().status,0);
  assert.equal(readFileSync(join(output,'review.html'),'utf8'),view);
});
