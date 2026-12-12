import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import { pdf } from '../test-support/pdf.mjs';
import { Store } from '../src/store.mjs';
import { saveDraft } from '../src/domain.mjs';
import { demoProject } from '../src/files.mjs';
import { archiveSnapshot } from '../src/handoff.mjs';
import { performWork, readWork, researchView, reviewResponse } from '../src/workbench.mjs';
import { indexExport } from '../src/library.mjs';
import { publishReview } from '../src/paper-export.mjs';

function setup(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-workbench-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const store=new Store(dir), project=demoProject(store);
  store.update(s=>{ s.projects.push(project); s.active=project.id; });
  const host={busy:()=>false, io:{}, start:(t,stage,run)=>run(new AbortController().signal)};
  const perform=(op,form={},options={})=>performWork(store,{projectId:project.id,op,...form},{...host,...options});
  const read=(op,form={})=>readWork(store,{projectId:project.id,op,...form});
  return {store,project,dir,perform,read};
}

test('original indexes, relocation and immutable copies never expose paths or switch projects silently',async t=>{
  const {store,project,dir,perform,read}=setup(t);
  const file=path.join(dir,'结果.txt'), moved=path.join(dir,'second.txt');
  fs.writeFileSync(file,'结果记录');
  const [id]=await perform('addFiles',{}, {choose:()=>[file]});
  assert.equal((await read('preview',{id})).text,'结果记录');
  const copy=await perform('copy',{id});
  fs.renameSync(file,moved);
  await assert.rejects(read('preview',{id}),/移动/);
  fs.writeFileSync(file,'假记录');
  await assert.rejects(perform('reconnect',{id},{choose:()=>[file]}),/SHA-256/);
  await perform('reconnect',{id},{choose:()=>[moved]});
  assert.equal((await read('preview',{id})).text,'结果记录');
  fs.writeFileSync(moved,'版本二');
  await assert.rejects(read('preview',{id}),/变更/);
  assert.equal((await read('preview',{id:copy})).text,'结果记录');
  assert.ok(!JSON.stringify(store.active).includes(dir));
  assert.ok(!JSON.stringify(archiveSnapshot(store.active)).includes('结果.txt'));
  await assert.rejects(perform('copy',{id,projectId:'another'}),/项目/);
  await assert.rejects(perform('addFiles',{}, {choose:()=>{store.project(project.id,p=>{p.name='已更新';});return [file];}}),/更新/);
  await assert.rejects(read('preview',{id:'../../file'}),/没有该文件/);
  await assert.rejects(perform('constructor'),/不支持/);
});

test('Word and slides preview as inert text with a shared decompression ceiling',async t=>{
  const {store,project,dir,perform,read}=setup(t);
  const build=async map=>{
    const zip=new JSZip();
    for(const [file,content] of Object.entries(map)) zip.file(file,content);
    return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  };
  const files={
    '稿件.docx':await build({'word/document.xml':'<w:p><w:t>数据 &amp; 来源</w:t></w:p><w:instrText>private</w:instrText>'}),
    '幻灯片.pptx':await build({'ppt/slides/slide10.xml':'<a:p><a:t>结束</a:t></a:p>','ppt/slides/slide2.xml':'<a:p><a:t>前言</a:t></a:p>'}),
  };
  const out=publishReview(dir,files);
  const [doc,ppt]=indexExport(store,project.id,out,files);
  assert.equal((await read('preview',{id:doc})).text,'数据 & 来源');
  assert.match((await read('preview',{id:ppt})).text,/前言[\s\S]*结束/);
  const huge=path.join(dir,'超限.docx');
  fs.writeFileSync(huge,await build({'word/document.xml':'x'.repeat(8*1024*1024+1)}));
  const [id]=await perform('addFiles',{}, {choose:()=>[huge]});
  await assert.rejects(read('preview',{id}),/8 MiB/);
});

test('PDF highlight retains the text run, page coordinate, digest and explicit research choice',async t=>{
  const {store,project,read,perform}=setup(t);
  const ref={kind:'original',id:project.evidence[0].id};
  const digest=store.putBlob(pdf('Response changed sign at the second point.'));
  store.project(project.id,p=>{ p.evidence[0].attachment={digest,name:'原始.pdf'}; });
  const source=await read('source',{ref});
  const clip=await perform('clip',{ref,quote:'changed sign',type:'evidence',version:source.version});
  assert.equal(clip.page,2);
  assert.equal(clip.pdf.boxes[0].x,24);
  assert.equal(clip.pdf.boxes[0].y,720);
  assert.equal(clip.digest,digest);
  assert.equal(clip.pageOffset,9);
  assert.equal(researchView(store.active).clips[clip.id],'saved');
  const d=await perform('plan',{roles:['reader','skeptic'],question:'证据适用范围？',stage:'topic',clipIds:[clip.id]});
  await perform('runDiscussion',{id:d.id});
  assert.equal(store.active.discussions[0].branches[0].messages.length,1);
  const impact=await read('impact',{id:clip.id});
  await perform('reviewClip',{id:clip.id,status:'withdrawn',reason:'需要新证据',impact:impact.checksum});
  assert.equal(researchView(store.active).clips[clip.id],'withdrawn');
});

test('resolving and reopening review comments depends only on the revised section',t=>{
  const {project:p}=setup(t);
  const update=(value,other)=>saveDraft(p,{sections:[{key:'results',text:value},{key:'methods',text:other}]});
  update('结果一','方法一');
  const c={id:'c',draftId:p.draft.id,section:'results',text:'确认分母',response:'已复核单位'};
  p.comments.push(c);
  reviewResponse(p,{id:'c',draftId:p.draft.id,close:true,reason:'单位无误'});
  update('结果一','方法二');
  assert.ok(c.closedAt);
  update('结果二','方法二');
  assert.ok(!c.closedAt);
  assert.equal(c.history.length,1);
});
