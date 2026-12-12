import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Math as OfficeMath,
  MathFraction, MathRadical, MathRun, MathSubScript, MathSubSuperScript, MathSuperScript, Packer, PageNumber, Paragraph,
  ShadingType, Tab, Table, TableCell, TableRow, TabStopType, TextRun, VerticalAlignTable, WidthType,
} from 'docx';

const black = '000000';
const bodyFont = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '宋体' };
const headingFont = { ascii: 'SimHei', hAnsi: 'SimHei', eastAsia: '黑体' };
const width = 11906 - 2 * 1440; // A4 text area in twips, one-inch margins.
const center = AlignmentType.CENTER;
const border = { style: BorderStyle.SINGLE, size: 6, color: black };
const headingRun = { font: headingFont, size: 28, color: black, bold: true };
const headingStyle = { run: headingRun, paragraph: { keepNext: true, keepLines: true } };

// docx escapes XML metacharacters. Remove only code points disallowed by XML 1.0.
function text(value) {
  return String(value ?? '').toWellFormed().replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/gu, '');
}

function run(value, options = {}) {
  return new TextRun({ text: text(value), color: black, font: bodyFont, ...options });
}

function tab() {
  return new TextRun({ children: [new Tab()] });
}

// Store Unicode scripts as editable Word typography. Leave identifiers, URLs and DOI strings intact.
const inlineToken = /[₀-₉₊₋₌₍₎ₐ-ₜᵢⱼᵣᵤᵥ]+|[⁰¹²³⁴-⁹⁺⁻⁼⁽⁾ⁱⁿ]+|[\[［]\s*[1-9]\d*(?:\s*[,，、–—-]\s*[1-9]\d*)*\s*[\]］]/gu;

