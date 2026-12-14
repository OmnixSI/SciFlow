import React,{memo,useLayoutEffect,useRef} from 'react';
import {Schema,Slice,Fragment} from 'prosemirror-model';
import {EditorState,TextSelection} from 'prosemirror-state';
import {Decoration,DecorationSet,EditorView} from 'prosemirror-view';
import {baseKeymap} from 'prosemirror-commands';
import {history,undo,redo} from 'prosemirror-history';
import {keymap} from 'prosemirror-keymap';
import {diffChars} from 'diff';
import {sectionNames} from '../../src/flow.mjs';
import {fields,fieldText,limits,lineText,locateQuote} from '../../src/writing/text.mjs';
import {Icon} from './ActionButton.jsx';

const schema=new Schema({nodes:{
  doc:{content:'paragraph+'},
  paragraph:{content:'text*',group:'block',parseDOM:[{tag:'p'}],toDOM:()=>['p',0]},
  text:{group:'inline'},
}});
const paragraphs=text=>lineText(text).split('\n').map(s=>schema.node('paragraph',null,s?[schema.text(s)]:[]));
const plain=doc=>doc.textBetween(0,doc.content.size,'\n');
const fromText=text=>schema.node('doc',null,paragraphs(text));

// ProseMirror uses 2 tokens between adjacent paragraphs. The host stores 1 LF.
function offset(pos) { return pos.pos-1-pos.index(0); }
function position(doc,index) {
  let left=index,at=1;
  for (let i=0;i<doc.childCount;i++) {
    const size=doc.child(i).content.size;
    if (left<=size) return at+left;
    at+=size+2;
    left-=size+1;
  }
  return doc.content.size-1;
}
function getRange(state,section) {
  const { $from,$to }=state.selection;
  const start=offset($from),end=offset($to);
  const text=plain(state.doc);
  return { section,start,end,quote:text.slice(start,end),blank:$from.parent.content.size===0 && start===end };
}

function drawDecorations(doc,marks) {
  const nodes=[];
  for (const mark of marks) {
    const start=position(doc,mark.start),end=position(doc,mark.end);
    const attrs=mark.link?{'data-write-cite':mark.link.id}:{};
    if (start<end) nodes.push(Decoration.inline(start,end,{...attrs,class:'w-'+mark.type}));
    if (mark.link) nodes.push(Decoration.widget(end,()=>{
      const b=document.createElement('button');
      b.type='button';
      b.textContent=mark.type==='stale'?'!':String(mark.number);
      b.className='w-cite '+(mark.type==='stale'?'needs-review':'');
      b.title=b.ariaLabel=(mark.type==='stale'?'待复核':'查看依据')+' · '+mark.number;
      b.dataset.writeCite=mark.link.id;
      return b;
    },{key:'source-'+mark.number+'-'+mark.link.id+'-'+mark.type,side:-1}));
    if (mark.insert) nodes.push(Decoration.widget(end,()=>{
      const text=document.createElement('ins');
      text.className='w-added';
      text.ariaLabel='建议新增';
      text.textContent=mark.insert;
      return text;
    },{key:'patch-'+mark.insert,side:1}));
  }
  return DecorationSet.create(doc,nodes);
}

function stateFor(value) {
  return EditorState.create({schema,doc:fromText(value),plugins:[history(),
    keymap({'Mod-z':undo,'Shift-Mod-z':redo,'Mod-y':redo}),keymap(baseKeymap)]});
}

