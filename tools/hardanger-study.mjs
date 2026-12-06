import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Store } from '../src/store.mjs';
import { newProject } from '../src/domain.mjs';
import { datasetFromBytes, exportProject, verifyBundle } from '../src/files.mjs';

const [program, csvPath, output, mode, baselineSource] = process.argv.slice(2);
if (!output || !['baseline', 'guided'].includes(mode) || (!baselineSource && mode === 'baseline')) {
  throw new Error('Usage: node tools/hardanger-study.mjs <packaged-exe> <prepared-csv> <output-directory> baseline|guided [v0.2.0-checkout]');
}
const guided = mode === 'guided';
const exportArchive = guided ? exportProject : (await import(pathToFileURL(path.resolve(baselineSource, 'src/files.mjs')))).exportProject;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-hardanger-' + mode + '-'));
const dest = path.resolve(output);
fs.mkdirSync(dest, { recursive: true });
const bytes = fs.readFileSync(csvPath);
const digest = createHash('sha256').update(bytes).digest('hex');
assert.equal(digest, '9119c2e3f94b40f6fcc0c720e3c3267053449306d52e1b591407551a04d4a40a');
const store = new Store(path.join(root, 'research'));
const test = newProject({
  name: 'Hardanger Bridge · 风暴 Ole',
  actor: '研究者角色 · 案例复核',
  question: '同一场风暴中，跨中较高风速组的低频竖向加速度 RMS 中位数是否高于较低风速组？',
  hypothesis: '三分位高组与低组的 RMS 中位数之比大于 1。任一组少于 5 个有效窗时证据不足。',
  scope: '风暴 Ole，A6 与 H5W，同步十分钟窗。仅考察档案 2 Hz 调整数据的低频振动。',
  guided: guided ? 'on' : '',
});
const data = datasetFromBytes(store, 'hardanger-ole-windows.csv', bytes, 'field',
  'NTNU Hardanger Bridge 开放实测 10 分钟窗，数据集 DOI 10.21400/5ng8980s，CC BY 4.0。保留质量排除行。');
test.datasets.push(data);
store.update(state => { state.projects.push(test); state.active = test.id; });

const child = spawn(path.resolve(program), ['--remote-debugging-port=0', '--disable-renderer-backgrounding'], {
  env: { ...process.env, SCIFLOW_WORKSPACE_DIR: root }, windowsHide: true,
  stdio: ['ignore', 'ignore', 'pipe'],
});
let stderr = '';
let socket;
child.stderr.setEncoding('utf8');
child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
let launchError;
child.on('error', error => { launchError = error; });

async function until(label, read, timeout = 40000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (launchError) throw launchError;
    if (child.exitCode !== null) throw new Error('Desktop stopped before ' + label + ': ' + stderr);
    const value = await read();
    if (value) return value;
    await delay(140);
  }
  throw new Error('Timed out: ' + label);
}

