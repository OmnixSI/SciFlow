import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localCompletion, localTarget, modelLabel, projectConfig} from '../src/local-model.mjs';
import {asJson} from '../src/providers.mjs';

const target={port:9931, model:'qwen/4b:latest'};
const {signal}=new AbortController();
const ok={data:[{id:target.model}]};
const text=content=>({choices:[{message:{content}}]});

test('local model targets allow only explicit services and exclude API credentials and arbitrary base URLs',()=>{
  const project={provider:'loopback',inference:{...target,port:'9931',host:'example.org',key:'private'}};
  assert.deepEqual(projectConfig(project,{codex:'path',model:'private'}),{inference:target});
  assert.equal(modelLabel(project,{}),'qwen/4b:latest · 127.0.0.1:9931');
  for(const port of [null,22,80,443,3000,'localhost:1234',{},[8080]]) {
    assert.throws(()=>localTarget({...target,port}),/本机/);
  }
  for(const model of ['../home','user@domain','https://example.net','a\nb','abc:cloud','large-cloud:preview',null]) {
    assert.throws(()=>localTarget({...target,model}),/本机/);
  }
});
test('model listing precedes every local completion and an unavailable id never receives research text',async()=>{
  const paths=[];
  const ask=()=>localCompletion(target,'未授权的研究题目',signal,async(port,path,body)=>{
    paths.push(path);
    assert.equal(port,target.port);
    assert.equal(body,null);
    return {data:[{id:'unrelated'}]};
  });
  await assert.rejects(ask(),/未发送/);
  await assert.rejects(ask(),/未发送/);
  assert.deepEqual(paths,['/v1/models','/v1/models']);
});
test('local JSON responses are text only and hidden reasoning is discarded',async()=>{
  const run=raw=>localCompletion(target,'核对表格',signal,async(port,path,body)=>{
    if(path==='/v1/models') return ok;
    assert.equal(path,'/v1/chat/completions');
    assert.equal(body.model,target.model);
    assert.deepEqual(body.messages,[{role:'user',content:'核对表格'}]);
    assert.deepEqual(body.response_format,{type:'json_object'});
    assert.equal(body.stream,false);
    assert.equal(body.tools,undefined);
    return raw;
  });
  const answer=text('{"advice":"查看单位"}');
  answer.choices[0].message.reasoning_content='hidden';
  assert.deepEqual(asJson(await run(answer)),{advice:'查看单位'});
  const partial=text('{}'); partial.choices[0].finish_reason='length';
  const tools=text('{}'); tools.choices[0].message.tool_calls=[{name:'unsupported'}];
  for(const raw of [null,{},partial,tools,text({answer:42})]) await assert.rejects(run(raw),/完整/);
});
test('stopping a local call during the preflight leaves the prompt unsent',async()=>{
  const controller=new AbortController();
  let calls=0;
  await assert.rejects(localCompletion(target,'private',controller.signal,async()=>{
    calls++;controller.abort();return ok;
  }),{name:'AbortError'});
  assert.equal(calls,1);
});