const Editor=memo(function Editor(props) {
  const element=useRef(null), editor=useRef(null), current=useRef(props);
  current.current=props;
  const {section,value,marks,readOnly,register}=props;
  useLayoutEffect(()=>{
    let composing=false;
    const report=()=>current.current.onSelect(getRange(view.state,section));
    const view=new EditorView(element.current,{
      state:stateFor(value),
      attributes:{'aria-label':fields[section]+'正文','aria-multiline':'true',role:'textbox',spellcheck:'false',lang:'zh-CN'},
      transformPastedText:text=>lineText(text),
      clipboardTextSerializer:slice=>slice.content.textBetween(0,slice.content.size,'\n'),
      handlePaste(v,event) {
        const text=event.clipboardData?.getData('text/plain');
        if (!text) return true;
        const slice=new Slice(Fragment.fromArray(paragraphs(text)),1,1);
        v.dispatch(v.state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste',true).setMeta('uiEvent','paste'));
        return true;
      },
      handleDOMEvents:{
        focus:()=>{report();return false;},
        blur:()=>{current.current.blur();return false;},
        compositionstart:()=>{composing=true;current.current.composing(true);return false;},
        compositionend:()=>{
          queueMicrotask(()=>{
            if (view.isDestroyed) return;
            composing=false;
            current.current.composing(false);
            current.current.change(section,plain(view.state.doc));
            report();
          });
          return false;
        },
        click:(_v,e)=>{
          const id=e.target.closest('[data-write-cite]')?.dataset.writeCite;
          if (id) {current.current.onCite(id);return true;}
          return false;
        },
      },
      dispatchTransaction(tr) {
        const state=view.state.apply(tr);
        view.updateState(state);
        if (composing) return;
        if (tr.docChanged) current.current.change(section,plain(state.doc));
        if (tr.selectionSet || tr.docChanged) report();
      },
    });
    editor.current=view;
    register(section,{
      undo:()=>{view.focus();undo(view.state,view.dispatch);},
      redo:()=>{view.focus();redo(view.state,view.dispatch);},
      select(start,end,focus=true) {
        if (view.isDestroyed) return;
        const {doc,tr}=view.state;
        const from=position(doc,start),to=position(doc,end);
        view.dispatch(tr.setSelection(TextSelection.create(doc,from,to)).scrollIntoView());
        if (focus) view.focus();
      },
    });
    return ()=>{register(section,null);view.destroy();};
  },[register,section]);
  useLayoutEffect(()=>{
    const v=editor.current;
    if (!v || v.composing) return;
    if (plain(v.state.doc)!==value) v.updateState(stateFor(value));
    v.setProps({editable:()=>!readOnly,decorations:state=>drawDecorations(state.doc,marks)});
  },[value,marks,readOnly]);
  return <div ref={element} data-editor={section} className={'w-editor'+(value?'':' is-blank')}/>;
},(a,b)=>a.value===b.value && a.readOnly===b.readOnly && a.token===b.token && a.marksKey===b.marksKey);

export function Changes({before,after}) {
  const parts=diffChars(before,after,{maxEditLength:1200})||[{removed:true,value:before},{added:true,value:after}];
  // Sparse matches between two Chinese sentences can interleave fragments
  // of unrelated words. Keep both sentences readable for a major rewrite.
  const shared=parts.reduce((n,x)=>x.added||x.removed?n:n+x.value.length,0);
  if (before && after && shared<.52*Math.max(before.length,after.length)) {
    return <div className="w-diff w-replacement">
      <del aria-label="原文">{before}</del><ins aria-label="建议">{after}</ins>
    </div>;
  }
  return <div className="w-diff">{parts.map((part,i)=>part.added?<ins key={i}>{part.value}</ins>:
    part.removed?<del key={i}>{part.value}</del>:<span key={i}>{part.value}</span>)}</div>;
}

function Meta({name,working,readOnly,rows=1}) {
  const {change,sheet:{work},blur,composing}=working;
  const value=work.values[name];
  return <textarea aria-label={fields[name]} data-meta={name} value={value} rows={rows}
    readOnly={readOnly} placeholder={'填写'+fields[name]} onChange={e=>change(name,e.target.value)}
    onCompositionStart={()=>composing(true)} onCompositionEnd={()=>composing(false)} onBlur={blur}/>;
}

export function Document({project,working,mode,marks,items,refs,register,onSelect,onCite,go,section,token,openSources,drop}) {
  const {work}=working.sheet;
  const preview=mode==='preview';
  const props={working,readOnly:preview};
  return <article className="w-paper" aria-label="论文正文">
    <div className="w-running-head"><span>{project.journal||'研究手稿'}</span><span>{preview?'净稿预览 · 不含未接受建议':'作者工作副本'}</span></div>
    <div className="w-paper-title"><Meta name="title" {...props}/></div>
    <div className="w-lead"><b>摘要</b><Meta name="abstract" {...props} rows={2}/></div>
    <div className="w-keywords"><b>关键词</b><Meta name="keywords" {...props}/></div>
    {Object.keys(sectionNames).map((key,index)=>{
      const value=work.values[key];
      const active=section===key;
      const citations=refs.filter(l=>l.section===key);
      const legacy=project.draft?.sections.find(s=>s.key===key)?.refs??[];
      const original=fieldText(project.draft,key);
      const decos=[];
      for (const l of citations) {
        const first=locateQuote(original,value,l);
        if (first<0) continue;
        decos.push({type:l.state==='current'?'linked':'stale',start:first,end:first+l.quote.length,link:l,number:refs.indexOf(l)+1});
      }
      for (const mark of marks.filter(m=>m.section===key)) {
        if (mark.start>=0 && mark.end<=value.length && value.slice(mark.start,mark.end)===mark.quote) decos.push(mark);
      }
      const count=items.filter(r=>r.section===key).length;
      return <section key={key} className={'w-section'+(active?' is-active':'')} data-section={key}
        onDragOver={e=>{if (e.dataTransfer.types.includes('application/x-sciflow-material')) e.preventDefault();}}
        onDrop={e=>drop(key,e)}>
        <div className="w-section-head"><h2><span>{index+1}</span>{sectionNames[key]}</h2>
          {!preview && <button className="w-tiny" onClick={()=>openSources(key)} title={'查看'+sectionNames[key]+'的引用'}>
            <Icon name="link" size={13}/>{citations.length?citations.length+' 处逐句依据':legacy.length?'章节级 · '+legacy.length:'关联依据'}</button>}
          {count>0 && !preview && <button className="w-pending" onClick={()=>go(key)}>{count} 待处理</button>}</div>
        <Editor {...working} section={key} token={token} readOnly={preview} value={value} register={register}
          marks={decos} marksKey={JSON.stringify(decos)} onSelect={onSelect} onCite={onCite}/>
        {!preview && value.length>limits[key]*.9 && <output className="w-limit">{value.length} / {limits[key]}</output>}
      </section>;
    })}
    <section className="w-section" data-section="conclusion"><h2><span>5</span>结论</h2><Meta name="conclusion" {...props} rows={2}/></section>
    {!preview && <details className="w-duty"><summary>实验的论证职责</summary><Meta name="purpose" {...props} rows={2}/></details>}
  </article>;
}
