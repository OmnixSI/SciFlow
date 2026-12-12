import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { startBoard } from '../web/server.mjs';
import { BoardStore } from '../web/database.mjs';
import { boardEndpoint,taskBridge } from '../web/mcp.mjs';

const input = { title:'风压', proposition:'风速加倍，动压怎样变？', scope:'同温度', provider:'local',max:2,share:'status' };
const conn = (origin,token) => ({SCIFLOW_BOARD_URL:origin,SCIFLOW_TASK_TOKEN:token});
const rpc = (id,method,params) => ({id,jsonrpc:'2.0',method,params});
const init = rpc(1,'initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'fixture',version:'1'}});
const call = (name,args={}) => rpc(2,'tools/call',{name,arguments:args});
const read = response => JSON.parse(response.result.content[0].text);

test('a task token expires, rotates and grants no workspace credentials, result bytes or cross-task access',()=>{
  const password = randomUUID();
  let now = Date.now();
  const db = new BoardStore({file:':memory:',password,now:()=>now});
  try {
    const project=db.state().project.id;
    const id=db.createTask(project,input);
    const other=db.createTask(project,{...input,proposition:'other-project-text',provider:'codex',allowModel:true});
    assert.throws(()=>db.grantAgent(other,'suggest'),/本机规则/);
    const {token}=db.grantAgent(id,'read');
    assert.equal(db.member(token),false);
    assert.throws(()=>db.agentTool(token,'task_read',{id:other}),/无需/);
    assert.throws(()=>db.agentTool(token,'task_suggest',input),/不能/);
    assert.throws(()=>db.agentTool(token,'dispatch',{}),/单任务/);
    assert.ok(!JSON.stringify(db.task(id)).includes(token));
    const grant=db.grantAgent(id,'suggest');
    assert.throws(()=>db.agentTool(token,'task_read',{}),/撤销/);
    const {version}=db.agentTool(grant.token,'task_read',{});
    const suggestion={version,title:'修改标题',proposition:'保持密度，风速加倍，动压将变几倍？',scope:'温度、密度固定'};
    assert.throws(()=>db.agentTool(grant.token,'task_suggest',{...suggestion,device:'x'}),/只允许/);
    assert.throws(()=>db.agentTool(grant.token,'task_suggest',{...suggestion,version:'old'}),/版本/);
    db.agentTool(grant.token,'task_suggest',suggestion);
    const proposal=db.task(id).proposal;
    assert.equal(db.task(id).title,input.title);
    assert.throws(()=>db.decideProposal(other,proposal.id,true),/已变化/);
    db.decideProposal(id,proposal.id,false);
    assert.equal(db.task(id).title,input.title);
    assert.throws(()=>db.agentTool(grant.token,'task_suggest',suggestion),/不能/);
    db.dispatch(id,randomUUID());
    const receipts=db.agentTool(grant.token,'task_receipts',{});
    assert.deepEqual(Object.keys(receipts.receipts[0]),['attempt','kind','at']);
    assert.equal(receipts.status,'queued');
    now+=30*60000;
    assert.throws(()=>db.agentTool(grant.token,'task_read',{}),/到期/);
    assert.throws(()=>db.grantAgent(id,'suggest'),/待派发/);
  } finally { db.db.close(); }
});

test('the opt-in stdio bridge works with a real HTTP board and an owner-reviewed proposal',async t=>{
  const password=randomUUID();
  const board=await startBoard({port:0,file:':memory:',password});
  t.after(()=>board.close());
  let cookie='';
  async function api(route,data,expected=200) {
    const resp=await fetch(board.origin+'/api/'+route,{method:data?'POST':'GET',headers:{
      'Content-Type':'application/json',Cookie:cookie,Origin:board.origin,Connection:'close'},
      body:data?JSON.stringify(data):undefined});
    assert.equal(resp.status,expected);
    if(resp.headers.get('set-cookie')) cookie=resp.headers.get('set-cookie').split(';')[0];
    return resp.json();
  }
  await api('login',{password});
  const p=(await api('state')).project;
  const {id}=await api('projects/'+p.id+'/tasks',input,201);
  const path='tasks/'+id;
  const {token}=await api(path+'/grant',{mode:'suggest'});
  const child=spawn(process.execPath,[fileURLToPath(new URL('../web/mcp.mjs',import.meta.url))],
    {env:conn(board.origin,token),stdio:['pipe','pipe','pipe'],windowsHide:true});
  const exit=once(child,'close');
  let stdout='',stderr='';
  child.stdout.setEncoding('utf8').on('data',c=>stdout+=c);
  child.stderr.setEncoding('utf8').on('data',c=>stderr+=c);
  child.stdin.end('x'.repeat(33000)+'\n'+[init,{jsonrpc:'2.0',method:'notifications/initialized'},
    rpc(3,'tools/list'),call('task_read'),call('task_receipts'),call('device_execute')].map(r=>JSON.stringify(r)).join('\n')+'\n');
  assert.equal((await exit)[0],0,stderr);
  assert.ok(!(stdout+stderr).includes(token));
  const [invalid,hello,list,task,receipt,refused]=stdout.trim().split('\n').map(r=>JSON.parse(r));
  assert.equal(invalid.error.code,-32700);
  assert.equal(hello.result.protocolVersion,'2025-06-18');
  assert.deepEqual(list.result.tools.map(x=>x.name),['task_read','task_receipts','task_suggest']);
  assert.equal(read(task).proposition,input.proposition);
  assert.deepEqual(read(receipt).receipts,[]);
  assert.equal(refused.error.code,-32602);
  const bridge=taskBridge(conn(board.origin,token));
  assert.ok((await bridge(call('task_read'))).error);
  await bridge(init);
  const patch={title:'本人确认后派发',proposition:'风速是否满足平方律',scope:'定密度',version:read(task).version};
  assert.equal(read(await bridge(call('task_suggest',patch))).pending,true);
  assert.equal((await bridge(call('task_suggest',patch))).result.isError,true);
  const taskBefore=await api(path);
  assert.equal(taskBefore.status,'draft');
  assert.equal(taskBefore.title,input.title);
  await api(path+'/dispatch',{requestId:randomUUID()},409);
  await api(path+'/proposal',{id:taskBefore.proposal.id,accept:true});
  assert.equal((await api(path)).title,patch.title);
  assert.equal((await api(path)).provider,'local');
  await api(path+'/dispatch',{requestId:randomUUID()});
  assert.equal(read(await bridge(call('task_receipts'))).receipts[0].kind,'queued');
  await api(path+'/revoke-grant',{});
  assert.equal((await bridge(call('task_read'))).result.isError,true);
});

test('the stdio adapter requires one trusted origin and cannot be configured as a generic URL client',()=>{
  for(const url of ['http://example.org','https://host/api','http://localhost:8787?foo=1','https://user:pass@example.org/']) {
    assert.throws(()=>boardEndpoint(url));
  }
  assert.equal(boardEndpoint('http://[::1]:8787'),'http://[::1]:8787/api/task-tool');
});
