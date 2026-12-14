import { useCallback, useEffect, useRef, useState } from 'react';
import { limits } from '../../src/writing/text.mjs';

export async function writing(op,params) {
  const result=await window.sciflow.writing({...params,op});
  if (!result?.ok) throw new Error(result?.error||'未能读取写作任务。');
  return result.value;
}
export const version = ({baseDraftId,workRev}) => ({baseDraftId,workRev});

export function useWorking({project,ctx,visible,report}) {
  const projectId=project.id;
  const [sheet,setSheet]=useState(null);
  const [sync,setSync]=useState('loading');
  const [external,setExternal]=useState(false);
  const cache=useRef({edits:new Map(),work:null,composing:false});
  const load=useCallback(async (force=false)=>{
    const state=cache.current;
    const ticket=Symbol('load');
    state.load=ticket;
    const result=await writing('open',{projectId});
    if (state.load!==ticket) return;
    if (!force && (state.edits.size || state.writing || state.composing)) {
      if (state.work && state.work.baseDraftId!==result.work.baseDraftId) setExternal(true);
      return;
    }
    if (state.work && !force && state.work.baseDraftId===result.work.baseDraftId && state.work.workRev>result.work.workRev) return;
    state.work=result.work;
    state.edits.clear();
    setSheet(result);
    setExternal(false);
    setSync('saved');
  },[projectId]);
  const flush=useCallback(async()=>{
    const state=cache.current;
    clearTimeout(state.timer);
    if (state.composing) throw new Error('请先完成输入法组词。');
    if (!state.work) throw new Error('正在读取稿件。');
    if (state.writing) await state.writing;
    while (state.edits.size) {
      if (state.writing) {await state.writing;continue;}
      const changes=Object.fromEntries(state.edits);
      setSync('saving');
      const pending=writing('saveWorking',{projectId,...version(state.work),changes});
      state.writing=pending;
      try {
        const work=await pending;
        for (const [key,value] of Object.entries(changes)) {
          if (state.edits.get(key)===value) state.edits.delete(key);
        }
        state.work=work;
        setSheet(old=>({...old,work:{...work,values:{...work.values,...Object.fromEntries(state.edits)}}}));
        setSync(state.edits.size?'dirty':'saved');
      } catch (error) {
        setSync('error');
        throw error;
      } finally {state.writing=null;}
    }
    return state.work;
  },[projectId]);
  const schedule=useCallback(()=>{
    const state=cache.current;
    clearTimeout(state.timer);
    if (!state.composing) state.timer=setTimeout(()=>flush().catch(report),500);
  },[flush,report]);
  const change=useCallback((key,value)=>{
    const state=cache.current;
    state.edits.set(key,value);
    setSheet(old=>{
      const values={...old.work.values,[key]:value};
      const over=Object.keys(limits).filter(k=>values[k].length>limits[k]);
      return {...old,work:{...old.work,values,over}};
    });
    setSync('dirty');
    schedule();
  },[schedule]);
  const composing=useCallback(value=>{
    cache.current.composing=value;
    schedule();
  },[schedule]);
  const blur=useCallback(()=>{
    if (!cache.current.composing && cache.current.edits.size) flush().catch(report);
  },[flush,report]);
  useEffect(()=>{
    if (visible) load().catch(report);
  },[project.draft?.id,project.selected.figure,project.revisions?.length,visible,load,report]);
  useEffect(()=>{
    const state=cache.current;
    ctx.ui.writer={flush:()=>state.work?flush():Promise.resolve(),key:state};
    function close(evt) {
      if (!state.edits.size || !state.work) return;
      const result=window.sciflow.flushWriting({projectId,...version(state.work),changes:Object.fromEntries(state.edits)});
      if (!result?.ok) {
        evt.preventDefault();
        evt.returnValue=false;
        report(new Error(result?.error||'暂存失败，请保留本地改动后再关闭。'));
      } else state.edits.clear();
    }
    window.addEventListener('beforeunload',close);
    window.addEventListener('blur',blur);
    return ()=>{
      clearTimeout(state.timer);
      window.removeEventListener('beforeunload',close);
      window.removeEventListener('blur',blur);
      if (ctx.ui.writer?.key===state) delete ctx.ui.writer;
    };
  },[projectId,ctx,blur,flush,report]);
  return {sheet,load,sync,change,flush,external,composing,blur,
    canSubmit:sync!=='error' && !external && !!sheet && !sheet.work.over.length};
}
