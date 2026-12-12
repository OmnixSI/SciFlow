import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { captureScreen, checkGallery, prepareGallery } from './research-gallery.mjs';

const executable = process.argv[2] && path.resolve(process.argv[2]);
if (!executable || !fs.statSync(executable).isFile()) throw new Error('Pass the packaged SciFlow executable.');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-smoke-'));
const gallery = process.argv[3] && path.resolve(process.argv[3]);
const fixture = gallery ? prepareGallery(root) : null;
const child = spawn(executable, ['--remote-debugging-port=0', '--disable-renderer-backgrounding'], {
  env: { ...process.env, SCIFLOW_WORKSPACE_DIR: root },
  windowsHide: true,
  stdio: ['ignore', 'ignore', 'pipe'],
});
let log = '';
let spawnError;
child.on('error', error => { spawnError = error; });
child.stderr.setEncoding('utf8');
child.stderr.on('data', item => { log = (log + item).slice(-4000); });
const stopBy = Date.now() + 75000;
async function waitFor(check) {
  while (Date.now() < stopBy) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null) throw new Error('SciFlow closed early: ' + log);
    const result = await check();
    if (result) return result;
    await delay(150);
  }
  throw new Error('Timed out waiting for the desktop smoke check: ' + log);
}

let socket;
try {
  const page = await waitFor(async () => {
    const port = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
    if (!port) return;
    let targets;
    try { targets = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(800) })).json(); }
    catch { return; }
    return targets.find(item => new URL(item.url).pathname === '/ui/index.html' && item.url.startsWith('sciflow://workspace/'));
  });
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
    AbortSignal.timeout(5000).addEventListener('abort', () => reject(new Error('Desktop test endpoint did not open.')));
  });
  let messageId = 0;
  async function command(method, params) {
    const id = ++messageId;
    const verdict = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.removeEventListener('message', onMessage);
        reject(new Error('The desktop renderer did not respond to ' + method + '.'));
      }, 7000);
      function onMessage(event) {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        clearTimeout(timer);
        socket.removeEventListener('message', onMessage);
        if (message.error || message.result.exceptionDetails) {
          const reason = message.error?.message || message.result.exceptionDetails.exception?.description || message.result.exceptionDetails.text;
          reject(new Error(method + ': ' + reason));
        } else resolve(message.result);
      }
      socket.addEventListener('message', onMessage);
      socket.send(JSON.stringify({ id, method, params }));
    });
    return verdict;
  }
  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return result.result.value;
  }
  await waitFor(() => evaluate('Boolean(window.sciflow && document.querySelector("[data-do=demo]"))'));
  const invoke = (action, payload = {}) => evaluate('window.sciflow.action(' + JSON.stringify(action) + ',' + JSON.stringify(payload) + ')');
  if (gallery) {
    await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await captureScreen({ command, evaluate }, gallery, '01-home');
  }
  assert.ok((await invoke('demo')).ok, 'Open the bridge sample');
  const start = (await invoke('init')).value;
  assert.equal(start.skills.filter(skill => skill.active).length, 6);
  assert.equal((await invoke('catalog')).value.cases.length, 262);
  const [first, second] = start.project.methods;
  assert.ok((await invoke('link', { from: first.id, to: second.id, reason: '工况成对', test: '检查单位和成组键' })).ok);
  const task = await invoke('prepareClaude', { stage: 'topic', request: '从既有证据提出核对项。' });
  assert.ok(task.ok);
  assert.match((await invoke('readClaude', { id: task.value })).value, /桥梁监测/);
  assert.ok((await invoke('importClaude', { id: task.value, response: '{"summary":"对照温度条件，核对误差配对键。"}' })).ok);
  assert.ok((await invoke('auto')).ok);
  const completed = await waitFor(async () => {
    const state = (await invoke('init')).value;
    return !state.job && state.project.selected.archive && state;
  });
  const items = completed.project.artifacts;
  assert.ok(items.some(item => item.provider === 'claude-handoff'));
  assert.equal(Object.keys(completed.project.selected).length, 6);
  assert.ok(completed.skills.some(skill => skill.id === 'academic-anti-defensive-writing' && skill.supporting));
  assert.equal(completed.paperChecks.length, 9);
  assert.match(completed.project.draft.abstract, /21 个配对工况/);
  const chart = await invoke('figureHandoff', { id: 'scientific-figure-making' });
  assert.ok(chart.ok);
  assert.match(chart.value, /baseline_error_mm/);
  console.log('Packaged desktop smoke passed: ' + process.platform + '/' + process.arch + ', 6 stages and Claude Code handoff.');
  if (gallery) await checkGallery({ command, evaluate, invoke, waitFor }, root, gallery, fixture);
  const record = await invoke('saveKnowledge', {
    title: '桥梁风致振动监测', text: '强风引起跨中竖向振动。实测加速度记录用于比较结构响应。',
    methods: '均方根 RMS', data: '桥梁风速与加速度时程', formulas: 'RMS=sqrt(mean(x^2))', citation: '本机测试资料第 2 页',
  });
  assert.ok(record.ok);
  const matched = await invoke('associateKnowledge', { topic: '大风时桥面抖动的响应强度',
    methods: 'RMS', data: '加速度', formulas: 'sqrt(mean(x^2))', threshold: 55 });
  assert.ok(matched.ok && matched.value.embedded > 0, 'The packaged application runs the local embedding model');
  assert.equal(matched.value.results[0].id, record.value);
  const plan = await invoke('planClaimTeam', {
    proposition: '比较高低风速组的 RMS', scope: '相同桥跨和采样工况', knowledgeIds: [record.value], max: 4,
  });
  assert.ok(plan.ok);
  assert.ok((await invoke('runClaimTeam', { id: plan.value, provider: 'local' })).ok);
  const run = await waitFor(async () => {
    const state = (await invoke('init')).value;
    return !state.job && state.project.claimTeams?.find(item => item.id === plan.value);
  });
  assert.equal(run.status, 'completed');
  assert.equal(run.roles.length, 4);
  assert.ok(run.deliveries.length === 6 && run.deliveries.every(packet => packet.receivedAt));
  const adopted = await invoke('approveClaimTeam', { id: plan.value,
    hypothesis: '高风速组的桥跨 RMS 较高。', falsifier: '配对差为零或方向相反。',
    judgment: '保留同一测点和测量口径。', boundary: '相同采样时段和规则。' });
  assert.ok(adopted.ok);
  assert.equal((await invoke('knowledgeEntry', { id: adopted.value.knowledge })).value.origin, 'decision');
  assert.ok((await invoke('openWindow', { view: 'knowledge' })).ok);
  await waitFor(async () => {
    // The bounded stderr log may have rotated since the first window opened.
    const port = new URL(page.webSocketDebuggerUrl).port;
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1000) })).json();
    return targets.some(item => item.url === 'sciflow://workspace/ui/index.html?view=knowledge');
  });
  console.log('Packaged research studio passed: local embeddings, four roles, six read receipts, evidence archive and separate window.');
} finally {
  socket?.close();
  child.kill();
}
