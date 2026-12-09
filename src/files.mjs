import fs from 'node:fs';
import path from 'node:path';
import { clean, hash, newId, now, newProject, profileCsv, pythonScript, selectedArtifact } from './domain.mjs';
import { sectionNames, sourceNames } from './flow.mjs';
import { calculateColumn } from './csv-calculation.mjs';
import { comparePairedColumns } from './group-comparison.mjs';
import { activeEvidenceDecision, activeReviewDecision, usableEvidence } from './research-decisions.mjs';

export function fileBytes(file, limit) {
  if (!fs.statSync(file).isFile() || fs.statSync(file).size > limit) throw new Error('该文件类型或大小超出当前支持范围。');
  return fs.readFileSync(file);
}

export function datasetFromBytes(store, name, buffer, kind, description, parameters = null) {
  if (!Object.hasOwn(sourceNames, kind)) throw new Error('请选择数据来源。');
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  const profile = profileCsv(raw);
  return { id: newId('csv'), digest: store.putBlob(buffer), name, kind, description, parameters, ...profile, at: now() };
}

export function verifyCalculation(input, dataset) {
  const recipe = dataset.calculation;
  if (!recipe || hash(input) !== recipe.inputDigest) throw new Error('计算输入版本与记录不一致。');
  const result = calculateColumn(input.toString('utf8'), recipe);
  if (hash(result.csv) !== dataset.digest || result.valid !== recipe.valid || result.missing !== recipe.missing) {
    throw new Error('公式复算与已登记的输出不一致。');
  }
  return result.valid;
}

export function beamSimulation(store, values) {
  const L = Number(values.length), E = Number(values.elasticGpa), I = Number(values.inertia), q = Number(values.load);
  if (![L, E, I, q].every(item => Number.isFinite(item) && item > 0)) throw new Error('跨度、弹性模量、惯性矩与均布荷载均需为正数。');
  const rows = ['position_m,deflection_mm'];
  for (let i = 0; i <= 30; i++) {
    const x = L * i / 30;
    const y = (q * x * (L ** 3 - 2 * L * x ** 2 + x ** 3) / (24 * E * 1e9 * I)) * 1000;
    if (!Number.isFinite(y)) throw new Error('参数超出教学求解器计算范围。');
    rows.push(x.toPrecision(10) + ',' + y.toPrecision(10));
  }
  return datasetFromBytes(store, '简支梁均布荷载.csv', Buffer.from(rows.join('\n') + '\n'), 'simulation',
    'Euler–Bernoulli 简支梁教学模型 · 常截面 · 线弹性 · 均布荷载', { L, E_GPa: E, I_m4: I, q_N_per_m: q, solver: '闭式解 v1' });
}

