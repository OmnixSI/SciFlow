import { hash, newId, now } from '../domain.mjs';
import { askProvider } from '../providers.mjs';
import { makePrompt, stepRole, strictResponse } from './policy.mjs';
import { overclaim,ruleStep, validatePatch } from './verification.mjs';

const digest = value => hash(JSON.stringify(value));
export const completed = (run,step) => run.messages.find(m=>m.step===step);
const recipient = {check:'writer',challenge:'check',reply:'challenge',patch:'author'};
const kind = {check:'check',challenge:'challenge',reply:'reply',patch:'proposePatch'};
export const tokenEstimate = text => Buffer.byteLength(text,'utf8');

export function reserve(run,proofs,step) {
  const route = run.plan.routes[stepRole[step]];
  const previous = run.requests.filter(r=>r.step===step);
  if (previous.some(r=>['sent','unknown','accepted','manual'].includes(r.state))) {
    throw new Error('此步已登记或送达未知，系统不会重发。');
  }
  const prompt = makePrompt(run.plan,proofs,step,run.messages);
  const attempt = previous.length+1;
  const model = !['local','manual'].includes(route.provider);
  const cost = tokenEstimate(prompt);
  const budget = run.plan.input.budget;
  if (model) {
    if (run.calls >= budget.calls) throw new Error('已用完获准的模型调用次数。请核对已收到的结果并重新授权。');
    const reserved = run.requests.reduce((sum,x)=>sum+(x.state==='sent'?x.maxOutput:0),0);
    if (run.input+cost>budget.input || run.output+reserved+256>budget.output) throw new Error('输入或输出预算不足。请缩小范围后重新授权。');
    run.calls++;
    run.input+=cost;
  }
  const available = budget.output-run.output-run.requests.filter(r=>r.state==='sent').reduce((sum,r)=>sum+r.maxOutput,0);
  const request = { requestId:newId('request'), step, attempt, generation:run.generation, at:now(),
    state:route.provider==='manual'?'manual':'sent', provider:route.provider, model:route.label,
    input:model?cost:0, maxOutput:model?Math.min(4096,available):0,
    fingerprint:digest([run.plan.scopeHash,step,attempt,route,prompt]) };
  run.requests.push(request);
  return { request,prompt,route };
}

export function acceptReceipt(run,proofs,request,raw) {
  const { step } = request;
  if (!['running','pausing','waiting'].includes(run.status) || request.generation!==run.generation ||
      run.requests.findLast(r=>r.step===step)!==request || !['sent','manual'].includes(request.state) ||
      completed(run,step)) throw new Error('旧回执或重复回执已被拦截。');
  if (Date.now() >= run.deadline) throw new Error('授权时限已到，请重新核对。');
  const challenge = completed(run,'challenge');
  if (step==='reply' && (!challenge || !completed(run,'check'))) throw new Error('缺少原质询或独立判断。');
  if (step==='patch' && !completed(run,'reply')) throw new Error('定向答复未完成。');
  if (request.maxOutput) {
    const cost = tokenEstimate(JSON.stringify(raw));
    request.output=cost;
    run.output+=cost;
    if (run.output>run.plan.input.budget.output) throw new Error('本轮输出超出预算，已停止后续步骤。');
  }
  const content = strictResponse(step,raw,proofs);
  const warning=overclaim([content.summary,...content.limits].join('。'),proofs.filter(p=>content.refs.includes(p.id)));
  if (warning) content.caution=warning;
  const { projectId, draftId, anchor, scopeHash } = run.plan;
  const message = { runId:run.runId, messageId:newId('message'),threadId:run.threadId,projectId,draftId,
    blockId:anchor.blockId, claimId:anchor.claimId, grantId:run.grantId, attempt:request.attempt, generation:request.generation,
    from:stepRole[step],to:recipient[step],step,kind:kind[step],model:request.model,
    ...(step==='reply'?{replyTo:challenge.messageId}:{}),
    sequence:run.sequence+1, requestId:request.requestId, blockHash:anchor.blockHash,scopeHash,deadline:run.deadline,
    at:now(),...content };
  if (step==='patch' && !content.blocked) {
    const patch = validatePatch(raw.segments,proofs);
    run.proposal = { id:newId('proposal'), baseDraftId:draftId, blockHash:anchor.blockHash, ...patch };
  }
  request.state='accepted';
  request.receivedAt=message.at;
  run.messages.push(message);
  return message;
}

export async function execute({ run,request,prompt,route,proofs,settings,project,io,signal }) {
  signal.throwIfAborted();
  if (route.provider==='local') return ruleStep(request.step,{intent:run.plan.input.intent,anchor:run.plan.anchor},proofs);
  if (io.respond) return io.respond({step:request.step,provider:route.provider,prompt,signal});
  const key = route.provider==='deepseek' ? await io.key() : '';
  signal.throwIfAborted();
  const config = route.provider==='loopback' ? {inference:project.inference} : settings;
  return askProvider(route.provider,io.fetch,{...config,maxOutputTokens:request.maxOutput},key,prompt,signal);
}
