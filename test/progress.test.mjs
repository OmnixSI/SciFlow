import assert from 'node:assert/strict';
import test from 'node:test';
import { newProject } from '../src/domain.mjs';
import { islandBounds, progressSnapshot } from '../src/progress.mjs';

test('desktop progress follows multiple displays and remains completely inside the work area',()=>{
  for(const area of [{x:-1536,y:-100,width:1536,height:820},{x:0,y:24,width:1366,height:700}]){
    for (const expanded of [true,false]) for (const point of [{x:10000,y:-2000},{x:-3500,y:900},{x:50,y:340}]) {
      const r=islandBounds(area,point,expanded,true);
      assert.ok(r.x>=area.x && r.y>=area.y);
      assert.ok(r.x+r.width<=area.x+area.width && r.y+r.height<=area.y+area.height);
    }
  }
});
test('only aggregate status appears in the detached window and lock mode hides even those labels',()=>{
  const p=newProject({name:'secret name',question:'secret question'});
  const job={text:'secret API request',stage:'topic',since:Date.now()};
  p.discussions=[{status:'interrupted',question:'secret private',calls:3,branches:[{name:'方法设计',status:'interrupted'}]}];
  for (const mode of ['tasks','waiting','usage','stages']) {
    assert.doesNotMatch(JSON.stringify(progressSnapshot(p,job,{mode})),/secret/);
  }
  assert.equal(progressSnapshot(p,null,{mode:'usage'}).value[0],3);
  assert.equal(progressSnapshot(p,null).resume,'discussion');
  assert.equal(progressSnapshot(p,job,{locked:true}).lists,undefined);
});

test('local-only usage does not imply a paid provider or a remote search',()=>{
  const p=newProject({name:'本机项目',question:'恒定密度'});
  p.discussions=[{provider:'loopback',status:'done',calls:2,branches:[]}];
  p.investigations=[{status:'done',calls:0,modelCalls:2,localModelCalls:2}];
  const state=progressSnapshot(p,null,{mode:'usage'});
  assert.equal(state.value[0],4);
  assert.match(JSON.stringify(state),/本机服务/);
  assert.doesNotMatch(JSON.stringify(state),/以服务商账单为准/);
  p.investigations[0].modelCalls++;
  assert.match(JSON.stringify(progressSnapshot(p,null,{mode:'usage'})),/以服务商账单为准/);
});
