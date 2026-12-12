// node tools/appearance-smoke.mjs <packaged SciFlow or Electron executable> <screenshots directory>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { Store } from '../src/store.mjs';
import { trainProject } from '../src/auto-research.mjs';
import { captureScreen } from './research-gallery.mjs';

const [, , binary, directory] = process.argv;
if (!binary || !directory) throw new Error('Pass the SciFlow or Electron executable and a screenshot directory.');
const executable = path.resolve(binary);
assert.ok(fs.statSync(executable).isFile());
const gallery = path.resolve(directory);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-appearance-'));
const screenshots = [];
const developer = /^electron(?:\.exe)?$/i.test(path.basename(executable));

// These are local example replies, imported through the real handoff API. No external model is called.
const turns = [
  ['给我梳理一下这座 32 m 简支梁的算例。组会上只讲一条主线，你建议讲什么？',
    '## 先讲车速怎样影响跨中响应\n\n把 **8 辆编组**、梁跨和阻尼固定，逐步提高车速。用同一列车的准静力挠度作分母，比较各工况下的动力放大程度。\n\n> 这组结果来自移动荷载仿真。报告时把适用条件放在图注里。'],
  ['车长是 25 m，一阶频率是 4 Hz。为什么重点看 360 km/h 附近？',
    '相邻车辆的通过周期与梁的一阶自振周期相等时，车速为 $v=f_1 D$。\n\n$$v=4\\times25=100\\,\\mathrm{m/s}$$\n\n换算后是 **360 km/h**。这是选择加密区间的参考速度。响应最大的采样点还要从曲线中读取。'],
  ['按原始数据复核一次。给我一段能在组会上演示的 Python 代码。',
    '读取 `speed_kmh` 和 `DAF` 两列，再按动力系数取最大值。\n\n```python\nimport pandas as pd\n\ndf = pd.read_csv("列车过桥动力系数.csv")\npeak = df.loc[df["DAF"].idxmax()]\nprint(peak["speed_kmh"], peak["DAF"])\n```\n\n这份 CSV 有 **501 个速度点**，间隔 0.72 km/h。'],
  ['360 km/h 和最大响应点差多少？把两者的物理含义分开讲。',
    '参考车速对应 $\\eta=1$，最大采样响应出现在 $\\eta=1.004$。两点相隔两个速度步长 [1]。\n\n工况 | 车速 (km/h) | 动力系数\n--- | ---: | ---:\n周期相等 | 360.00 | 2.54978\n最大采样响应 | 361.44 | 2.55137\n\n[1] 列车过桥动力系数.csv，数据行 401、403。'],
  ['帮我写一段能放进论文的结果分析。保留峰值、挠度和复算误差，说明下一步怎么验证。',
    '## 跨中挠度的速度效应\n\n在 32 m 简支梁、8 辆编组的仿真中，**361.44 km/h** 对应最大采样响应。跨中动挠度峰值为 7.98664 mm，准静力峰值为 3.13034 mm。\n\n$$\\mathrm{DAF}=\\frac{7.98664}{3.13034}\\approx2.55137$$\n\n将奇数模态从 5 个增至 9 个，并将每周期采样数加倍后，该工况的动力系数相对偏差为 **0.000457%**。\n\n> 建议在 360 km/h 两侧进一步加密车速，检验峰值位置对速度步长的敏感性。'],
];

function fixture() {
  const store = new Store(path.join(root, 'research'));
  const project = trainProject(store, { span: 32, points: 501 });
  // Use the unguided demo workflow so no literature screening or approvals are invented.
  Object.assign(project, { demo: true, guidedReview: false, autoScreen: false, machineArchive: false });
  assert.match(project.trainStudy.summary, /2\.55137.+361\.44 km\/h/);
  assert.match(project.trainStudy.summary, /7\.98664 mm.+3\.13034 mm.+0\.000457%/);
  store.update(state => { state.projects.push(project); state.active = project.id; });
  return project;
}

