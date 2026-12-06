import { numericCsvValue, parseCsv } from './domain.mjs';

function quantile(sorted, probability) {
  const offset = (sorted.length - 1) * probability;
  const index = Math.floor(offset);
  const fraction = offset - index;
  return sorted[index] * (1 - fraction) + sorted[Math.ceil(offset)] * fraction;
}

function describe(rows) {
  const sorted = rows.map(row => row.y).sort((a, b) => a - b);
  return {
    count: rows.length, median: quantile(sorted, 0.5),
    q1: quantile(sorted, 0.25), q3: quantile(sorted, 0.75),
    sampleRows: rows.slice(0, 20).map(point => point.row),
  };
}

function compare(points, sortedX, tail, minGroup) {
  const lowCut = quantile(sortedX, tail);
  const highCut = quantile(sortedX, 1 - tail);
  if (lowCut >= highCut) return { ready: false, reason: '分组切点重合。', lowCut, highCut };
  const lowRows = points.filter(row => row.x <= lowCut);
  const highRows = points.filter(row => row.x >= highCut);
  if (Math.min(lowRows.length, highRows.length) < minGroup) {
    return { ready: false, reason: '分组有效点不足。', lowCut, highCut,
      lowCount: lowRows.length, highCount: highRows.length };
  }
  const low = describe(lowRows);
  const high = describe(highRows);
  const ratio = low.median > 0 && high.median >= 0 ? high.median / low.median : null;
  return { ready: true, lowCut, highCut, low, high, middle: points.length - low.count - high.count,
    difference: high.median - low.median, ratio: Number.isFinite(ratio) ? ratio : null };
}

export function comparePairedColumns(raw, plot) {
  const { columns, rows } = parseCsv(raw);
  const x = columns.indexOf(plot.x), y = columns.indexOf(plot.y);
  const minGroup = plot.comparison?.minGroup;
  if (x < 0 || y < 0 || x === y || !Number.isInteger(minGroup) || minGroup < 2 || minGroup > 1000) {
    throw new Error('请选择不同的分组与响应列，并填写 2–1000 的最小组样本量。');
  }
  const points = rows.map((row, i) => ({ x: numericCsvValue(row[x]), y: numericCsvValue(row[y]), row: i + 1 }))
    .filter(row => Number.isFinite(row.x) && Number.isFinite(row.y));
  if (points.length < 2) throw new Error('输入中缺少足够的配对数值。');
  const sortedX = points.map(row => row.x).sort((a, b) => a - b);
  return {
    version: 1, paired: points.length, omitted: rows.length - points.length, minGroup,
    primary: compare(points, sortedX, 1 / 3, minGroup),
    sensitivity: compare(points, sortedX, 1 / 4, Math.max(2, minGroup - 1)),
  };
}

export function comparisonResultLines(figure) {
  const comparison = figure.comparison;
  if (!comparison) return [];
  const number = value => String(Number(value.toPrecision(7)));
  const { primary, sensitivity } = comparison;
  const lines = ['有效配对 ' + comparison.paired + ' 行，排除 ' + comparison.omitted + ' 行。'];
  if (!primary.ready) return [...lines, '三分位比较证据不足。' + primary.reason];
  const group = (name, values, bound, cut) => name + '（' + figure.x + ' ' + bound + ' ' + number(cut) +
    ' ' + figure.xUnit + '）有 ' + values.count + ' 行。' + figure.y + ' 中位数 ' + number(values.median) + ' ' +
    figure.yUnit + '，四分位区间 ' + number(values.q1) + '–' + number(values.q3) + ' ' + figure.yUnit + '。';
  const ratio = value => value === null ? '低组中位数条件不适合报告倍率。' : '高低组中位数之比为 ' + number(value) + '。';
  lines.push(group('低组', primary.low, '≤', primary.lowCut), group('高组', primary.high, '≥', primary.highCut),
    '高减低的中位数差为 ' + number(primary.difference) + ' ' + figure.yUnit + '。' + ratio(primary.ratio));
  lines.push(sensitivity.ready ?
    '四分位切点敏感性检查各组为 ' + sensitivity.low.count + ' 与 ' + sensitivity.high.count + ' 行。' + ratio(sensitivity.ratio) :
    '四分位切点敏感性检查证据不足。' + sensitivity.reason);
  return lines;
}
