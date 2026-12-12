import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { newProject, hash } from '../src/domain.mjs';
import { datasetFromBytes, exportProject, verifyBundle } from '../src/files.mjs';
import { Store } from '../src/store.mjs';
import { evidenceCard } from '../src/research.mjs';

const rawWind = Buffer.from([
  'wind_speed_m_s,air_density_kg_m3', '10,1.225', '20,1.225', '30,1.225', '',
].join('\r\n'), 'utf8');
const inputHash = '422c4452deef29ba56d8f7cf06016be999856f104c5d3b01afa58ffaa5da60ac';

export function prepareGallery(root) {
  assert.equal(hash(rawWind), inputHash, 'Use the same bytes as the Windows v0.1.0 Computer Use test');
  const store = new Store(path.join(root, 'research'));
  const project = newProject({
    name: '风速与动压关系', route: 'A', actor: '演示研究者',
    question: '空气密度固定为 1.225 kg/m³ 时，10、20、30 m/s 的动压各是多少？风速翻倍时动压变为几倍？',
    scope: '计算三个设定工况并制作图表，注明公式出处和单位。恒定密度，仅讨论速度与动压的关系。',
    hypothesis: '恒定空气密度下，动压与风速平方成正比。',
  });
  project.evidence.push(evidenceCard({
    title: 'NASA Glenn Research Center · Dynamic Pressure',
    locator: '常密度伯努利推导，动压定义式',
    url: 'https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/dynamic-pressure-2/',
    excerpt: 'q = ½ ρ u²',
    relation: '方法',
  }));
  project.datasets.push(datasetFromBytes(store, 'wind-input.csv', rawWind, 'teaching',
    '人工设定的三组风速与固定密度。原始文件仅含输入变量。'));
  store.update(state => state.projects.push(project));
  return project;
}

export async function captureScreen({ command, evaluate }, directory, name) {
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 235, y: 40, button: 'none' });
  await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))');
  const { data } = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, name + '.png'), Buffer.from(data, 'base64'));
}

