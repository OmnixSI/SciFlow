import fs from 'node:fs';
import path from 'node:path';
import { hash, newId, selectedArtifact, pythonScript } from './domain.mjs';
import { sectionNames } from './flow.mjs';
import { usableEvidence, inspectResearchDraft } from './research-decisions.mjs';
import { paperChecks } from './paper-plan.mjs';
import { paperWord } from './paper-word.mjs';
import { paperSlides } from './paper-slides.mjs';
import { plotLabels } from './series.mjs';

const format = value => String(Number(value.toPrecision(7)));
const label = (column, unit) => unit ? column + '（' + unit + '）' : column;

function summaryTable(figure) {
  const { primary } = figure.comparison ?? {};
  if (primary?.ready) {
    return { caption: '按' + figure.x + '三分位切点分组的' + label(figure.y, figure.yUnit),
      headers: ['组别', '配对数', '第一四分位数', '中位数', '第三四分位数'],
      rows: [primary.low, primary.high].map((g, i) => [i ? '高组' : '低组', String(g.count),
        format(g.q1), format(g.median), format(g.q3)]) };
  }
  const { legend } = plotLabels(figure);
  const rows = [[legend[0], figure.count, format(figure.min), format(figure.mean), format(figure.max)]];
  if (figure.compareY) rows.push([legend[1], figure.count, format(figure.compareMin),
    format(figure.compareMean), format(figure.compareMax)]);
  return { caption: label(figure.source + '数据的描述统计', figure.yUnit),
    headers: ['变量', '配对数', '最小值', '均值', '最大值'], rows: rows.map(row => row.map(String)) };
}

function equationList(project, figure) {
  if (project.trainStudy?.dataId === figure.dataId && figure.y === 'DAF') {
    return [
      { label: '速度比', terms: [{ text: 'η = v/(' }, { text: 'f', sub: '1' }, { text: 'D)' }] },
      { label: '动力系数', terms: [{ text: 'DAF = ' }, { text: 'w', sub: 'dyn,max' }, { text: '/' }, { text: 'w', sub: 'stat,max' }] },
    ];
  }
  if (!figure.calculation) return [];
  return [{ label: '派生量', terms: [{ text: figure.calculation.column + ' = ' + figure.calculation.formula }] }];
}

function referenceRecord(project, card) {
  const doi = card.doi?.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  const paper = project.papers.find(p => card.paperId ? card.paperId === p.id :
    doi && p.doi?.toLowerCase() === doi.toLowerCase());
  const title = paper?.title || card.title;
  const citation = [paper?.authors?.join(', '), title, paper?.venue, paper?.year, doi ? 'DOI ' + doi : card.url,
    card.locator].filter(Boolean).join('. ');
  return { id: card.id, citation, doi, locator: card.locator, excerpt: card.excerpt, relation: card.relation };
}

