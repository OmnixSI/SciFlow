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
    return targets.find(item => item.url === 'sciflow://workspace/ui/index.html');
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
  console.log('Packaged desktop smoke passed: ' + process.platform + '/' + process.arch + ', 6 stages and Claude Code handoff.');
  if (gallery) await checkGallery({ command, evaluate, invoke, waitFor }, root, gallery, fixture);
} finally {
  socket?.close();
  child.kill();
}
