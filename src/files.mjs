import fs from 'node:fs';
import path from 'node:path';
import { clean, hash, newId, now, newProject, profileCsv, pythonScript, selectedArtifact } from './domain.mjs';
import { sectionNames, sourceNames } from './flow.mjs';
import { calculateColumn } from './csv-calculation.mjs';
import { comparePairedColumns } from './group-comparison.mjs';
import { activeEvidenceDecision, activeReviewDecision, usableEvidence } from './research-decisions.mjs';
import { matchesLocation } from './reading.mjs';
import { archiveSnapshot, stateMarkdown } from './handoff.mjs';
import { exhibitArtifacts, citedSections, verifyDraftSnapshot } from './publication-links.mjs';
import { linkedPassages } from './clips.mjs';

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
  project.plot = { dataId: data.id, x: 'temperature_c', y: 'corrected_error_mm', compareY: 'baseline_error_mm',
    mark: 'bar', xUnit: '°C', yUnit: 'mm' };
  project.journal = '组会示例格式';
  project.journalGuide = '四节内部研究稿。结果写明数据来源，证据保留定位和版本。';
  return project;
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function manuscriptDetails(draft) {
  const fields = pairs => ({
    md: pairs.filter(([, value]) => value).flatMap(([name, value]) => ['## ' + name, mdText(value)]),
    html: pairs.filter(([, value]) => value).map(([name, value]) =>
      '<h2>' + name + '</h2><p>' + esc(value) + '</p>'),
  });
  return { lead: fields([['摘要', draft?.abstract], ['关键词', draft?.keywords]]),
    end: fields([['结论', draft?.conclusion]]) };
}

function manuscript(project) {
  const sections = project.draft?.sections ?? [];
  const heading = project.draft?.title || project.question || project.name;
  const { lead, end } = manuscriptDetails(project.draft);
  const refs = usableEvidence(project).map(item =>
    `- [${item.id}] ${item.title} · ${item.locator}${item.doi ? ' · DOI ' + item.doi : ''}${item.url ? ' · ' + item.url : ''}`);
  const md = ['# ' + heading, '候选稿 ' + (project.draft?.id ?? '') + ' · ' + (project.journal || '期刊待定'),
    ...lead.md, ...sections.flatMap(item => ['## ' + sectionNames[item.key], item.text, item.refs.map(id => '[' + id + ']').join(' ')]),
    ...end.md,
    '## 证据索引', ...refs].join('\n\n');
  const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' + esc(heading) +
    '</title><style>body{max-width:850px;margin:48px auto;padding:0 24px;font:16px/1.75 system-ui;color:#162a2c}p{white-space:pre-wrap}img{max-width:100%}</style>' +
    '<h1>' + esc(heading) + '</h1><p>' + esc('候选稿 · ' + (project.journal || '期刊待定')) + '</p>' +
    lead.html.join('') + sections.map(item => '<h2>' + esc(sectionNames[item.key]) + '</h2><p>' + esc(item.text) + '</p><small>' +
      esc(item.refs.join(' · ')) + '</small>').join('') +
    end.html.join('') + '<h2>证据索引</h2>' + refs.map(ref => '<p>' + esc(ref) + '</p>').join('') + '</html>';
  return { md, html };
}