// Number only sources used by this draft, in order of appearance. Internal artifact IDs stay in the audit file.
export function paperFromProject(project, image) {
  const draft = project.draft;
  const writing = selectedArtifact(project, 'writing');
  const artifact = selectedArtifact(project, 'figure');
  if (!draft || draft.stale || !writing || writing.id !== draft.artifactId || !artifact?.body.figure) {
    throw new Error('请采用当前图件并更新稿件后再导出。');
  }
  if (!draft.sections.find(section => section.key === 'results')?.refs.includes(artifact.id)) {
    throw new Error('结果段须引用当前图件，请核对图表与结论后再导出。');
  }
  if (image?.artifactId !== artifact.id || typeof image.png !== 'string' || image.png.length > 10 * 1024 * 1024 ||
      !/^data:image\/png;base64,[\w+/=]+$/.test(image.png)) throw new Error('请重新生成当前版本的图件。');
  const conflicts = inspectResearchDraft(project).filter(issue => issue.severity === '冲突');
  if (conflicts.length) throw new Error(conflicts[0].text);
  const figure = artifact.body.figure;
  const cards = new Map(usableEvidence(project).map(card => [card.id, card]));
  const sources = [];
  const numbers = new Map();
  const sections = draft.sections.map(section => {
    const citations = [];
    for (const id of section.refs) {
      if (!cards.has(id)) {
        if (id !== artifact.id && id !== project.selected.topic) throw new Error('有引用未关联当前证据，请核对 ' + id);
        continue;
      }
      if (!numbers.has(id)) {
        sources.push(referenceRecord(project, cards.get(id)));
        numbers.set(id, sources.length);
      }
      citations.push(numbers.get(id));
    }
    const paragraphs = section.text.split(/\n+/).map(p => p.trim()).filter(Boolean);
    if (!paragraphs.length) throw new Error('请补齐' + sectionNames[section.key] + '正文。');
    if (citations.length) {
      const last = paragraphs.pop();
      paragraphs.push(last.replace(/([。.!?！？]?)$/u, '[' + citations.join(',') + ']$1'));
    }
    return { key: section.key, heading: section.key === 'discussion' ? '讨论' : sectionNames[section.key], paragraphs };
  });
  if (draft.conclusion) sections.push({ key: 'conclusion', heading: '结论', paragraphs: [draft.conclusion] });
  const labels = plotLabels(figure);
  const caption = figure.source + '工况下' + labels.legend.join('与') + '随' + labels.x + '的变化' +
    (figure.previewLimited ? '（抽样显示，统计按全部有效配对计算）' : '');
  return { title: draft.title || project.question || project.name, abstract: draft.abstract,
    keywords: (draft.keywords ?? '').split(/[;；,，]/).map(word => word.trim()).filter(Boolean),
    sections, tables: [summaryTable(figure)], equations: equationList(project, figure),
    figures: [{ caption, png: Buffer.from(image.png.split(',')[1], 'base64') }],
    references: sources.map(record => record.citation), sources };
}

export async function officeFiles(paper) {
  const word = await paperWord(paper);
  const slides = await paperSlides(paper);
  return { '论文审阅稿.docx': word, '学术汇报.pptx': slides };
}

export async function reviewFiles(store, project, image) {
  const paper = paperFromProject(project, image);
  const figure = selectedArtifact(project, 'figure').body.figure;
  const dataset = project.datasets.find(d => d.id === figure.dataId && d.digest === figure.dataHash);
  if (!dataset || !/^[a-zA-Z0-9_-]+$/.test(dataset.id)) throw new Error('图件与数据版本不一致。');
  const csv = store.getBlob(dataset.digest);
  const record = {
    draftId: project.draft.id, purpose: project.draft.purpose, figureId: project.selected.figure,
    data: dataset, sources: paper.sources, checks: paperChecks(project), comments: project.comments,
    sections: project.draft.sections.map(({ key, refs }) => ({ key, refs })),
    skills: selectedArtifact(project, 'writing').module,
  };
  return { ...await officeFiles(paper), '审阅依据.json': JSON.stringify(record, null, 2),
    '图件.png': paper.figures[0].png, ['data/' + dataset.id + '.csv']: csv,
    '绘图.py': pythonScript(figure, dataset.id + '.csv') };
}

// Stage the complete set on the destination volume, including a digest for every deliverable.
export function publishReview(directory, files) {
  const target = path.join(directory, newId('SciFlow-审阅'));
  const temp = fs.mkdtempSync(target + '.partial-');
  try {
    const manifest = [];
    for (const [name, bytes] of Object.entries(files)) {
      if (!/^(?:data\/)?[\p{L}\p{N}_.-]+$/u.test(name) || name === 'SHA256SUMS.txt') throw new Error('交付文件名无效。');
      const file = path.join(temp, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes, { flag: 'wx' });
      manifest.push(hash(bytes) + '  ' + name);
    }
    fs.writeFileSync(path.join(temp, 'SHA256SUMS.txt'), manifest.join('\n') + '\n');
    fs.renameSync(temp, target);
    return target;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