try {
  const endpoint = await until('desktop debug port', async () => {
    const port = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
    if (!port) return;
    try {
      const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1500) })).json();
      return tabs.find(tab => tab.url === 'sciflow://workspace/ui/index.html')?.webSocketDebuggerUrl;
    } catch { return null; }
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  function cdp(method, params = {}) {
    const request = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.removeEventListener('message', onMessage);
        reject(new Error('Desktop timed out in ' + method));
      }, 10000);
      function onMessage(event) {
        const message = JSON.parse(event.data);
        if (message.id !== request) return;
        clearTimeout(timer);
        socket.removeEventListener('message', onMessage);
        if (message.error || message.result.exceptionDetails) reject(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
        else resolve(message.result);
      }
      socket.addEventListener('message', onMessage);
      socket.send(JSON.stringify({ id: request, method, params }));
    });
  }
  const evaluate = async expression => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  const invoke = (action, form = {}) => evaluate('window.sciflow.action(' + JSON.stringify(action) + ',' + JSON.stringify(form) + ')');
  const ok = async (action, form) => {
    const response = await invoke(action, form);
    assert.ok(response.ok, action + ': ' + response.error);
    return response.value;
  };
  const state = () => ok('init');
  const idle = () => until('stage completed', async () => { const s = await state(); return !s.job && s; });
  const getArtifact = (project, stage) => project.artifacts.find(value => value.id === project.selected[stage]);
  const save = (name, value) => fs.writeFileSync(path.join(dest, name), JSON.stringify(value, null, 2) + '\n');
  async function navigate(screen) {
    const nav = '[data-do="navigate"][data-id="' + screen + '"]';
    await evaluate('document.querySelector(' + JSON.stringify(nav) + ').click()');
  }
  async function submitDialog(action, values) {
    await evaluate('document.querySelector(\'[data-do="' + action + '"]\').click()');
    await until('form ' + action, () => evaluate('Boolean(document.querySelector("dialog[open] form"))'));
    await evaluate('(' + (formValues => {
      const form = document.querySelector('dialog[open] form');
      for (const [name, value] of Object.entries(formValues)) {
        const field = form.elements.namedItem(name);
        if (!field) throw new Error('Missing field ' + name);
        if (field.type === 'checkbox') field.checked = value === 'on';
        else field.value = value;
      }
      form.requestSubmit();
    }).toString() + ')(' + JSON.stringify(values) + ')');
    await until('saved ' + action, () => evaluate('(() => { const dialog = document.querySelector("dialog[open]"); ' +
      'const error = dialog?.querySelector(".form-error")?.textContent; if (error) throw new Error(error); return !dialog; })()'));
  }
  async function screenshot(screen, selector, name) {
    await navigate(screen);
    await until('screen ' + screen, () => evaluate('Boolean(document.querySelector(' + JSON.stringify(selector) + '))'));
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"nearest"})');
    await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))');
    const image = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(dest, name + '.png'), Buffer.from(image.data, 'base64'));
  }
  await until('renderer API', () => evaluate('Boolean(window.sciflow && document.querySelector("main h1"))'));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const dataDoi = '10.1061/(asce)st.1943-541x.0002997';
  const relatedDoi = '10.1016/j.engstruct.2017.05.070';
  await ok('searchPlan', {
    queries: 'Data Set from Long-Term Wind and Acceleration Monitoring of the Hardanger Bridge\n' +
      'Long-term monitoring of wind field characteristics and dynamic response of a long-span suspension bridge in complex terrain',
    titleFocus: guided ? 'Hardanger Bridge' : '', from: 2014, to: 2026, rounds: 2, perRound: 8, online: 'on',
  });
  await ok(guided ? 'auto' : 'search');
  const retrieved = await idle();
  assert.equal(retrieved.project.searches.length, 2, retrieved.notice?.text);
  const paper = retrieved.project.papers.find(item => item.doi.toLowerCase() === dataDoi);
  const related = retrieved.project.papers.find(item => item.doi.toLowerCase() === relatedDoi);
  assert.ok(paper, 'The data paper must be returned by Crossref');
  if (guided) assert.ok(related, 'The related Hardanger Bridge field study must be returned');
  if (guided) assert.match(retrieved.notice?.text ?? '', /文献取舍/);
  await ok('screen', { id: paper.id, status: '纳入', reason: '同一桥梁数据论文，表 1 与 §3.2 给出测点和数据质量定义。' });
  await ok('evidence', {
    paperId: paper.id, title: paper.title, doi: paper.doi, url: paper.url,
    locator: 'Table 1 · A6 / H5W；§3.2 Adjusted Data', relation: '方法',
    excerpt: 'three different versions are created for each recording with different sampling rates (2 Hz, 10 Hz and 200 Hz)',
  });
  const methodEvidence = (await state()).project.evidence[0];
  if (related) {
    await ok('screen', { id: related.id, status: '纳入', reason: '同桥多工况监测用于解释变量和场地差异。当前仍只检验 Ole 单场记录。' });
    await ok('evidence', {
      paperId: related.id, title: related.title, doi: related.doi, url: related.url,
      locator: 'Abstract · wind-loading and response processes', relation: '背景',
      excerpt: 'Long-term monitoring data of wind velocities and accelerations on the Hardanger Bridge',
    });
  }
  const deferred = retrieved.project.papers.find(item => ![paper.id, related?.id].includes(item.id));
  if (deferred && guided) await ok('screen', {
    id: deferred.id, status: '暂缓', reason: '只有书目资料。此轮只归档已定位的同桥原文，保留该条供后续全文复查。',
  });
  const offScope = retrieved.project.papers.find(item => /cable well|cable stayed|railway|suspension pipeline|turbine|floating bridge|roof/i.test(item.title) &&
    !/hardanger/i.test(item.title));
  if (offScope && guided) await ok('screen', {
    id: offScope.id, status: '排除', reason: '题名指向其他对象，超出 Hardanger Bridge 实测数据范围。',
  });
  const scope = '仅限风暴 Ole 的触发记录、跨中 A6 与 H5W 和 2 Hz 调整信号。分组差异为描述性结果。风速触发影响代表性，插补、交通和相邻窗时序相关可影响差异，结论只适用于本案例留用的窗。';
  if (guided) {
    assert.equal((await invoke('confirmEvidence', { criteria: '同桥实测', coverage: scope })).ok, false);
    await navigate('topic');
    await submitDialog('confirmEvidence', {
      criteria: '同桥实测且有可定位原文。与桥梁或观测变量范围不符的候选排除。仅有书目信息且相关性待核的留到下一轮。',
      coverage: scope, deferPending: 'on',
    });
    await idle();
    await screenshot('topic', '.evidence-screening', 'evidence-screening');
  }
  await ok('method', {
    title: '同步窗内风速与振动的分组比较', input: 'A6 平均 U', inputUnit: 'm/s', output: 'H5W 去均值 RMS',
    outputUnit: 'm/s²', conditions: '同一风暴，2 Hz。十分钟窗和质量筛除见来源清单。', source: methodEvidence.id,
  });
  await ok('freeze', { plan: '同场风暴 Ole 的 A6 与 H5W 以 2 Hz 对齐。每份 31 分钟记录取 3 个 10 分钟窗。要求配对有限值≥95%，H5W 竖向 z 去均值并以 9.80665 m/s² 每 g 转换。只用有效配对，按风速三分位分高低组，各组至少 5 个有效窗。四分位切分时各组至少 4 个窗。对比 RMS 中位数和四分位区间。高低组中位数之比≤1 时本例方向性论断不成立。' });
  await ok('journal', { journal: 'SciFlow · 单事件观测研究稿', journalGuide: '报告来源、时间窗、选择规则、数量统计与不能外推的边界。' });
  const plot = { dataId: data.id, x: 'mean_u_mps', xUnit: 'm/s', y: 'rms_z_mps2', yUnit: 'm/s²', mark: 'scatter' };
  await ok(guided ? 'compare' : 'plot', guided ? { ...plot, minGroup: '5' } : plot);
  await ok('auto');
  const completed = await idle();
  assert.ok(completed.project.selected.review, completed.notice?.text);
  assert.equal(Boolean(completed.project.selected.archive), !guided);
  const figureOutput = getArtifact(completed.project, 'figure');
  const figure = figureOutput.body.figure;
  const originalDraft = completed.project.draft;
  const edit = revision => Object.fromEntries(revision.sections.flatMap(section =>
    [[section.key, section.text], [section.key + 'Refs', section.refs.join(', ')]]));
  assert.equal(figure.count, 15);
  assert.equal(figure.missing, 3);
  if (guided) {
    const grouped = figure.comparison;
    assert.equal(grouped.primary.low.count, 5);
    assert.equal(grouped.primary.high.count, 5);
    assert.ok(grouped.primary.ready && grouped.sensitivity.ready);
    const firstReview = getArtifact(completed.project, 'review');
    const wrong = edit(originalDraft);
    wrong.results = wrong.results.replace(/高低组中位数之比为 [\d.]+。/, '高低组中位数之比为 9.99。');
    assert.notEqual(wrong.results, edit(originalDraft).results);
    await ok('draft', wrong);
    await ok('auto');
    const defective = await idle();
    const checked = getArtifact(defective.project, 'review');
    assert.ok(checked.body.issues.some(issue => issue.severity === '冲突' && issue.section === 'results'));
    assert.equal((await invoke('reviewDecision', { reviewId: firstReview.id, decision: 'approve', checked: 'on', reason: scope })).ok, false);
    assert.equal((await invoke('reviewDecision', { reviewId: checked.id, decision: 'approve', checked: 'on', reason: scope })).ok, false);
    await screenshot('review', '.record', 'review-rejected-result');
    save('injected-error-check.json', { issues: checked.body.issues, archive: Boolean(defective.project.selected.archive) });
    await submitDialog('reviewDecision', { decision: 'revise', reason: '复核发现草稿中的倍率与分组计算不同，恢复经核验的结果。' });
    await ok('draft', edit(originalDraft));
    await ok('auto');
    const revised = await idle();
    const review = getArtifact(revised.project, 'review');
    assert.equal((await invoke('reviewDecision', { reviewId: review.id, decision: 'approve', reason: scope })).ok, false);
    await navigate('review');
    await submitDialog('reviewDecision', { decision: 'approve', checked: 'on',
      reason: '对照了原始公开记录的测点、配对筛除和组中位数，复算后恢复正确倍率。' + scope });
    await idle();
    await screenshot('review', '.review-judgment', 'review-approved');
  }
  const final = await state();
  assert.equal(Object.keys(final.project.selected).length, 6);
  await screenshot('figure', '#chart', 'study-figure');
  const image = await evaluate('document.querySelector("#chart").toDataURL("image/png")');
  const packagePath = exportArchive(new Store(path.join(root, 'research')), final.project, dest, { artifactId: figureOutput.id, png: image });
  const verified = verifyBundle(packagePath);
  const review = getArtifact(final.project, 'review');
  save('run.json', {
    version: final.version, mode, inputSha256: digest, stages: Object.keys(final.project.selected),
    searches: final.project.searches, candidateCount: final.project.papers.length, adopted: final.project.selected,
    literature: final.project.papers.map(({ title, doi, titleMatch, status, reason }) => ({ title, doi, titleMatch, status, reason })),
    figure: { count: figure.count, missing: figure.missing, mean: figure.mean, comparison: figure.comparison },
    reviewIssues: review.body.issues, evidenceDecision: final.checks?.evidence?.id, reviewDecision: final.checks?.review?.id,
    verifiedFiles: verified, exportFolder: path.basename(packagePath),
  });
  if (!guided) {
    const wrong = edit(originalDraft);
    wrong.results += '\n高低组中位数之比为 9.99。';
    await ok('draft', wrong);
    await ok('auto');
    const injected = await idle();
    save('injected-error-check.json', { issues: getArtifact(injected.project, 'review').body.issues,
      archive: Boolean(injected.project.selected.archive) });
  }
  console.log(JSON.stringify({ version: final.version, mode, searchRounds: final.project.searches.length,
    candidates: final.project.papers.length, stages: Object.keys(final.project.selected).length,
    verifiedFiles: verified, packagePath }));
} finally {
  socket?.close();
  child.kill();
}