// Schema 1 bundles produced before automatic reading use the original renderer above.
// Markdown content is literal text. Only generated anchors and validated local names are links.
const mdText = value => esc(value).replace(/[\\\x60*_[\]#|~]/g, '\\$&')
  .replace(/(^|\n)\s*([-+.]|\d+\.)(?=\s)/g, '$1\\$2');
const indexed = p => !!p.draft?.decisionId || p.machineArchive || p.evidence.some(card => card.auto);
const doiName = value => String(value ?? '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');

function attachmentPath(card) {
  if (!/^[a-zA-Z0-9_-]+$/.test(card.id) || !/^\.[a-z0-9]+$/i.test(card.attachment.extension)) {
    throw new Error('证据附件名称无效。');
  }
  return 'evidence/' + card.id + card.attachment.extension;
}

function reference(project, card, n) {
  const doi = doiName(card.doi);
  const paper = project.papers.find(p => card.paperId ? card.paperId === p.id :
    doi && doiName(p.doi).toLowerCase() === doi.toLowerCase());
  const authors = paper?.authors?.join('、');
  const citation = [authors, paper?.year, paper?.title || card.title, paper?.venue].filter(Boolean).join(' · ');
  const where = [card.relation, card.locator, card.auto ? '自动摘录' : '人工登记'].filter(Boolean).join(' · ');
  const links = [];
  if (/^10\.\d{4,9}\/[^\s<>?#\\]+$/i.test(doi) && !doi.split('/').some(part => ['.', '..'].includes(part))) {
    const path = doi.split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');
    links.push(['DOI ' + doi, 'https://doi.org/' + path]);
  }
  if (card.attachment) {
    const page = card.attachment.extension === '.pdf' && card.locator.match(/第\s*(\d+)\s*页/);
    links.push(['查看附件', attachmentPath(card) + (page ? '#page=' + page[1] : '')]);
  }
  const used = project.draft.sections.filter(s => s.refs.includes(card.id) || card.usage?.includes(s.key)).map(s => sectionNames[s.key]);
  const usage = used.length ? '引用于' + used.join('、') : '补充资料 · 本稿未引用';
  return {
    html: '<article id="ref-' + n + '"><h3>[' + n + '] ' + esc(citation) + '</h3><p class="meta">' +
      esc(where) + '</p><blockquote>' + esc(card.excerpt) + '</blockquote><p class="meta">' +
      links.map(([label, href]) => '<a rel="noreferrer" href="' + esc(href) + '">' + esc(label) + '</a>').join(' · ') +
      '</p><small>' + esc(usage) + ' · ' + esc(card.id) + '</small></article>',
    md: '<a id="ref-' + n + '"></a>\n\n### [' + n + '] ' + mdText(citation) + '\n\n' + mdText(where) +
      '\n\n> ' + mdText(card.excerpt).replace(/\n/g, '\n> ') + '\n\n' +
      links.map(([label, href]) => '[' + mdText(label) + '](' + href + ')').join(' · ') +
      '\n\n' + mdText(usage + ' · ' + card.id),
  };
}

function indexedManuscript(p, withImage) {
  const title = p.draft.title || p.question || p.name;
  const { lead, end } = manuscriptDetails(p.draft);
  const evidence = activeEvidenceDecision(p), review = activeReviewDecision(p);
  const decision = (item, automatic) => item?.auto ? automatic : item ? '人工确认 · ' + item.actor : '未记录';
  const status = '证据筛选 · ' + decision(evidence, '自动初筛') + '　内审 · ' + decision(review, '自动核验');
  const citation=p.draft.decisionId ? citedSections(p) : null;
  const available=usableEvidence(p);
  const cards=citation ? [
    ...citation.sources.map(({id,locator},i)=>({
      ...available.find(c=>c.id===id),locator,usage:citation.sections.filter(s=>s.numbers.includes(i+1)).map(s=>s.key),
    })),
    ...available.filter(card=>!citation.sources.some(s=>s.id===card.id)),
  ] : available;
  const indexes = new Map(cards.map((c, i) => [c.id, i + 1]));
  const references = cards.map((card, i) => reference(p, card, i + 1));
  const figure = selectedArtifact(p, 'figure')?.body.figure;
  const caption = figure && ['图 1', figure.source, [figure.y, figure.compareY].filter(Boolean).join('与') + ' 随 ' + figure.x + ' 的变化', figure.datasetName]
    .filter(Boolean).join(' · ');
  const subtitle = ['本地候选稿', p.journal, p.draft.id].filter(Boolean).join(' · ');
  const note = '自动提取和规则核验仅供辅助。请回查原文、计算假设及适用范围。';
  const html = ['<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'self\'">',
    '<title>' + esc(title) + '</title><style>',
    'body{max-width:850px;margin:auto;padding:42px 5%;font:16px/1.8 system-ui,sans-serif;color:#21323b;overflow-wrap:anywhere}',
    'h1,h2,h3{line-height:1.45}h2{margin-top:2em;border-bottom:1px solid #c9d7df}h3{font-size:1rem}',
    'p,blockquote{white-space:pre-wrap}small,.meta,figcaption{color:#475e70;font-size:.9rem}a{color:#145895}',
    'figure,blockquote{margin:1em 0}img{width:100%}blockquote{border-left:3px solid #477e83;padding:8px 15px;background:#f1f6f7}',
    'article{padding:1em 0;border-bottom:1px solid #d6e0e5}article:target{background:#fff5cd}article,figure{break-inside:avoid}',
    '</style><body id="top"><header><p class="meta">' + esc(subtitle) + '</p><h1>' + esc(title) +
      '</h1><p>' + esc(status) + '</p><small>' + note + '</small></header>'];
  const md = ['# ' + mdText(title), mdText(subtitle), mdText(status), note, ...lead.md];
  html.push(...lead.html);
  for (const section of citation?.sections || p.draft.sections) {
    const numbers = section.numbers || section.refs.map(id => indexes.get(id)).filter(Boolean);
    const sources = section.refs.filter(id => !indexes.has(id));
    const label = sectionNames[section.key];
    html.push('<h2>' + esc(label) + '</h2><p>' + esc(section.text) + '</p>');
    md.push('## ' + mdText(label), mdText(section.text));
    if (numbers.length) {
      html.push('<p class="meta">证据　' + numbers.map(n => '<a href="#ref-' + n + '">[' + n + ']</a>').join(' ') + '</p>');
      md.push('证据　' + numbers.map(n => '［[' + n + '](#ref-' + n + ')］').join(' '));
    }
    if (sources.length) {
      html.push('<p class="meta">交接记录 · ' + esc(sources.join('、')) + '</p>');
      md.push('交接记录 · ' + mdText(sources.join('、')));
    }
    if (withImage && caption && section.key === 'results') {
      html.push('<figure><img src="图件.png" alt="' + esc(caption) + '"><figcaption>' + esc(caption) + '</figcaption></figure>');
      md.push('![' + mdText(caption) + '](图件.png)', mdText(caption));
    }
  }
  html.push(...end.html, '<h2>参考文献与证据索引</h2>', ...references.map(r => r.html), '<p><a href="#top">回到题目 ↑</a></p></body></html>');
  md.push(...end.md);
  md.push('## 参考文献与证据索引', ...references.map(r => r.md));
  return { html: html.join('\n'), md: md.join('\n\n') };
}

export function exportProject(store, project, directory, image) {
  if (!project.selected.archive || !project.draft) throw new Error('先运行到归档阶段，再导出研究包。');
  if (linkedPassages(project).some(x => x.state !== 'current')) throw new Error('请先核对正文中已变更的依据。');
  verifyDraftSnapshot(project,store);
  const exhibits = exhibitArtifacts(project);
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
  const withImage = !!figure?.body.figure && image?.artifactId === figure.id &&
    /^data:image\/png;base64,[\w+/=]+$/.test(image.png) && image.png.length < 10 * 1024 * 1024;
  const docs = indexed(project) ? indexedManuscript(project, withImage) : manuscript(project);
  put('稿件.md', docs.md);
  put('稿件.html', docs.html);
  put('研究记录.json', JSON.stringify(archiveSnapshot(project), null, 2));
  put('STATE.md', stateMarkdown(project));
  for (const [index, artifact] of exhibits.entries()) {
    if (index === 0) continue;
    const fig = artifact.body.figure;
    put('绘图-' + (index + 1) + '.py', pythonScript(fig, fig.dataId + '.csv'));
  }
  if (project.claims?.length) put('claims.json', JSON.stringify({ schema: 1, claims: project.claims }, null, 2));
  if (project.guidedReview) {
    put('证据筛选.json', JSON.stringify(evidenceDecision, null, 2));
    put('内审判断.json', JSON.stringify({ active: reviewDecision, history: project.reviewDecisions }, null, 2));
  }
  for (const data of project.datasets) put('data/' + data.id + '.csv', store.getBlob(data.digest));
  for (const evidence of project.evidence.filter(item => item.attachment)) {
    put(attachmentPath(evidence), store.getBlob(evidence.attachment.digest));
    if (evidence.auto && evidence.digest !== evidence.attachment.digest) {
      put('evidence/' + evidence.id + '.extract.txt', store.getBlob(evidence.digest));
    }
  }
  if (figure?.body.figure) {
    put('绘图.py', pythonScript(figure.body.figure, figure.body.figure.dataId + '.csv'));
    if (figure.body.figure.comparison) {
      put('分组比较.json', JSON.stringify(comparisonRecord(figure.body.figure), null, 2));
    }
    if (withImage) {
      put('图件.png', Buffer.from(image.png.split(',')[1], 'base64'));
    }
  }
  put('阅读说明.md', ['# SciFlow 研究包', mdText(project.name), '状态：' + mdText(project.submission.status),
    '打开稿件.html 快速阅读，编辑稿件.md 或在 SciFlow 工作区继续修订。',
    '图件读取清单中的对应 CSV。安装 Python 和 Matplotlib 后运行 python 绘图.py 可复绘。',
    '计算派生的数据在研究记录中保留表达式、单位、证据 ID 和原始输入哈希。SciFlow 校验研究包时会用包内输入复算派生列。',
    ...(project.guidedReview ? ['证据筛选和内审判断对应封存时的稿件与图件。带自动标记的决定仍需学术复核。若包含分组比较，校验会同时复算包内的配对 CSV。'] : []),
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

// A fresh file manifest must still agree with the archived research record.
function verifyRecord(project, files, digests) {
  const check = (name, digest, what) => {
    if (!files.has(name) || digests.get(name) !== digest) throw new Error(what + '与研究记录不一致。' + name);
  };
  for (const dataset of project.datasets) check('data/' + dataset.id + '.csv', dataset.digest, 'CSV');
  const figure = selectedArtifact(project, 'figure')?.body.figure;
  if (figure && !project.datasets.some(d => d.id === figure.dataId && d.digest === figure.dataHash)) {
    throw new Error('图件与 CSV 版本不一致。');
  }
  const artifacts = new Map(project.artifacts.map(item => [item.id, item]));
  for (const [stage, id] of Object.entries(project.selected)) {
    const artifact = artifacts.get(id);
    if (artifact?.stage !== stage || hash(JSON.stringify(artifact.body)) !== artifact.checksum) {
      throw new Error('阶段产物与校验值不一致。' + stage);
    }
    for (const input of artifact.inputs ?? []) {
      if (project.selected[input.stage] !== input.id || artifacts.get(input.id)?.checksum !== input.checksum) {
        throw new Error('上游交接版本不一致。' + stage);
      }
    }
  }
  for (const card of project.evidence) {
    if (card.auto && !card.attachment) throw new Error('自动证据缺少附件。');
    if (!card.attachment) continue;
    const filename = attachmentPath(card);
    check(filename, card.attachment.digest, '证据附件');
    if (!card.auto) continue;
    const extracted = card.digest === card.attachment.digest ? filename : 'evidence/' + card.id + '.extract.txt';
    check(extracted, card.digest, '证据正文');
    const text = fs.readFileSync(files.get(extracted), 'utf8');
    if (!matchesLocation(text, card)) throw new Error('自动证据摘录无法定位。' + card.id);
  }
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
  if (!record) throw new Error('研究包缺少研究记录。');
  const digests = new Map(manifest.files.map(item => [item.path, item.sha256]));
  const json = name => files.has(name) ? JSON.parse(fs.readFileSync(files.get(name), 'utf8')) : null;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (record) {
    const project = json('研究记录.json');
    if (project.guidedReview || indexed(project)) verifyRecord(project, files, digests);
    if (project.draft?.decisionId || selectedArtifact(project,'writing')?.body.draftSchema===2) {
      const dataByHash=new Map(project.datasets.map(d=>[d.digest,files.get('data/'+d.id+'.csv')]));
      verifyDraftSnapshot(project,{getBlob:digest=>{
        const file=dataByHash.get(digest);
        if (!file) throw new Error('逐句引用的数据文件缺失。');
        return fileBytes(file,64*1024*1024);
      }});
    }
    if (project.guidedReview) {
      const evidence = activeEvidenceDecision(project);
      const review = activeReviewDecision(project);
      if (!evidence || !review?.approved || !same(evidence, json('证据筛选.json')) ||
          !same({ active: review, history: project.reviewDecisions }, json('内审判断.json'))) {
        throw new Error('证据取舍或内审判断与归档版本不一致。');
      }
    }
    if (project.guidedReview || indexed(project)) {
      const docs = indexed(project) ? indexedManuscript(project, files.has('图件.png')) : manuscript(project);
      if (hash(docs.md) !== digests.get('稿件.md') || hash(docs.html) !== digests.get('稿件.html')) {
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
