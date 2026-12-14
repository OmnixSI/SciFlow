import test from 'node:test';
import assert from 'node:assert/strict';
import { drawFeedback, effects, feedbackBus,feedback,taskFeedback } from '../ui/writing/feedback.mjs';

function frames() {
  const document=new EventTarget(), media=new EventTarget();
  const pending=new Map();
  let counter=0, dots=0,rects=0;
  const environment={devicePixelRatio:4,matchMedia:()=>media,document,
    requestAnimationFrame(fn){pending.set(++counter,fn);return counter;},
    cancelAnimationFrame(i){pending.delete(i);}};
  const ctx={scale(){},clearRect(){},beginPath(){},fill(){},createLinearGradient(){return {addColorStop(){}};},
    arc(){dots++;},fillRect(){rects++;}};
  const canvas={getContext:()=>ctx,getBoundingClientRect:()=>({width:110,height:36})};
  const next=ms=>{
    dots=rects=0;
    const callbacks=[...pending.values()];
    pending.clear();
    for (const fn of callbacks) fn(ms);
    return {dots,rects};
  };
  return {canvas,media,document,next,pending,environment};
}

test('six trials have isolated bounded state; stale, out-of-order or cancelled receipts cannot animate',()=>{
  const bus=feedbackBus(), all=[];
  const dispose=bus.subscribe(e=>all.push(e));
  for (const kind of Object.keys(effects)) bus.preview(kind);
  assert.deepEqual(all.map(e=>e.duration),[720,1050,780,920,960,650]);
  assert.ok(all.every(e=>e.trial));
  const packet={runId:'r',generation:2,type:'receipt.accepted',sequence:4,kind:'continuous',text:'private',quote:'private'};
  bus.emit(packet);
  bus.emit(packet);
  bus.emit({...packet,generation:1,sequence:10});
  bus.emit({...packet,sequence:3});
  bus.emit({...packet,type:'cancelled',sequence:5});
  bus.emit({...packet,sequence:6});
  bus.emit({...packet,kind:'writing',type:'request.reserved'});
  assert.equal(all.length,8);
  assert.equal(all.at(-2).duration,480);
  assert.ok(all.at(-1).cancel);
  assert.doesNotMatch(JSON.stringify(all),/private/);
  dispose();
  bus.preview('search');
  assert.equal(all.length,8);
});

test('DPI, slow frames, hidden windows, reduced motion, forced colors and unmount bound particle work',()=>{
  for (const kind of Object.keys(effects)) {
    const env=frames();
    const event={kind,stages:[true,false,true,false,false,false],duration:effects[kind].ms};
    const stop=drawFeedback(env.canvas,event,env.environment);
    assert.equal(env.canvas.width,220);
    assert.equal(env.canvas.height,72);
    env.next(0);
    assert.ok(env.next(16).dots<=24);
    env.next(41); env.next(66);
    assert.equal(env.pending.size,1);
    env.next(91);
    assert.equal(env.pending.size,0);
    stop();
    drawFeedback(env.canvas,event,env.environment);
    env.document.hidden=true;
    env.document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(env.pending.size,0);
    env.document.hidden=false;
    const clear=drawFeedback(env.canvas,event,env.environment);
    clear();
    assert.equal(env.pending.size,0);
    drawFeedback(env.canvas,event,env.environment);
    env.media.matches=true;
    env.media.dispatchEvent(new Event('change'));
    drawFeedback(env.canvas,event,env.environment);
    assert.equal(env.pending.size,0);
  }
});

test('stage feedback, search start, review and continuous mode use real state transitions only',t=>{
  const events=[];
  t.after(feedback.subscribe(e=>events.push(e)));
  const initial={active:'a',project:{discussions:[],selected:{}},settings:{writing:{continuous:false}}};
  taskFeedback(initial,initial);
  const before=structuredClone(initial);
  const review={id:'d',stage:'review',status:'running',branches:[{status:'done',messages:[{}]},{status:'running',messages:[]}]};
  before.project.discussions.push(review);
  const after=structuredClone(before);
  after.project.discussions[0].status='done';
  taskFeedback(before,after);
  assert.equal(events.length,0);
  after.project.discussions[0].branches[1]={status:'done',messages:[{}]};
  taskFeedback(before,after);
  taskFeedback(initial,{...initial,job:{kind:'search',id:'lookup'}});
  taskFeedback(initial,{...initial,job:{kind:'route',id:'steps'},project:{selected:{topic:'a',method:'b'}}});
  taskFeedback(initial,{...initial,settings:{writing:{continuous:true}}});
  assert.deepEqual(events.map(x=>x.kind),['review','search','route','continuous']);
  assert.deepEqual(events[2].stages,[true,true,false,false,false,false]);
});