async function waitFor(check, label, timeout = 10000) {
  const limit = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(80);
  } while (Date.now() < limit);
  throw new Error('Timed out waiting for ' + label);
}

function renderer(socket) {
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
  return { action, run, until, click, select, viewport, capture };
}

async function launch(test) {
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
    page = renderer(socket);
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

async function prepareConversation({ action }, project) {
  await action('auto');
  const complete = await waitFor(async () => {
    const state = await action('init');
    return !state.job && state;
  }, 'six-stage simulation');
  assert.equal(complete.active, project.id);
  assert.equal(Object.keys(complete.project.selected).length, 6, complete.notice?.text);
  const stage = 'writing';
  const sessionId = await action('session', { stage, name: '跨中挠度与峰值复核' });
  for (const [request, summary] of turns) {
    const id = await action('prepareClaude', { stage, request, sessionId });
    await action('importClaude', { id, response: JSON.stringify({ summary }) });
  }
  await action('clearNotice');
  return sessionId;
}

const settings = '[data-do=navigate][data-id=settings]';
const theme = mode => 'label:has(input[name=builtInMode][value=' + mode + '])';
const texture = name => 'label:has(input[name=texture][value=' + name + '])';
const painted = (page, mode, background) => page.until('document.documentElement.dataset.appearance === "' + mode +
  '" && document.documentElement.dataset.texture === "' + background + '"');
const saved = (page, mode, background) => waitFor(async () => {
  const { appearance } = (await page.action('init')).settings;
  return appearance.mode === mode && appearance.texture === background;
}, 'saved ' + mode + ' ' + background);

async function checkAppearance(page) {
  await page.click(settings);
  await page.click(theme('warm'));
  await painted(page, 'warm', 'dots');
  await page.until('getComputedStyle(document.querySelector(".workspace")).backgroundImage.includes("radial-gradient")');
  await page.click('[data-swatch="#266b9f"]');
  await page.until('document.documentElement.dataset.accent === "#266b9f"');
  await page.click('[data-reset-accent]');
  await page.until('document.documentElement.dataset.accent === "#b75c00"');
  await page.click('[data-do=saveTheme]');
  await saved(page, 'warm', 'dots');
  await page.click(texture('solid'));
  await painted(page, 'warm', 'solid');
  await page.until('getComputedStyle(document.querySelector(".workspace")).backgroundImage === "none"');
  await page.click(theme('standard'));
  await page.click('[data-do=cancelTheme]');
  await painted(page, 'warm', 'dots');
  await saved(page, 'warm', 'dots');
  await page.click('[data-do=settingsTab][data-id=models]');
  await page.until('document.querySelector(".provider-grid")');
  await page.click('[data-do=settingsTab][data-id=appearance]');
  await page.until('document.querySelector("#appearance-editor")');
}

async function checkConversation(page, sessionId) {
  const { click, select, run, until, capture } = page;
  await click('[data-do=navigate][data-id=conversation]');
  await select('chatStage', 'writing');
  await select('agent', sessionId);
  await until('document.querySelectorAll(".chat-scroll .chat-user").length === ' + turns.length);
  await until('document.querySelectorAll(".chat-scroll .chat-assistant").length === ' + turns.length);
  const feed = 'document.querySelector(".chat-scroll")';
  await until(feed + '.scrollHeight > ' + feed + '.clientHeight');
  for (const selector of ['math mfrac', 'pre code.language-python', '.message-citation', 'table', 'blockquote', 'strong']) {
    assert.ok(await run(feed + '.querySelector(' + JSON.stringify(selector) + ') !== null'), 'Rendered ' + selector);
  }
  await run(feed + '.scrollTop = 0');
  await until(feed + '.scrollTop === 0');
  assert.ok(await run(feed + '.textContent.includes("32 m 简支梁")'));
  await page.viewport(1440, 1050);
  await capture('02-conversation-start');
  await page.viewport(1440, 960);
  await run(feed + '.querySelector("pre code.language-python").scrollIntoView({ block: "center" })');
  await capture('02-conversation-code');
  await run(feed + '.scrollTop = ' + feed + '.scrollHeight');
  await until(feed + '.scrollTop > 0');
  await capture('03-conversation');
  await run('[...document.querySelectorAll(".chat-receipt summary")].at(-1).click()');
  await until('document.querySelector(".chat-receipt[open]")');
  await run('document.querySelector(".chat-receipt[open]").scrollIntoView({ block: "nearest" })');
  await capture('04-receipt');
  await until('document.querySelector("[data-do=downloadSessionFile]")');
  await click('[data-do=previewSessionFile]');
  await until('document.querySelector("#dialog[open] pre")?.textContent.includes("speed_ratio,DAF,speed_kmh")');
  assert.equal(await run('document.querySelectorAll("#dialog .attachment-grid tbody tr").length'), 12);
  assert.match(await run('document.querySelector("#dialog #modal-title").textContent'), /列车过桥动力系数\.csv/);
  await capture('05-preview');
  await click('#dialog [data-do=closeDialog]');
  await until('!document.querySelector("#dialog[open]")');
  await run('document.querySelector(".chat-receipt[open] summary").click()');
  await page.viewport(950, 680);
  await run(feed + '.scrollTop = ' + feed + '.scrollHeight');
  await until('document.querySelector("#chat-input")?.getBoundingClientRect().bottom <= innerHeight + 1');
  assert.ok(await run('document.documentElement.scrollWidth <= innerWidth + 1'));
  assert.ok(await run('document.querySelector(".chat-composer").getBoundingClientRect().height > 0'));
  await capture('06-narrow');
  await page.viewport(1440, 960);
  await click(settings);
  await click('[data-library=community]');
  await click('button[data-mode$="/dark"]');
  await click(texture('dots'));
  await until('document.documentElement.dataset.scheme === "dark" && document.documentElement.dataset.texture === "dots"');
  await delay(300);
  await capture('07-dark-settings');
  await click('[data-library=builtIn]');
  await click(theme('standard'));
  await click(texture('solid'));
  await click('[data-do=saveTheme]');
  await saved(page, 'standard', 'solid');
  await painted(page, 'standard', 'solid');
  await click('[data-do=navigate][data-id=conversation]');
  await select('chatStage', 'writing');
  await select('agent', sessionId);
  await until(feed + '.textContent.includes("361.44")');
  await capture('07-standard');
  const box = 'document.querySelector("#chat-input")';
  await run(box + '.value = "核对速度比"; ' + box + '.dispatchEvent(new Event("input"))');
  await click(settings);
  await click('[data-do=navigate][data-id=conversation]');
  await until(box + '.value === "核对速度比"');
  await click('.chat-send');
  await until(feed + '.querySelectorAll(".chat-turn").length === ' + (turns.length + 1));
  await until(box + '.value === ""');
  assert.equal(await run(feed + '.querySelector(".chat-turn:last-of-type .chat-user").textContent.trim()'), '核对速度比');
}

try {
  const project = fixture();
  let sessionId;
  await launch(async page => {
    sessionId = await prepareConversation(page, project);
    await checkAppearance(page);
  });
  await launch(async page => {
    await painted(page, 'warm', 'dots');
    await saved(page, 'warm', 'dots');
    await page.click(settings);
    await page.until('document.querySelector("#appearance-editor input[value=warm]").checked');
    await delay(350);
    await page.capture('01-warm-settings');
    const { project: restored } = await page.action('init');
    assert.equal(restored.id, project.id);
    assert.equal(restored.datasets[0].digest, project.datasets[0].digest);
    assert.deepEqual(restored.sessions.find(s => s.id === sessionId).messages.map(m => [m.request, m.response]), turns);
    await checkConversation(page, sessionId);
  });
  console.log(JSON.stringify({ project: project.name, messages: 2 * turns.length, gallery, screenshots }));
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
