import PptxGenJS from 'pptxgenjs';

const width = 13 + 1 / 3;
const margin = 0.76;
const bodyWidth = width - 2 * margin;
const headingFont = 'SimHei';
const bodyFont = 'Microsoft YaHei';
const ink = '000000';
const accent = '19736F';
const sentences = new Intl.Segmenter('zh-CN', { granularity: 'sentence' });
const printable = value => String(value ?? '').toWellFormed()
  .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
const clean = value => printable(value).trim();
const compact = value => clean(value).replace(/\s+/gu, ' ');
// Approximate full-width characters for mixed Chinese, units, and English titles.
const units = value => value.replace(/[\x20-\x7e]{2}/g, 'x').length;

function sentenceLines(value, lineWidth) {
  if (units(value) <= lineWidth) return value;
  const lines = Array.from(sentences.segment(value), s => s.segment.trim());
  return lines.length === 2 ? lines.join('\n') : value;
}

function text(slide, value, x, y, w, h, fontSize, style = {}) {
  slide.addText(value, { x, y, w, h, margin: 0, lang: 'zh-CN', color: ink, fontFace: bodyFont,
    fontSize, paraSpaceBefore: 0, paraSpaceAfter: 0, fit: 'shrink', valign: 'middle', ...style });
}

function frame(deck, label, notes, labelSize = 17) {
  const slide = deck.addSlide();
  slide.background = { color: 'FFFFFF' };
  slide.addShape('rect', { x: margin, y: 0.52, w: 0.48, h: 0.08, fill: { color: accent }, line: { transparency: 100 } });
  text(slide, label, margin + 0.66, 0.29, bodyWidth - 1.65, 0.54, labelSize, { fontFace: headingFont, bold: true });
  text(slide, String(deck.slides.length), width - margin - 0.9, 0.29, 0.9, 0.54, 15, { align: 'right' });
  slide.addNotes(notes);
  return slide;
}

// Keep complete claims on screen, with the unabridged source passage in speaker notes.
function talkingPoints(paragraphs) {
  const lines = paragraphs.flatMap(p => Array.from(sentences.segment(p), s => compact(s.segment))).filter(Boolean);
  if (lines.length <= 3) return lines;
  const evidence = lines.slice(1, -1).find(line => /\d[.]\d|\d[%％]|\[\d+\]/.test(line));
  return [lines[0], evidence || lines[1], lines.at(-1)];
}

function cover(deck, paper) {
  const summary = compact(paper.abstract);
  const keywords = (paper.keywords ?? []).map(compact).filter(Boolean).join('　·　');
  const slide = frame(deck, '研究报告', [deck.title, summary, keywords].filter(Boolean).join('\n\n'));
  const titleSize = Math.max(28, Math.min(40, Math.floor(800 / units(deck.title))));
  const display = compact(paper.talk?.abstract) || (units(summary) > 125 ? talkingPoints([summary]).join(' ') : summary);
  text(slide, deck.title, margin, display ? 1.12 : 2.02, bodyWidth, 2.45,
    titleSize, { fontFace: headingFont, bold: true });
  if (display) text(slide, sentenceLines(display, 40), margin, 3.88, bodyWidth, 1.99, 20);
  if (keywords) text(slide, keywords, margin, 6.33, bodyWidth, 0.7, 15);
}

function sectionSlide(deck, section, talk) {
  const paragraphs = (section.paragraphs ?? []).map(clean).filter(Boolean);
  const outline = Array.isArray(talk) ? talk.map(compact).filter(Boolean) : [];
  const [lead, ...points] = outline.length ? outline.slice(0, 3) : talkingPoints(paragraphs);
  if (!lead) return;
  const slide = frame(deck, compact(section.heading), paragraphs.join('\n\n'));
  const n = units(lead);
  const size = n > 35 ? Math.max(20, Math.min(28, Math.floor(1520 / n))) :
    Math.min(30, Math.floor(740 / n));
  text(slide, lead, margin, points.length ? 1.12 : 1.42, bodyWidth, points.length ? 2.42 : 4.75,
    size, { fontFace: headingFont, bold: true });
  for (const [index, point] of points.entries()) {
    const top = 3.8 + index * 1.62;
    slide.addShape('line', { x: margin, y: top, w: bodyWidth, h: 0, line: { color: '9FBEB9', width: 1 } });
    const pointSize = units(point) > 48 ? 18 : Math.min(21, Math.floor(782 / units(point)));
    text(slide, sentenceLines(point, 44), margin, top + 0.08, bodyWidth, 1.42, pointSize);
  }
}

// Linearize Word's stacked fractions and radicals so every symbol stays editable in PowerPoint.
function equationRuns(terms) {
  if (!Array.isArray(terms) || !terms.length) throw new Error('公式需要至少一个数学项。');
  const runs = [];
  for (const term of terms) {
    if (term.numerator || term.denominator) {
      runs.push({ text: '(' }, ...equationRuns(term.numerator), { text: ')/(' },
        ...equationRuns(term.denominator), { text: ')' });
    } else if (term.sqrt) {
      runs.push({ text: '√(' }, ...equationRuns(term.sqrt), { text: ')' });
    } else {
      runs.push({ text: printable(term.text) });
    }
    if (term.sub) runs.push({ text: clean(term.sub), options: { subscript: true } });
    if (term.sup) runs.push({ text: clean(term.sup), options: { superscript: true } });
  }
  return runs;
}