export async function checkGallery({ command, evaluate, invoke, waitFor }, root, directory, fixture) {
  const capture = name => captureScreen({ command, evaluate }, directory, name);
  const state = async () => (await invoke('init')).value;
  const action = async (name, value) => {
    const response = await invoke(name, value);
    assert.ok(response.ok, response.error ?? name);
    return response.value;
  };
  const click = async (name, id = '') => {
    const selector = '[data-do="' + name + '"]' + (id ? '[data-id="' + id + '"]' : '');
    assert.ok(await evaluate('(element => { if (!element || element.disabled) return false; element.click(); return true; })' +
      '(document.querySelector(' + JSON.stringify(selector) + '))'), 'Click ' + selector);
  };
  const go = async (page, title) => {
    await click('navigate', page);
    await waitFor(() => evaluate('document.querySelector("main h1")?.textContent === ' + JSON.stringify(title)));
  };
  const fill = async (heading, fields) => {
    await waitFor(() => evaluate('document.querySelector("dialog[open] #modal-title")?.textContent === ' + JSON.stringify(heading)));
    const ok = await evaluate('((values) => { const form = document.querySelector("dialog form"); ' +
      'for (const [key, value] of Object.entries(values)) form.elements.namedItem(key).value = value; ' +
      'if (!form.reportValidity()) return false; form.requestSubmit(); return true; })(' + JSON.stringify(fields) + ')');
    assert.ok(ok, 'Submitted ' + heading);
    await waitFor(() => evaluate('!document.querySelector("dialog")?.open'));
  };
  assert.ok(await evaluate('Array.from(document.fonts).some(face => face.status === "loaded" && face.family.includes("HarmonyOS Sans SC Black"))'),
    'HarmonyOS Sans SC Black is loaded in the packaged renderer');
  await evaluate('((select, id) => { select.value = id; select.dispatchEvent(new Event("change", { bubbles: true })); })' +
    '(document.querySelector("#project-choice"), ' + JSON.stringify(fixture.id) + ')');
  await waitFor(async () => (await state()).active === fixture.id);
  await go('method', '方法与实验');
  await click('methodEdit');
  await fill('新建方法卡', {
    title: '固定密度的动压计算', input: '风速', inputUnit: 'm/s', output: '动压', outputUnit: 'Pa',
    conditions: '恒定空气密度，按动压定义计算。', source: fixture.evidence[0].id,
  });
  await click('freeze');
  await fill('冻结验证方案', { plan: '固定密度，改变三个风速工况。比较 q/V²，并核对 20 和 10 m/s 的动压比。' });
  assert.equal((await state()).project.methods.length, 1, 'A standalone method can freeze a protocol');

  await click('auto');
  await waitFor(async () => {
    const s = await state();
    return !s.job && s.project.selected.method && s.notice?.text.includes('明确选择研究结果列');
  });
  assert.equal((await state()).project.selected.figure, undefined, 'Raw columns must not be auto-adopted as results');

  await go('figure', '分析与出图');
  await click('derive');
  await waitFor(() => evaluate('document.querySelector("dialog")?.open'));
  await capture('11-formula');
  await fill('逐行计算结果列', {
    dataId: fixture.datasets[0].id, formula: '0.5 * [air_density_kg_m3] * [wind_speed_m_s]^2',
    column: 'dynamic_pressure_pa', unit: 'Pa', x: 'wind_speed_m_s', xUnit: 'm/s',
    evidenceId: fixture.evidence[0].id, assumptions: '恒定空气密度。理论计算用于这三个工况。输入为教学设定。',
  });
  await click('auto');
  const completed = await waitFor(async () => {
    const s = await state();
    return !s.job && Object.keys(s.project.selected).length === 6 && s;
  });
  const project = completed.project;
  const selectedFigure = project.artifacts.find(artifact => artifact.id === project.selected.figure);
  const figure = selectedFigure.body.figure;
  assert.equal(figure.calculation.inputDigest, inputHash);
  assert.deepEqual(figure.points.map(point => point.x), [10, 20, 30]);
  const valuesPa = [61.25, 245, 551.25];
  figure.points.forEach((point, index) => assert.ok(Math.abs(point.y - valuesPa[index]) < 1e-10));
  assert.equal(figure.yUnit, 'Pa');
  assert.equal(figure.xUnit, 'm/s');
  const results = project.draft.sections.find(section => section.key === 'results');
  assert.match(results.text, /61\.25 Pa.*245 Pa.*551\.25 Pa/);
  assert.match(results.text, /纵值之比为 4/);
  assert.ok(results.refs.includes(selectedFigure.id));
  assert.ok(project.draft.sections.find(section => section.key === 'methods').refs.includes(fixture.evidence[0].id));
  assert.equal(await action('checkCalculation', { id: figure.dataId }), 3);
  await action('clearNotice');

  const screens = [
    ['overview', '风速与动压关系', '02-overview'],
    ['topic', '选题与证据', '03-topic'],
    ['method', '方法与实验', '04-method'],
    ['figure', '分析与出图', '05-analysis'],
    ['writing', '证据化写作', '07-writing'],
    ['review', '内审与修订', '08-review'],
    ['archive', '返修与归档', '09-archive'],
    ['modules', '模块库', '10-modules'],
    ['settings', '设置', '12-models'],
  ];
  let image;
  for (const [page, title, name] of screens) {
    await go(page, title);
    if (page === 'settings') {
      await capture('11-appearance');
      await click('settingsTab', 'models');
      await waitFor(() => evaluate('Boolean(document.querySelector(".provider-grid"))'));
    }
    await capture(name);
    if (page === 'figure') {
      image = await evaluate('document.querySelector("#chart").toDataURL("image/png")');
      await evaluate('document.querySelector(".card:has(#chart)").scrollIntoView({ block: "start" })');
      await capture('06-analysis-chart');
    }
  }

  const store = new Store(path.join(root, 'research'));
  const exportDir = exportProject(store, store.active, root, { artifactId: selectedFigure.id, png: image });
  const fileCount = verifyBundle(exportDir);
  assert.ok(fs.existsSync(path.join(exportDir, '图件.png')));
  assert.deepEqual(fs.readFileSync(path.join(exportDir, 'data', fixture.datasets[0].id + '.csv')), rawWind);
  assert.match(fs.readFileSync(path.join(exportDir, '稿件.md'), 'utf8'), /第二个工况与第一个工况的纵值之比为 4/);
  console.log(JSON.stringify({ stages: Object.keys(project.selected), valuesPa,
    ratio: 4, filesVerified: fileCount, inputHash, screenshotCount: screens.length + 4, exportDir }));
}
