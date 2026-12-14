import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import { createPortal } from 'react-dom';
import { paths } from '../glyphs.mjs';
import { drawFeedback, effects, feedback } from './feedback.mjs';

export function Icon({name,size=16}) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" aria-hidden="true"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]||paths.file}/></svg>;
}
function useActionFeedback(kind,trial) {
  const canvas=useRef(null);
  useEffect(()=>{
    const element=canvas.current;
    let stop=()=>{},last=-Infinity;
    function clear() {
      stop();
      element.closest('button')?.removeAttribute('data-lit');
    }
    function receive(event) {
      if (event.kind!==kind || event.trial!==trial) return;
      if (event.cancel) return clear();
      if (performance.now()-last<180) return;
      last=performance.now();
      clear();
      const prefs=document.documentElement.dataset;
      if (prefs.motion==='off' || prefs.feedback==='off') return;
      const control=element.closest('button');
      if (prefs.feedback==='reduced'||matchMedia('(prefers-reduced-motion: reduce), (forced-colors:active)').matches) {
        control.dataset.lit='static';
        return;
      }
      stop=drawFeedback(element,event);
    }
    const unsubscribe=feedback.subscribe(receive);
    const observer=new MutationObserver(clear);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-feedback','data-motion']});
    return ()=>{observer.disconnect();unsubscribe();clear();};
  },[kind,trial]);
  return canvas;
}
function ParticleLayer({kind,trial}) {
  const ref=useActionFeedback(kind,trial);
  return <canvas className="sf-particles" aria-hidden="true" ref={ref}/>;
}
export function ActionButton({kind,trial=false,children,className='',icon,label,selected,busy,disabled,title,...attrs}) {
  const text=label||effects[kind].title;
  return <button type="button" className={'sf-tool action-button '+className} data-effect={kind}
    disabled={disabled || busy} title={title||text} aria-label={text} aria-busy={busy||undefined}
    aria-pressed={selected} {...attrs}>
    <Icon name={icon||effects[kind].icon} size={17}/><span>{children??text}</span>
    <ParticleLayer kind={kind} trial={trial}/>
  </button>;
}

// Use React portals only for the controls embedded in legacy HTML panels.
// Their surrounding forms and existing data-do handlers keep their lifecycle.
export function PanelActions({content,job,project}) {
  const [slots,setSlots]=useState([]);
  useLayoutEffect(()=>{setSlots([...document.querySelectorAll('#main [data-action-slot]')]);},[content]);
  return slots.map((slot,index)=>{
    const kind=slot.dataset.actionSlot;
    if (kind==='trials') return createPortal(<div className="action-trials">
      {Object.keys(effects).map(name=><ActionButton key={name} kind={name} trial onClick={()=>feedback.preview(name)}
        title={'试播 · '+effects[name].title} selected={['continuous','ultra'].includes(name)}/>)}
    </div>,slot,'trials');
    const action={search:'search',review:'labStagePlan',route:'auto'}[kind];
    const receipt=project?.discussions?.findLast(d=>d.stage==='review');
    const busy=job && (job.kind===kind || (kind==='review' && receipt?.status==='running'));
    const caption=kind==='review' && project?.provider==='local'?'规则联审':effects[kind].title;
    const ready=kind==='review' && receipt?.status==='done' && !receipt.decision;
    return createPortal(<ActionButton kind={kind} data-do={action} data-id={kind==='review'?'review':undefined}
      className="sf-panel-action" label={caption} disabled={!!job} busy={!!busy} title={kind==='review'?'选择专家与本轮授权材料':undefined}>
      {caption}{busy?' · 运行中':ready?' · 待审':''}
    </ActionButton>,slot,'panel'+index);
  });
}