export function demoProject(store) {
  const project = newProject({
    name: '桥梁监测 · 温度修正', route: 'A', demo: true, actor: '演示研究者',
    question: '温度修正能否降低同一工况的桥面挠度预测误差？',
    hypothesis: '在独立检验工况上，修正后的平均绝对误差低于基线。若没有下降，则此论断在该工况下不成立。',
    scope: '只比较同一采样定义下的成对挠度数据与固定基线，先验证工作流的可复跑性。',
  });
  project.topicNote = '本项目使用软件内置的教学合成记录。对真实研究应补充现场校准、独立工况及原文证据。';
  project.evidence.push({ id: 'ev-demo-protocol', title: 'SciFlow 教学记录 · 比较方案', relation: '方法',
    locator: '样例说明 §2', excerpt: '按同一温度工况对齐基线预测与修正预测。两类误差采用同一传感器参照与毫米单位。',
    doi: '', url: '', at: now() });
  project.methods.push(
    { id: 'method-pair', title: '按工况配对', input: '温度与挠度观测', inputUnit: '°C / mm', output: '误差配对表',
      outputUnit: 'mm', conditions: '温度工况与时间窗口一一对应，剔除基准缺失记录。', source: 'ev-demo-protocol' },
    { id: 'method-error', title: '评估预测绝对误差', input: '误差配对表', inputUnit: 'mm', output: '两组平均绝对误差',
      outputUnit: 'mm', conditions: '先固定基线、配对键和留出工况，再查看指标。', source: 'ev-demo-protocol' },
  );
  const rows = ['temperature_c,baseline_error_mm,corrected_error_mm'];
  for (let i = 0; i < 21; i++) {
    const base = 3.25 + i * 0.215 + Math.sin(i * 0.58) * 0.85;
    const corrected = 2.08 + i * 0.065 + Math.sin(i * 0.63) * 0.4;
    rows.push([9 + i, base.toFixed(3), corrected.toFixed(3)].join(','));
  }
  const data = datasetFromBytes(store, '桥梁合成监测.csv', Buffer.from(rows.join('\n') + '\n'), 'teaching',
    '21 个教学温度工况，基线与修正误差均为合成数值。');
  project.datasets.push(data);
  project.plot = { dataId: data.id, x: 'temperature_c', y: 'corrected_error_mm', mark: 'line', xUnit: '°C', yUnit: 'mm' };
  project.journal = '组会示例格式';
  project.journalGuide = '四节内部研究稿。结果写明数据来源，证据保留定位和版本。';
  return project;
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function manuscript(project) {
  const sections = project.draft?.sections ?? [];
  const heading = project.question || project.name;
  const refs = usableEvidence(project).map(item =>
    `- [${item.id}] ${item.title} · ${item.locator}${item.doi ? ' · DOI ' + item.doi : ''}${item.url ? ' · ' + item.url : ''}`);
  const md = ['# ' + heading, '候选稿 ' + (project.draft?.id ?? '') + ' · ' + (project.journal || '期刊待定'),
    ...sections.flatMap(item => ['## ' + sectionNames[item.key], item.text, item.refs.map(id => '[' + id + ']').join(' ')]),
    '## 证据索引', ...refs].join('\n\n');
  const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' + esc(heading) +
    '</title><style>body{max-width:850px;margin:48px auto;padding:0 24px;font:16px/1.75 system-ui;color:#162a2c}p{white-space:pre-wrap}img{max-width:100%}</style>' +
    '<h1>' + esc(heading) + '</h1><p>' + esc('候选稿 · ' + (project.journal || '期刊待定')) + '</p>' +
    sections.map(item => '<h2>' + esc(sectionNames[item.key]) + '</h2><p>' + esc(item.text) + '</p><small>' +
      esc(item.refs.join(' · ')) + '</small>').join('') +
    '<h2>证据索引</h2>' + refs.map(ref => '<p>' + esc(ref) + '</p>').join('') + '</html>';
  return { md, html };
}

export function exportProject(store, project, directory, image) {
  if (!project.selected.archive || !project.draft) throw new Error('先运行到归档阶段，再导出研究包。');
  const evidenceDecision = project.guidedReview ? activeEvidenceDecision(project) : null;
  const reviewDecision = project.guidedReview ? activeReviewDecision(project) : null;
  if (project.guidedReview && (!evidenceDecision || !reviewDecision?.approved)) {
    throw new Error('当前归档须关联已确认的证据和通过的内审决定。');
  }
  const figure = selectedArtifact(project, 'figure');
  const tag = project.name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '').replace(/[. ]+$/, '').slice(0, 40) || '研究';
  const name = 'SciFlow-' + tag + '-' + now().slice(0, 10) + '-' + newId('包').slice(-8);
  const target = path.join(directory, name);
  const temp = target + '.partial';
  const manifest = [];
  fs.mkdirSync(temp);
  const put = (relative, data) => {
    const file = path.join(temp, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    manifest.push({ path: relative, sha256: hash(data), bytes: Buffer.byteLength(data) });
  };
  const docs = manuscript(project);
  put('稿件.md', docs.md);
  put('稿件.html', docs.html);
  put('研究记录.json', JSON.stringify(project, null, 2));
  if (project.claims?.length) put('claims.json', JSON.stringify({ schema: 1, claims: project.claims }, null, 2));
  if (project.guidedReview) {
    put('证据筛选.json', JSON.stringify(evidenceDecision, null, 2));
    put('内审判断.json', JSON.stringify({ active: reviewDecision, history: project.reviewDecisions }, null, 2));
  }
  for (const data of project.datasets) put('data/' + data.id + '.csv', store.getBlob(data.digest));
  for (const evidence of project.evidence.filter(item => item.attachment)) {
    put('evidence/' + evidence.id + evidence.attachment.extension, store.getBlob(evidence.attachment.digest));
  }
  if (figure?.body.figure) {
    put('绘图.py', pythonScript(figure.body.figure, figure.body.figure.dataId + '.csv'));
    if (figure.body.figure.comparison) {
      put('分组比较.json', JSON.stringify(comparisonRecord(figure.body.figure), null, 2));
    }
    if (image?.artifactId === figure.id && /^data:image\/png;base64,[\w+/=]+$/.test(image.png) && image.png.length < 10 * 1024 * 1024) {
      put('图件.png', Buffer.from(image.png.split(',')[1], 'base64'));
    }
  }
  put('阅读说明.md', ['# SciFlow 研究包', project.name, '状态：' + project.submission.status,
    '打开稿件.html 快速阅读，编辑稿件.md 或在 SciFlow 工作区继续修订。',
    '图件读取清单中的对应 CSV。安装 Python 和 Matplotlib 后运行 python 绘图.py 可复绘。',
    '计算派生的数据在研究记录中保留表达式、单位、证据 ID 和原始输入哈希。SciFlow 校验研究包时会用包内输入复算派生列。',
    ...(project.guidedReview ? ['证据筛选和内审判断对应封存时的稿件、图件和研究者确认。若包含分组比较，校验会同时复算包内的配对 CSV。'] : []),
    '研究记录含数据类型、方法、意见、会话版本与交接记录。教学使用的数据和仿真记录保持原标签。'].join('\n\n'));
  fs.writeFileSync(path.join(temp, 'manifest.json'), JSON.stringify({ schema: 1, createdAt: now(), files: manifest }, null, 2));
  verifyBundle(temp);
  fs.renameSync(temp, target);
  return target;
}

function comparisonRecord(figure) {
  const { comparison, dataId, dataHash, x, y, xUnit, yUnit } = figure;
  return { comparison, dataId, dataHash, x, y, xUnit, yUnit };
}

export function verifyBundle(directory) {
  const manifest = JSON.parse(fileBytes(path.join(directory, 'manifest.json'), 2 * 1024 * 1024).toString('utf8'));
  if (manifest.schema !== 1 || !Array.isArray(manifest.files) || !manifest.files.length) throw new Error('研究包清单无效。');
  const canonicalRoot = fs.realpathSync(directory) + path.sep;
  const files = new Map();
  for (const item of manifest.files) {
    if (files.has(item.path)) throw new Error('清单包含重复的文件路径。');
    const absolute = path.resolve(directory, String(item.path));
    if (!absolute.startsWith(path.resolve(directory) + path.sep)) throw new Error('清单路径无效。');
    if (!fs.existsSync(absolute)) throw new Error('研究包缺少文件：' + clean(item.path, 200));
    if (!fs.realpathSync(absolute).startsWith(canonicalRoot)) throw new Error('清单路径无效。');
    const bytes = fileBytes(absolute, 64 * 1024 * 1024);
    if (bytes.length !== item.bytes || hash(bytes) !== item.sha256) throw new Error('校验失败：' + clean(item.path, 200));
    files.set(item.path, absolute);
  }
  const record = files.get('研究记录.json');
  const json = name => files.has(name) ? JSON.parse(fs.readFileSync(files.get(name), 'utf8')) : null;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (record) {
    const project = json('研究记录.json');
    if (project.guidedReview) {
      const evidence = activeEvidenceDecision(project);
      const review = activeReviewDecision(project);
      if (!evidence || !review?.approved || !same(evidence, json('证据筛选.json')) ||
          !same({ active: review, history: project.reviewDecisions }, json('内审判断.json'))) {
        throw new Error('证据取舍或内审判断与归档版本不一致。');
      }
      const docs = manuscript(project);
      if (hash(docs.md) !== manifest.files.find(item => item.path === '稿件.md')?.sha256 ||
          hash(docs.html) !== manifest.files.find(item => item.path === '稿件.html')?.sha256) {
        throw new Error('归档稿件与内审采用的版本不一致。');
      }
    }
    const figure = selectedArtifact(project, 'figure')?.body?.figure;
    if (figure?.comparison && !same(comparisonRecord(figure), json('分组比较.json'))) {
      throw new Error('分组比较与已采用的图件不一致。');
    }
    for (const dataset of project.datasets.filter(item => item.calculation)) {
      const input = files.get('data/' + dataset.calculation.inputId + '.csv');
      const result = files.get('data/' + dataset.id + '.csv');
      if (!input || !result || hash(fs.readFileSync(result)) !== dataset.digest) throw new Error('派生数据缺少已登记的输入或输出。');
      verifyCalculation(fs.readFileSync(input), dataset);
    }
  }
  const grouped = files.get('分组比较.json');
  if (grouped) {
    const summary = json('分组比较.json');
    const input = files.get('data/' + summary.dataId + '.csv');
    if (!input) throw new Error('分组比较缺少对应的源数据。');
    const bytes = fs.readFileSync(input);
    const computed = comparePairedColumns(bytes.toString('utf8'), summary);
    if (hash(bytes) !== summary.dataHash || !same(computed, summary.comparison)) {
      throw new Error('分组比较与导出记录不一致。');
    }
  }
  return manifest.files.length;
}
