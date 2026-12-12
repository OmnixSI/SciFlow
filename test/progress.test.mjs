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