function inline(value, options = {}, referenceCount = 0) {
  const content = text(value);
  const children = [];
  let offset = 0;
  for (const match of content.matchAll(inlineToken)) {
    if (match.index > offset) children.push(run(content.slice(offset, match.index), options));
    const token = match[0];
    if (/^[\[［]/u.test(token)) {
      // Preserve numerical intervals that cannot be citations, e.g. [72, 432] km/h.
      if (token.match(/\d+/g).every(number => Number(number) <= referenceCount)) {
        const citation = token.normalize('NFKC').replace(/\s/g, '').replaceAll('、', ',').replace(/[—-]/g, '–');
        children.push(run(citation, { ...options, superScript: true }));
      } else children.push(run(token, options));
    } else {
      const script = /^[₀-ₜᵢⱼᵣᵤᵥ]/u.test(token) ? 'subScript' : 'superScript';
      children.push(run(token.normalize('NFKC'), { ...options, [script]: true }));
    }
    offset = match.index + token.length;
  }
  if (offset < content.length) children.push(run(content.slice(offset), options));
  return children;
}

function mathParts(terms) {
  if (!Array.isArray(terms) || !terms.length) throw new Error('公式需要至少一个数学项。');
  return terms.map(mathTerm);
}

function mathTerm({ text: symbol, sub, sup, numerator, denominator, sqrt }) {
  let base;
  if (numerator || denominator) {
    base = new MathFraction({ numerator: mathParts(numerator), denominator: mathParts(denominator) });
  } else if (sqrt) {
    base = new MathRadical({ children: mathParts(sqrt) });
  } else {
    base = new MathRun(text(symbol));
  }
  const options = { children: [base] };
  if (text(sub)) options.subScript = [new MathRun(text(sub))];
  if (text(sup)) options.superScript = [new MathRun(text(sup))];
  if (options.subScript && options.superScript) return new MathSubSuperScript(options);
  if (options.subScript) return new MathSubScript(options);
  if (options.superScript) return new MathSuperScript(options);
  return base;
}

// Estimate widths in twips at 12 pt. Fractions stack, scripts share horizontal space.
const mathTextWidth = value => Array.from(text(value)).reduce((sum, ch) =>
  sum + (/\s/u.test(ch) ? 60 : /[a-z0-9.,()]/.test(ch) ? 138 : 240), 0);

function mathWidth(terms) {
  return terms.reduce((width, term) => {
    let size = mathTextWidth(term.text);
    if (term.numerator && term.denominator) size = 160 + Math.max(mathWidth(term.numerator), mathWidth(term.denominator));
    if (term.sqrt) size = 270 + mathWidth(term.sqrt);
    return width + size + 0.75 * Math.max(mathTextWidth(term.sub), mathTextWidth(term.sup));
  }, 0);
}

// Wrap between top-level operators, keeping nested fractions and scripted symbols intact.
function equationLines(terms, label) {
  if (!terms?.length) throw new Error('公式需要至少一个数学项。');
  const limit = width - 2 * Math.max(800, mathTextWidth(label));
  if (mathWidth(terms) <= limit) return [terms];
  const parts = terms.flatMap(term => {
    if (term.sub || term.sup || term.numerator || term.sqrt) return [term];
    return text(term.text).split(/(?=[+=−≈↔→])/u).map(value => ({ text: value }));
  });
  const lines = [];
  let line = [];
  let used = 0;
  for (const part of parts) {
    const length = mathWidth([part]);
    if (line.length && used + length > limit) {
      lines.push(line);
      line = [];
      used = 0;
    }
    line.push(part);
    used += length;
  }
  if (line.length) lines.push(line);
  return lines;
}

function equation({ label, terms, lines = equationLines(terms, label) }, index, pageBreakBefore) {
  if (!lines.length) throw new Error('公式需要至少一个数学项。');
  return lines.map((line, i) => {
    const last = i === lines.length - 1;
    const children = [];
    if (!i && label) children.push(run(label, { size: 20 }));
    children.push(tab(), new OfficeMath({ children: mathParts(line) }));
    if (last) children.push(tab(), run('(' + (index + 1) + ')', { size: 24 }));
    return new Paragraph({
      style: 'Equation', keepLines: true, keepNext: !last, pageBreakBefore: i === 0 && pageBreakBefore,
      spacing: { before: i ? 0 : 120, after: last ? 120 : 40 },
      tabStops: [{ type: TabStopType.CENTER, position: width / 2 }, { type: TabStopType.RIGHT, position: width }],
      children,
    });
  });
}

function caption(kind, index, description, pageBreakBefore) {
  const label = kind + ' ' + (index + 1) + '　';
  return new Paragraph({
    style: 'Caption', alignment: center, keepLines: true, keepNext: kind === '表', pageBreakBefore,
    spacing: { before: kind === '表' ? 160 : 80, after: kind === '表' ? 80 : 160 },
    children: [run(label, { bold: true, size: 22 }), ...inline(description, { size: 22, italics: false })],
  });
}

function table({ caption: description, headers = [], rows = [] }, index, pageBreakBefore) {
  if (!headers.length || rows.some(row => row.length !== headers.length)) throw new Error('表头与数据列数不一致。');
  const columnWidth = Math.floor(width / headers.length);
  const grid = new Table({
    width: { size: width, type: WidthType.DXA },
    columnWidths: headers.map(() => columnWidth),
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
    margins: { top: 70, bottom: 70, left: 85, right: 85 },
    rows: [headers, ...rows].map((row, rowIndex) => new TableRow({
      tableHeader: rowIndex === 0, cantSplit: true,
      children: row.map(value => new TableCell({
        shading: { type: ShadingType.CLEAR, fill: 'FFFFFF', color: black },
        verticalAlign: VerticalAlignTable.CENTER,
        children: [new Paragraph({
          alignment: center, keepNext: rowIndex === 0, spacing: { after: 0, line: 260 },
          children: inline(value, { bold: rowIndex === 0, size: 20 }),
        })],
      })),
    })),
  });
  return [caption('表', index, description, pageBreakBefore), grid];
}

function figure({ caption: description, png, widthCm = 16 }, index, pageBreakBefore) {
  if (!Buffer.isBuffer(png) || png.length < 33 || png.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
      png.toString('ascii', 12, 16) !== 'IHDR') throw new Error('图件需要 PNG 数据。');
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  if (!w || !h) throw new Error('PNG 图件尺寸无效。');
  if (!Number.isFinite(widthCm) || widthCm <= 0) throw new Error('图件宽度应为正数。');
  const scale = Math.min(width / 15 / w, widthCm * 96 / 2.54 / w, 640 / h);
  const image = new ImageRun({
    type: 'png', data: png,
    transformation: { width: Math.round(w * scale), height: Math.round(h * scale) },
    altText: { name: '图 ' + (index + 1), title: text(description), description: text(description) },
  });
  return [new Paragraph({
    alignment: center, keepNext: true, pageBreakBefore, spacing: { before: 160, after: 0, line: 240 }, children: [image],
  }), caption('图', index, description)];
}

function heading(title, pageBreakBefore) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1, keepNext: true, keepLines: true, outlineLevel: 0, pageBreakBefore,
    spacing: { before: 240, after: 100 }, children: inline(title, headingRun),
  });
}

