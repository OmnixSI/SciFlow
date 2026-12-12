import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { captureScreen } from './research-gallery.mjs';

export async function waitFor(check, label, timeout = 10000) {
  const limit = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(80);
  } while (Date.now() < limit);
  throw new Error('Timed out waiting for ' + label);
}

function renderer(socket,gallery,screenshots) {
  let serial = 0;
  function command(method, params = {}) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      function receive(event) {
        const response = JSON.parse(event.data);
        if (response.id !== id) return;
        clearTimeout(timer);
        socket.removeEventListener('message', receive);
        const failure = response.error ?? response.result?.exceptionDetails;
        if (failure) reject(new Error(method + ': ' + (failure.exception?.description ?? failure.message ?? failure.text)));
        else resolve(response.result);
      }
      const timer = setTimeout(() => {
        socket.removeEventListener('message', receive);
        reject(new Error('No reply to ' + method));
      }, 10000);
      socket.addEventListener('message', receive);
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  const run = async expression => (await command('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  })).result.value;
  const until = expression => waitFor(() => run('Boolean(' + expression + ')'), expression);
  const action = async (name, payload = {}) => {
    const response = await run('window.sciflow.action(' + JSON.stringify(name) + ',' + JSON.stringify(payload) + ')');
    assert.ok(response.ok, name + ' · ' + response.error);
    return response.value;
  };
  const click = async selector => {
    const element = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].findLast(e => e.getClientRects().length && !e.disabled)';
    await until(element);
    await run(element + '.click()');
  };
  const select = async (change, value) => {
    const element = 'document.querySelector("select[data-change=' + change + ']")';
    await until(element + '?.querySelector("option[value=' + value + ']")');
    await run('((s) => { s.value = ' + JSON.stringify(value) + '; s.dispatchEvent(new Event("change", { bubbles:true })); })(' + element + ')');
    await until(element + '?.value === ' + JSON.stringify(value));
  };
  const viewport = async (width, height) => {
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await until('innerWidth === ' + width + ' && innerHeight === ' + height);
  };
  const capture = async name => {
    await captureScreen({ command, evaluate: run }, gallery, name);
    screenshots.push(name);
  };
  return { action, run, until, click, select, viewport, capture, command };
}

export async function launchDesktop({executable, root, gallery, screenshots=[]}, test) {
  const developer = /^electron(?:\.exe)?$/i.test(path.basename(executable));
  const args = developer ? ['.', '--disable-setuid-sandbox'] : [];
  args.push('--remote-debugging-port=0', '--disable-renderer-backgrounding');
  const child = spawn(executable, args, { cwd: path.resolve(import.meta.dirname, '..'), windowsHide: true,
    env: { ...process.env, SCIFLOW_WORKSPACE_DIR: root }, stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '', failure, socket, page;
  child.on('error', error => { failure = error; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', text => { log = (log + text).slice(-12000); });
  try {
    const target = await waitFor(async () => {
      if (failure) throw failure;
      if (child.exitCode !== null || child.signalCode) throw new Error('SciFlow exited before loading.');
      const port = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
      if (!port) return;
      const tabs = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1000) })
        .then(res => res.json()).catch(() => []);
      return tabs.find(tab => tab.url.startsWith('sciflow://workspace/ui/index.html'));
    }, 'SciFlow renderer', 40000);
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, 'open', { signal: AbortSignal.timeout(5000) });
    page = renderer(socket,gallery,screenshots);
    // Only target the disposable DevTools port of this child process.
    page.withIsland=async check=>{
      const address=new URL(target.webSocketDebuggerUrl);
      const floating=await waitFor(async()=>{
        const pages=await (await fetch('http://'+address.host+'/json/list')).json();
        return pages.find(tab=>tab.url==='sciflow://workspace/ui/island.html');
      },'detached progress window');
      const ws = new WebSocket(floating.webSocketDebuggerUrl);
      await once(ws,'open',{signal:AbortSignal.timeout(5000)});
      try { await check(renderer(ws,gallery,screenshots)); }
      finally { ws.close(); }
    };
    await page.until('window.sciflow && document.querySelector("[data-do=navigate][data-id=settings]")');
    await page.viewport(1440, 960);
    await test(page);
    await page.run('setTimeout(() => window.sciflow.action("windowControl", { id: "close" }), 30)');
    if (process.platform === 'darwin') await waitFor(() => socket.readyState === WebSocket.CLOSED, 'window close');
    else {
      await waitFor(() => child.exitCode !== null, 'application exit');
      assert.equal(child.exitCode, 0);
    }
  } catch (error) {
    console.error(log.slice(-2000));
    if (socket?.readyState === WebSocket.OPEN && page) await page.capture('failure').catch(() => {});
    throw error;
  } finally {
    socket?.close();
    if (child.pid && child.exitCode === null && !child.signalCode) {
      child.kill();
      await waitFor(() => child.exitCode !== null || child.signalCode, 'Electron shutdown');
    }
  }
}