function equationSlides(deck, equations) {
  for (let start = 0; start < equations.length; start += 3) {
    const page = equations.slice(start, start + 3).map(eq => ({ label: eq.label, runs: equationRuns(eq.terms) }));
    const notes = page.map(eq => [eq.label, eq.runs.map(t =>
      (t.options?.subscript ? '_' : t.options?.superscript ? '^' : '') + t.text).join('')].map(clean).join('\n'));
    const slide = frame(deck, '公式与定义', notes.join('\n\n'));
    page.forEach(({ label, runs }, index) => {
      const top = 1.14 + (3 - page.length) * 0.94 + index * 1.96;
      text(slide, compact(label), margin, top, bodyWidth, 0.58, 18, { bold: true });
      text(slide, runs, margin, top + 0.58, bodyWidth - 1.12, 1.06, 28,
        { fontFace: 'Cambria Math', align: 'center' });
      text(slide, '（' + (start + index + 1) + '）', width - margin - 1.1, top + 0.58, 1.1, 1.06, 16, { align: 'right' });
    });
  }
}

function figureSlide(deck, figure, number, context) {
  const { png } = figure;
  if (!Buffer.isBuffer(png) || png.length < 33 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      png.toString('ascii', 12, 16) !== 'IHDR' ||
      !png.readUInt32BE(16) || !png.readUInt32BE(20)) throw new Error('图 ' + number + ' 需要有效的 PNG 图件。');
  const caption = '图 ' + number + '　' + compact(figure.caption);
  const title = compact(figure.heading);
  const notes = [caption, clean(figure.notes) || context].filter(Boolean).join('\n\n');
  const slide = frame(deck, title || '研究结果', notes, title ? 21 : 17);
  const ratio = png.readUInt32BE(16) / png.readUInt32BE(20);
  const w = Math.min(bodyWidth, 5.15 * ratio), h = w / ratio;
  slide.addImage({ data: 'data:image/png;base64,' + png.toString('base64'), altText: caption,
    x: (width - w) / 2, y: 0.98 + (5.15 - h) / 2, w, h });
  text(slide, caption, margin, 6.22, bodyWidth, 0.91, 17, { align: 'center', bold: true });
}

function tableSlides(deck, table, number) {
  const headers = table.headers.map(compact);
  if (!headers.length || !table.rows.length) return;
  const caption = '表 ' + number + '　' + compact(table.caption);
  if (table.rows.some(row => row.length !== headers.length)) throw new Error(caption + ' 的数据列数与表头不一致。');
  // Long tables retain their row key in each column group and their headings on every page.
  const groups = Math.max(1, Math.ceil((headers.length - 1) / 5));
  for (let part = 0; part < groups; part++) {
    const column = 1 + part * 5;
    const group = row => [row[0], ...row.slice(column, column + 5)].map(compact);
    for (let start = 0; start < table.rows.length; start += 5) {
      const rows = [group(headers), ...table.rows.slice(start, start + 5).map(group)];
      const notes = rows.map(row => row.join('　')).join('\n');
      const slide = frame(deck, '研究结果', caption + '\n\n' + notes);
      text(slide, caption, margin, 1.04, bodyWidth, 0.86, 20, { bold: true, align: 'center' });
      const cells = rows.map((row, index) => row.map(value => ({ text: value, options: { bold: index === 0 } })));
      const rowH = Math.min(0.92, 4.98 / rows.length);
      const fontSize = rows[0].length > 4 || rows.flat().some(value => units(value) > 9) ? 14 : 17;
      slide.addTable(cells, { x: margin, y: 2.07 + (4.98 - rows.length * rowH) / 2, w: bodyWidth,
        h: rows.length * rowH, rowH, fontFace: bodyFont, fontSize, color: ink, align: 'center', valign: 'middle',
        autoPage: false, margin: 0.045, border: { type: 'solid', pt: 0.8, color: ink }, fill: { color: 'FFFFFF' } });
    }
  }
}

function sources(deck, references) {
  for (let start = 0; start < references.length; start += 4) {
    const entries = references.slice(start, start + 4).map((ref, i) => '[' + (start + i + 1) + '] ' + compact(ref));
    const slide = frame(deck, '参考文献', entries.join('\n\n'));
    const size = entries.some(ref => units(ref) > 112) ? 14 : 17;
    entries.forEach((ref, i) => {
      text(slide, ref, margin, 1.05 + 1.52 * i, bodyWidth, 1.34, size);
    });
  }
}

export async function paperSlides(paper) {
  const deck = new PptxGenJS();
  deck.layout = 'LAYOUT_WIDE';
  deck.author = 'SciFlow';
  deck.title = compact(paper.title) || '学术汇报';
  deck.theme = { headFontFace: headingFont, bodyFontFace: bodyFont, lang: 'zh-CN' };
  cover(deck, paper);
  const sections = paper.sections ?? [];
  const method = sections.find(s => s.key === 'methods' || /方法|methods/i.test(s.heading));
  const results = sections.find(s => s.key === 'results' || /结果|results/i.test(s.heading));
  // Keep the manuscript figure numbers when grouping exhibits by presentation section.
  const groups = Map.groupBy((paper.figures ?? []).entries(), ([, figure]) =>
    figure.afterSection ? sections.find(s => s.key === figure.afterSection) ?? results : results);
  const exhibits = section => {
    const context = (section?.paragraphs ?? []).map(clean).join('\n');
    for (const [index, figure] of groups.get(section) ?? []) figureSlide(deck, figure, index + 1, context);
    if (section === results) paper.tables?.forEach((table, index) => tableSlides(deck, table, index + 1));
  };
  for (const section of sections) {
    sectionSlide(deck, section, paper.talk?.[section.key]);
    if (section === method) equationSlides(deck, paper.equations ?? []);
    exhibits(section);
  }
  if (!method) equationSlides(deck, paper.equations ?? []);
  if (!results) exhibits();
  sources(deck, paper.references ?? []);
  return deck.write({ outputType: 'nodebuffer', compression: true });
}