// Block numbers match captions. Position zero is immediately after the section heading.
function placeBlocks(sections, equations, tables, figures) {
  const sources = { equation: equations, table: tables, figure: figures };
  const render = { equation, table, figure };
  const placed = new Set();
  const plan = sections.map(section => {
    const paragraphs = section.paragraphs ?? [];
    const positions = Array.from({ length: paragraphs.length + 1 }, () => []);
    for (const block of section.blocks ?? []) {
      const kinds = Object.keys(sources).filter(kind => Object.hasOwn(block, kind));
      const after = block.after ?? paragraphs.length;
      if (kinds.length !== 1 || !Number.isInteger(after) || !positions[after]) throw new Error('图表或公式的插入位置无效。');
      const kind = kinds[0], number = block[kind];
      const item = sources[kind][number - 1];
      if (!Number.isInteger(number) || !item) throw new Error('图表或公式编号无效。');
      const id = kind + number;
      if (placed.has(id)) throw new Error('图表或公式重复排版。');
      placed.add(id);
      positions[after].push(...render[kind](item, number - 1, block.pageBreakBefore));
    }
    return positions;
  });
  // Preserve the automatic flow for projects that place none or only some objects manually.
  const remaining = kind => sources[kind].flatMap((item, index) =>
    placed.has(kind + (index + 1)) ? [] : render[kind](item, index));
  return { plan, formulas: remaining('equation'), exhibits: [...remaining('table'), ...remaining('figure')] };
}

export async function paperWord({
  title, abstract, keywords = [], sections = [], tables = [], figures = [], references = [], equations = [],
  sectionPerPage = false, titlePage = false, referencesPageBreak = false,
}) {
  const children = [new Paragraph({
    heading: HeadingLevel.TITLE, alignment: center, keepNext: true, keepLines: true,
    spacing: { after: 280 }, children: inline(title, { ...headingRun, size: 36 }),
  })];
  for (const [label, content] of [['摘　要', abstract], ['关键词', keywords.join('；')]]) {
    if (content) children.push(new Paragraph({
      alignment: AlignmentType.JUSTIFIED, spacing: { after: 90, line: 310 },
      children: [run(label + '　', { font: headingFont, size: 22 }), ...inline(content, { size: 22 }, references.length)],
    }));
  }
  const methods = sections.find(section => section.key === 'methods') ?? sections.find(section => /方法|method/i.test(section.heading));
  const results = sections.find(section => section.key === 'results') ?? sections.find(section => /结果|results?/i.test(section.heading));
  const { plan, formulas, exhibits } = placeBlocks(sections, equations, tables, figures);
  sections.forEach((section, index) => {
    const prefix = /^\d+(?:\.\d+)*[.、\s]/.test(section.heading) ? '' : (index + 1) + '　';
    const pageBreak = section.pageBreakBefore ?? (index === 0 ? titlePage : sectionPerPage);
    children.push(heading(prefix + section.heading, pageBreak), ...plan[index][0]);
    for (const [i, paragraph] of (section.paragraphs ?? []).entries()) {
      for (const line of text(paragraph).split(/\r?\n/).filter(Boolean)) {
        children.push(new Paragraph({
          alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 480 }, widowControl: true,
          spacing: { line: 340, after: 60 }, children: inline(line, {}, references.length),
        }));
      }
      children.push(...plan[index][i + 1]);
    }
    if (section === methods) children.push(...formulas);
    if (section === results) children.push(...exhibits);
  });
  if (!methods) children.push(...formulas);
  if (!results) children.push(...exhibits);
  if (references.length) children.push(heading('参考文献', referencesPageBreak));
  references.forEach((reference, index) => children.push(new Paragraph({
    style: 'Bibliography', indent: { left: 500, hanging: 500 }, widowControl: true,
    tabStops: [{ type: TabStopType.LEFT, position: 500 }], spacing: { line: 290, after: 80 },
    children: [run('[' + (index + 1) + ']', { size: 21 }), tab(), run(reference, { size: 21 })],
  })));
  const footer = new Footer({ children: [new Paragraph({
    alignment: center, children: [new TextRun({ children: [PageNumber.CURRENT], font: bodyFont, color: black, size: 20 })],
  })] });
  const document = new Document({
    creator: 'SciFlow', lastModifiedBy: 'SciFlow', title: text(title), keywords: text(keywords.join(', ')),
    styles: {
      default: {
        document: { run: { font: bodyFont, color: black, size: 24, language: { value: 'en-US', eastAsia: 'zh-CN' } } },
        title: { run: { ...headingRun, size: 36 } },
        heading1: headingStyle, heading2: headingStyle, heading3: headingStyle,
        heading4: headingStyle, heading5: headingStyle, heading6: headingStyle,
        caption: { run: { color: black, size: 22, font: bodyFont, italics: false } },
        hyperlink: { run: { color: black } },
      },
      paragraphStyles: [{ id: 'Equation', name: '公式', basedOn: 'Normal',
        run: { font: 'Cambria Math', color: black, size: 24 } }],
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 },
        margin: { top: 1360, bottom: 1360, left: 1440, right: 1440 } } },
      footers: { default: footer }, children,
    }],
  });
  return Packer.toBuffer(document);
}
