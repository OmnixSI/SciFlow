export const effects = {
  ultra:{title:'Ultra',ms:720,icon:'star'}, continuous:{title:'持续模式',ms:1050,icon:'loop'},
  search:{title:'深度检索',ms:780,icon:'search'}, review:{title:'AI 联审',ms:920,icon:'branch'},
  route:{title:'全程推进',ms:960,icon:'route'}, writing:{title:'证据写作',ms:650,icon:'pen'},
};
const allowed = {ultra:'mode.changed',continuous:'mode.changed',search:'task.started',review:'review.required',
  route:'stage.accepted',writing:'review.required'};
export function feedbackBus() {
  const listeners = new Set(), recent=new Map();
  function emit({kind,type,runId,generation=0,sequence,stages=[],trial=false}) {
    if (!Object.hasOwn(effects,kind) || !runId || !Number.isSafeInteger(sequence) || !Number.isSafeInteger(generation)) return;
    const cancel=['failed','cancelled','expired','frozen','uncertain','blocked','paused'].includes(type);
    if (allowed[kind]!==type && !(kind==='continuous' && type==='receipt.accepted') && !cancel) return;
    const key=kind+'|'+runId;
    const prior=recent.get(key);
    if (prior && (prior.generation>generation || (prior.generation===generation && (prior.sequence>=sequence || prior.cancel)))) return;
    recent.set(key,{sequence,generation,cancel});
    if (recent.size>128) recent.delete(recent.keys().next().value);
    const event={kind,trial,cancel,duration:type==='receipt.accepted'?480:effects[kind].ms,
      stages:Array.from({length:6},(_,i)=>stages[i]===true)};
    for (const listener of listeners) listener(event);
  }
  return { emit, subscribe(listener){ listeners.add(listener);return ()=>listeners.delete(listener); },
    preview(kind) { emit({kind,type:allowed[kind],runId:crypto.randomUUID(),sequence:1,trial:true,stages:[true,true,true,false,false,false]}); } };
}
export const feedback=feedbackBus();

export function taskFeedback(before,after) {
  if (!before || before.active!==after.active) return;
  const p=after.project;
  if (!p) return;
  if (after.job?.kind==='search' && before.job?.id!==after.job.id) {
    feedback.emit({kind:'search',runId:after.job.id,sequence:1,type:'task.started'});
  }
  for (const rec of p.discussions??[]) {
    if (rec.stage!=='review' || rec.status!=='done' || rec.branches.length<2 || rec.branches.some(b=>b.status!=='done')) continue;
    const prev=before.project.discussions?.find(d=>d.id===rec.id);
    if (prev?.status==='running') feedback.emit({kind:'review',runId:rec.id,type:'review.required',
      sequence:rec.branches.reduce((n,b)=>n+b.messages.length,0)});
  }
  const old=before.project.selected;
  if (after.job?.kind==='route' || before.job?.kind==='route') {
    const phases=['topic','method','figure','writing','review','archive'];
    const changed=phases.filter(k=>p.selected[k] && p.selected[k]!==old[k]);
    if (changed.length) feedback.emit({kind:'route',type:'stage.accepted',runId:p.selected[changed.at(-1)],
      sequence:1,stages:phases.map(k=>!!p.selected[k])});
  }
  if (after.settings.writing.continuous && !before.settings.writing.continuous) {
    feedback.emit({kind:'continuous',type:'mode.changed',runId:crypto.randomUUID(),sequence:1});
  }
}

export function drawFeedback(canvas,event,environment=window) {
  const noop=()=>{};
  const { document }=environment;
  const reduced=environment.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
  if (event.cancel || reduced.matches || document.hidden) return noop;
  const ctx=canvas.getContext('2d');
  if (!ctx) return noop;
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if (!w || !h) return noop;
  const dpr=Math.min(2,environment.devicePixelRatio||1);
  canvas.width=Math.ceil(w*dpr);
  canvas.height=Math.ceil(h*dpr);
  ctx.scale(dpr,dpr);
  let raf=0,first,prev,slow=0,disposed=false;
  function stop() {
    disposed=true;
    environment.cancelAnimationFrame(raf);
    ctx.clearRect(0,0,w,h);
    document.removeEventListener('visibilitychange',stop);
    reduced.removeEventListener('change',stop);
  }
  function trace(x,y,r,color) {
    ctx.fillStyle=color;
    ctx.beginPath();
    ctx.arc(x,y,r,0,Math.PI*2);
    ctx.fill();
  }
  function frame(t) {
    if (disposed) return;
    first??=t;
    slow=(t-prev)>24?slow+1:0;
    prev=t;
    const f=(t-first)/event.duration;
    if (slow>=3 || f>=1 || document.hidden || reduced.matches) return stop();
    ctx.clearRect(0,0,w,h);
    ctx.globalAlpha=Math.min(f*7,(1-f)*6,1);
    const y=h-3;
    if (event.kind==='continuous') {
      for (let j=0;j<2;j++) {
        const a=Math.PI*2*f+j*Math.PI;
        trace(17+10*Math.cos(a),h/2+5*Math.sin(2*a),2.2,j?'#61ffd3':'#fbffed');
      }
    } else if (event.kind==='ultra') {
      for(let i=0;i<20;i++) {
        const a=i*2.4+f,r=(1-f)*(10+15*(i%3));
        trace(18+r*Math.cos(a),h/2+r*.5*Math.sin(a),i%2?.8:1.3,'#ffdc70');
      }
    } else if (event.kind==='review') {
      ['#20aa91','#e99430','#9871d8'].forEach((c,i)=>trace(w*(.08+.84*f),y-(1-f)*(i*4),2.2,c));
    } else if (event.kind==='route') {
      ctx.fillStyle='#25ac91';
      event.stages.forEach((done,i)=>{if (done && f*8>i) ctx.fillRect(i*w/6+2,y-2,w/6-4,3);});
    } else if (event.kind==='writing') {
      ctx.fillStyle='#d69241';
      ctx.fillRect(6,y-1,(w-12)*(1-(1-f)**3),2);
      trace(6+(w-12)*(1-(1-f)**3),y,2,'#fcba62');
    }
    if (['search','ultra'].includes(event.kind)) {
      const x=f*(w+36)-18;
      const g=ctx.createLinearGradient(x-15,0,x+15,0);
      g.addColorStop(0,'#ffc86800');g.addColorStop(.5,'#ffd16e95');g.addColorStop(1,'#ffc86800');
      ctx.fillStyle=g;ctx.fillRect(x-15,0,30,h);
    }
    raf=environment.requestAnimationFrame(frame);
  }
  reduced.addEventListener('change',stop);
  document.addEventListener('visibilitychange',stop);
  raf=environment.requestAnimationFrame(frame);
  return stop;
}
