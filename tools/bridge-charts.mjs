import { createCanvas, Image } from '@napi-rs/canvas';

// All geometry is in the 1200-unit viewBox. At 156 mm width 23 units are 8.5 pt.
const ink = '#121820', grid = '#dce3e8';
const blue = '#006caa', orange = '#c84d12';
const colors = [blue, '#008269', ink, '#aa4d90', orange, '#694eae', '#9c7411'];
const dashes = ['', '11 4', '', '14 4 3 4', '6 4', '3 4', '15 4'];
const coord = n => Number(n.toFixed(2));
const decimal = (n, places = 4) => Number((n + Number.EPSILON).toFixed(places)).toString();

function drawing(id, caption, height) {
  const shapes = [];
  const add = xml => shapes.push(xml);
  const text = (x, y, value, size = 23, anchor = 'middle', rotate = 0) => {
    const transform = rotate ? ' transform="rotate(' + rotate + ' ' + x + ' ' + y + ')"' : '';
    const label = String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
    add('<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '" font-size="' +
      size + '"' + transform + '>' + label + '</text>');
  };
  const path = (d, stroke = ink, width = 2, dash = '', fill = 'none') => {
    add('<path d="' + d + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + width +
      (dash ? '" stroke-dasharray="' + dash : '') + '"/>');
  };
  const line = (x, y, x2, y2, ...style) => path('M' + x + ',' + y + 'L' + x2 + ',' + y2, ...style);
  const polyline = (points, ...style) => path('M' + points.map(([x, y]) => coord(x) + ',' + coord(y)).join('L'), ...style);
  const circle = (x, y, r, stroke, fill = '#fff', width = 2) => add('<circle cx="' + coord(x) +
    '" cy="' + coord(y) + '" r="' + r + '" stroke="' + stroke + '" stroke-width="' + width + '" fill="' + fill + '"/>');
  function marker(x, y, index) {
    const color = colors[index];
    const shape = index % 4;
    if (shape === 0) return circle(x, y, 5.3, color, '#fff', 2.6);
    const polygon = ['','m-5,-5h10v10h-10z','m0,-7l7,7l-7,7l-7,-7z','m0,-6.5l6,11h-12z'][shape];
    path('M' + coord(x) + ',' + coord(y) + polygon, color, 2.4, '', index > 3 ? color : '#fff');
  }
  function end() {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="' + height * 2 +
      '" viewBox="0 0 1200 ' + height + '" font-family="Times New Roman, Liberation Serif, SimSun, Noto Serif CJK SC, Noto Serif CJK JP" ' +
      'fill="#000" stroke-linejoin="round"><title>' + caption + '</title><rect width="1200" height="' +
      height + '" fill="#fff"/>\n' + shapes.join('\n') + '\n</svg>\n';
    const image = new Image();
    image.src = Buffer.from(svg);
    const canvas = createCanvas(2400, height * 2);
    canvas.getContext('2d').drawImage(image, 0, 0);
    return { id, caption, svg, png: canvas.toBuffer('image/png') };
  }
  return { add, line, text, circle, path, polyline, marker, end };
}

function scheme(params) {
  const g = drawing('scheme', '等轴重列车、简支梁与无量纲几何关系', 450);
  const L = 640, D = params.car * L / params.span;
  const a = params.axle * L / params.span, B = params.bogie * L / params.span;
  const first = 1040, left = 415, right = left + L;
  function dimension(x, x2, y, label, labelY = y - 10) {
    g.line(x, y, x2, y, ink, 1.6);
    for (const [end, dir] of [[x, 1], [x2, -1]]) {
      g.line(end, y - 10, end, y + 10, ink, 1.6);
      g.path('M' + end + ',' + y + 'l' + dir * 11 + ',-4v8z', ink, 1, '', ink);
    }
    g.text((x + x2) / 2, labelY, label, 25);
  }
  for (const x of [first, first - D, first - a, first - B, first - B - a]) {
    g.line(x, x === first || x === first - D ? 50 : 104, x, 236, '#697b83', 1.3, '5 4');
  }
  dimension(first - D, first, 51, 'D/L');
  dimension(first - B, first, 105, 'B/L');
  dimension(first - B - a, first - B, 105, 'a/L');
  for (const leading of [first - D, first]) {
    const start = leading - (D + B + a) / 2;
    const length = D - 14;
    g.path('M' + (start + 7) + ',193v-39q0,-15 15,-15h' + (length - 30) +
      'q15,0 15,15v39z', blue, 2.5, '', '#e6f1f7');
    for (const offset of [0, B]) {
      g.line(leading - offset - a - 10, 200, leading - offset + 10, 200, ink, 7);
      for (const wheel of [leading - offset, leading - offset - a]) {
        g.circle(wheel, 212, 10, ink, '#fff', 3);
        g.line(wheel, 227, wheel, 265, orange, 3.6);
        g.path('M' + wheel + ',271l-6,-15h12z', orange, 1, '', orange);
      }
    }
  }
  g.line(first - D + 43, 176, first - D + 57, 176, blue, 3);
  g.text(315, 174, '等轴重列车', 24);
  g.text(815, 174, 'η = v/(f₁D)', 26);
  g.line(909, 166, 1016, 166, ink, 3);
  g.path('M1018,166l-15,-6v12z', ink, 1, '', ink);
  g.text(20, 172, '···', 34, 'start');
  g.text(23, 256, 'Pᵢ/P = 1', 23, 'start');
  g.line(100, 275, left, 275, '#778893', 2, '10 6');
  g.path('M' + (left - 18) + ',275h676v20h-676z', ink, 2.5, '', '#dce6ec');
  for (const x of [left, right]) {
    g.path('M' + x + ',295l-19,27h38z', ink, 2);
    if (x === right) {
      for (const dx of [-11, 0, 11]) g.circle(x + dx, 328, 5, ink);
    }
    const ground = x === right ? 334 : 323;
    g.line(x - 30, ground, x + 30, ground, ink, 3);
    for (let i = -2; i <= 2; ++i) g.line(x + 11 * i, ground, x + 11 * i - 6, ground + 9, ink, 1.5);
    g.line(x, 350, x, 410, '#697b83', 1.4);
  }
  g.line(left + L / 2, 251, left + L / 2, 346, ink, 1.8, '7 5');
  g.text(left + L / 2, 375, '跨中 x/L = 1/2', 24);
  g.text(left - 36, 377, '0', 24);
  g.text(right + 34, 377, '1', 24);
  dimension(left, right, 407, 'L/L = 1', 440);
  g.text(96, 329, '单车轴列相对位置', 23, 'start');
  g.text(96, 371, '0，a/L，B/L，(B+a)/L', 24, 'start');
  return g.end();
}

// Axis ticks are chosen for comparing the whole parameter family within a panel.
const etaTicks = [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4];
function axes(g, { left, right, top, bottom, xt, yt, xlim = [xt[0], xt.at(-1)],
  ylim = [yt[0], yt.at(-1)], xlabel, ylabel, horizontalGrid = true }) {
  const x = n => left + (n - xlim[0]) * (right - left) / (xlim[1] - xlim[0]);
  const y = n => bottom - (n - ylim[0]) * (bottom - top) / (ylim[1] - ylim[0]);
  for (const v of yt) {
    if (horizontalGrid) g.line(left, y(v), right, y(v), grid, 1.5);
    g.line(left - 7, y(v), left, y(v));
    g.text(left - 14, y(v) + 8, decimal(v), 23, 'end');
  }
  for (const v of xt) {
    g.line(x(v), bottom, x(v), bottom + 7);
    g.text(x(v), bottom + 33, decimal(v));
  }
  g.line(left, top, left, bottom);
  g.line(left, bottom, right, bottom);
  g.text((left + right) / 2, bottom + 72, xlabel, 26);
  if (ylabel) g.text(left - 74, (top + bottom) / 2, ylabel, 25, 'middle', -90);
  return { x, y };
}

const families = {
  span: { title: '改变跨度', name: 'D/L', value: p => p.car / p.span },
  frequency: { title: '改变基频', name: 'f₁/f₀', value: (p, base) => p.frequency / base.frequency },
  car: { title: '改变车长', name: 'D/L', value: p => p.car / p.span, select: [20.2, 22, 25, 28, 32] },
  bogie: { title: '改变转向架中心距', name: 'B/L', value: p => p.bogie / p.span },
  axle: { title: '改变轴距', name: 'a/L', value: p => p.axle / p.span },
  damping: { title: '改变阻尼比', name: 'ζ', value: p => p.damping },
};

function familyRuns(matrix, key, levels = matrix.levels[key]) {
  const base = matrix.cases.find(c => c.key === 'base');
  return levels.map(value => value === base.params[key] ? base :
    matrix.cases.find(c => c.key === key && c.value === value));
}

// Reserve the black diamond for the common baseline in every panel.
const styleIndex = (i, n) => n === 7 && (i === 2 || i === 3) ? 5 - i : i;
function legend(g, left, y, names, columns) {
  const cell = 514 / columns;
  for (const [i, name] of names.entries()) {
    const start = left + (i % columns) * cell;
    const middle = y + Math.floor(i / columns) * 34;
    const style = styleIndex(i, names.length);
    g.line(start, middle, start + 40, middle, colors[style], 3.5, dashes[style]);
    g.marker(start + 20, middle, style);
    g.text(start + 50, middle + 8, name, 22, 'start');
  }
}

function axleDetail(g, runs) {
  const x = eta => 185 + 4200 * (eta - 0.98);
  const y = daf => 247 - 410 * (daf - 2.4);
  g.path('M185,165h168v82h-168z', ink, 1.4, '', '#fff');
  for (const daf of [2.4, 2.5, 2.6]) g.text(174, y(daf) + 7, daf, 21, 'end');
  for (const eta of [0.98, 1, 1.02]) g.text(x(eta), 272, eta, 21);
  g.text(267, 296, 'η', 22);
  runs.forEach((run, i) => {
    const section = run.rows.filter(r => r.eta >= 0.98 && r.eta <= 1.02);
    g.polyline(section.map(r => [x(r.eta), y(r.daf)]), colors[i], 3, dashes[i]);
  });
}

function curves(matrix, id, caption, keys) {
  const g = drawing(id, caption, 594);
  for (const [panel, key] of keys.entries()) {
    const left = 100 + 600 * panel;
    const family = families[key];
    const runs = familyRuns(matrix, key, family.select);
    const base = runs.find(c => c.key === 'base');
    const highest = Math.max(...runs.map(c => c.peak.daf));
    const step = highest > 4 ? 1 : 0.5;
    const yt = Array.from({ length: Math.ceil((highest - 1) / step) + 1 }, (_, i) => 1 + i * step);
    const { x, y } = axes(g, { left, right: left + 472, top: 148, bottom: 510, xt: etaTicks, yt,
      ylim: [0.8, yt.at(-1)], xlabel: '速度比  η = v/(f₁D)', ylabel: '动力系数  DAF' });
    g.text(left + 224, 35, (panel ? '(b)  ' : '(a)  ') + family.title + '   ' + family.name, 27);
    const names = runs.map(run => decimal(family.value(run.params, base.params), 5));
    legend(g, left - (runs.length > 5 ? 32 : 10), 74, names, runs.length > 5 ? 4 : 3);
    runs.forEach((run, i) => {
      g.add('<g id="' + key + '-' + i + '">');
      const style = styleIndex(i, runs.length);
      g.polyline(run.rows.map(row => [x(row.eta), y(row.daf)]), colors[style], 3.2, dashes[style]);
      g.add('</g>');
    });
    // Offsetting markers lets the reader see every curve even at exact overlap.
    runs.forEach((run, i) => {
      const interval = 30 * runs.length;
      for (let j = 15 + 30 * i; j < run.rows.length; j += interval) {
        const row = run.rows[j];
        g.marker(x(row.eta), y(row.daf), styleIndex(i, runs.length));
      }
    });
    if (key === 'axle') axleDetail(g, runs);
    if (key === 'frequency') {
      const diff = Math.max(...runs.map(c => Math.max(...c.rows.map((r, i) => Math.abs(r.daf - base.rows[i].daf)))));
      const [value, exponent] = diff.toExponential(2).split('e');
      const power = exponent.replace(/[0-9+-]/g, c => '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'['0123456789+-'.indexOf(c)]);
      const label = diff === 0 ? '0' : value + ' × 10' + power;
      g.text(left + 15, 195, 'max |ΔDAF| = ' + label, 23, 'start');
    }
  }
  return g.end();
}

// The colour scale is shared by both views. Collect adjacent cells of the same
// shade in editable paths, keeping the actual grid support at its two edges.
const palette = Array.from({ length: 128 }, (_, i) => {
  const stops = [[243, 247, 250], [167, 221, 215], [43, 161, 157], [23, 98, 136], [39, 38, 91]];
  const p = 4 * i / 127, index = Math.min(3, Math.floor(p));
  const rgb = stops[index].map((value, j) => Math.round(value + (p - index) * (stops[index + 1][j] - value)));
  return 'rgb(' + rgb.join(',') + ')';
});
const shade = daf => Math.max(0, Math.min(127, Math.round(127 * (daf - 0.9) / 2.1)));
const lengthRatio = run => run.params.car / run.params.span;

function responseMaps(runs) {
  const g = drawing('map', '车长比与两种速度比下的动力系数分布及主峰轨迹', 616);
  const low = lengthRatio(runs[0]), high = lengthRatio(runs.at(-1));
  const step = (high - low) / (runs.length - 1);
  const bottom = 442;
  for (let panel = 0; panel < 2; panel++) {
    const left = 104 + 600 * panel;
    const { x, y } = axes(g, { left, right: left + 467, top: 66, bottom, xt: etaTicks,
      xlim: [panel ? 0.1 : 0.2, 1.4], yt: [0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1],
      ylim: [low - step / 2, high + step / 2], xlabel: panel ? '速度比  r = v/(f₁L)' : '速度比  η = v/(f₁D)',
      ylabel: '车长比  D/L', horizontalGrid: false });
    g.text(left + 224, 35, panel ? '(b)  以跨度归一化' : '(a)  以车长归一化', 27);
    const peaks = [];
    for (const [index, run] of runs.entries()) {
      const ratio = lengthRatio(run);
      const scale = panel ? ratio : 1;
      const xAt = row => x(row.eta * scale);
      const rowTop = y(ratio + step / 2);
      const rowHeight = y(ratio - step / 2) - rowTop;
      const strips = new Map();
      let start = xAt(run.rows[0]);
      for (const [j, row] of run.rows.entries()) {
        const color = shade(row.daf);
        const next = run.rows[j + 1];
        if (next && shade(next.daf) === color) continue;
        const end = next ? (xAt(row) + xAt(next)) / 2 : xAt(row);
        const segment = 'M' + coord(start) + ',' + coord(rowTop) + 'h' + coord(end - start + 0.08) +
          'v' + coord(rowHeight + 0.08) + 'H' + coord(start) + 'z';
        strips.set(color, (strips.get(color) ?? '') + segment);
        start = end;
      }
      g.add('<g id="field-' + panel + '-' + index + '" shape-rendering="crispEdges">');
      for (const [color, path] of strips) g.path(path, palette[color], 0.35, '', palette[color]);
      g.add('</g>');
      peaks.push([xAt(run.peak), y(ratio)]);
    }
    for (const [px, py] of peaks) g.circle(px, py, 3.6, '#fff', ink, 1.5);
  }
  g.text(57, 565, 'DAF', 24, 'start');
  palette.forEach((color, i) => {
    g.path('M' + (136 + i * 5) + ',545h5v21h-5z', color, 0.8, '', color);
  });
  for (const tick of [0.9, 1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3]) {
    const px = 136 + 640 * (tick - 0.9) / 2.1;
    g.line(px, 568, px, 574);
    g.text(px, 600, tick.toFixed(1));
  }
  g.circle(864, 558, 5.5, '#fff', ink);
  g.text(884, 567, '全域网格主峰', 24, 'start');
  return g.end();
}

function competingPeaks(runs) {
  const g = drawing('branches', '车长比变化下的竞争峰幅值与主峰切换', 530);
  const options = { xt: [0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1], xlim: [0.62, 1.01], top: 110,
    bottom: 442, xlabel: '车长比  D/L' };
  const amplitude = axes(g, { ...options, left: 100, right: 573, ylabel: '带内峰值  DAF', yt: [1, 1.5, 2, 2.5, 3] });
  const location = axes(g, { ...options, left: 700, right: 1173, ylabel: '主峰速度比  η', yt: [0.4, 0.6, 0.8, 1, 1.2] });
  g.text(328, 35, '(a)  两个速度带的峰值', 27);
  g.text(918, 35, '(b)  全域主峰所在速度比', 27);
  const bands = [[0.9, 1.1], [0.45, 0.55]];
  for (const [i, [lo, hi]] of bands.entries()) {
    const color = i ? orange : blue;
    const dash = i ? '10 5' : '';
    const legendX = 113 + 252 * i;
    g.line(legendX, 75, legendX + 48, 75, color, 3.5, dash);
    g.text(legendX + 58, 82, 'η ∈ [' + lo + ', ' + hi + ']', 23, 'start');
    const series = runs.map(run => {
      const peak = Math.max(...run.rows.filter(row => row.eta >= lo && row.eta <= hi).map(row => row.daf));
      return [amplitude.x(lengthRatio(run)), amplitude.y(peak)];
    });
    g.polyline(series, color, 3.8, dash);
    for (let j = 0; j < series.length; j += 4) g.circle(...series[j], 4, color, '#fff', 2.5);
  }
  // No interpolation across a change of the dominant peak.
  for (const run of runs) {
    const eta = run.peak.eta;
    const color = eta > 0.75 ? blue : orange;
    g.circle(location.x(lengthRatio(run)), location.y(eta), 4.2, color, color, 1.3);
  }
  g.text(928, 81, 'η ∈ [0.2, 1.4]', 24);
  const switches = runs.flatMap((run, i) => i && run.peak.eta < 0.75 && runs[i - 1].peak.eta > 0.75 ? [i] : []);
  const isolated = switches.find(i => runs[i + 1]?.peak.eta > 0.75);
  if (isolated !== undefined) {
    const point = runs[isolated], x = location.x(lengthRatio(point));
    g.text(837, 323, lengthRatio(point).toFixed(5), 22);
    g.polyline([[808, 330], [x, 354], [x, location.y(point.peak.eta) - 11]], ink, 1.5);
  }
  if (switches.length && runs.at(-1).peak.eta < 0.75) {
    const i = switches.at(-1);
    const a = lengthRatio(runs[i - 1]), b = lengthRatio(runs[i]);
    g.text(955, 246, a.toFixed(5) + ' → ' + b.toFixed(5), 22);
    g.polyline([[1059, 237], [location.x(a), 213], [location.x(a), location.y(runs[i - 1].peak.eta) + 10]], ink, 1.5);
    g.polyline([[1059, 248], [location.x(b), 278], [location.x(b), location.y(runs[i].peak.eta) - 10]], ink, 1.5);
  }
  return g.end();
}

function timeHistory(base, { integration, history }) {
  const g = drawing('history', '基准主峰速度下的跨中时程与归一化误差', 530);
  const run = integration.find(c => c.family === 'base' && c.eta === base.peak.eta);
  if (!run || !history.length || history.some(h => h.speed_kmh !== run.speed_kmh)) {
    throw new Error('独立积分时程与基准主峰工况不匹配。');
  }
  const frequency = base.params.frequency;
  const stat = run.rk4_static_mm;
  const options = { xt: [0, 2, 4, 6, 8, 10, 12], xlim: [0, 13.2], top: 110, bottom: 442,
    xlabel: '无量纲时间  τ = f₁t' };
  for (let panel = 0; panel < 2; ++panel) {
    const left = 100 + 600 * panel;
    const { x, y } = axes(g, { ...options, left, right: left + 473,
      yt: panel ? [-3, -2, -1, 0, 1, 2, 3] : [-2, -1, 0, 1, 2, 3] });
    const label = panel ? '10⁹ Δw / w' : '跨中挠度  w / w';
    g.add('<text transform="translate(' + (left - 62) + ',276) rotate(-90)" font-size="25" text-anchor="middle">' +
      label + '<tspan dy="6" font-size="19">stat,max</tspan></text>');
    const exit = x(run.exit_s * frequency);
    g.line(left, y(0), left + 473, y(0), '#8996a2', 1.5);
    g.line(exit, 110, exit, 442, ink, 1.8, '6 5');
    g.text(exit + 10, 141, '末轴离桥', 22, 'start');
    const series = (property, scale = 1) => history.map(h => [x(h.time_s * frequency), y(h[property] * scale / stat)]);
    if (!panel) {
      g.text(336, 35, '(a)  主峰工况  η = ' + run.eta, 27);
      g.line(135, 75, 183, 75, blue, 3.5);
      g.text(193, 82, '解析事件法', 23, 'start');
      g.line(391, 75, 439, 75, orange, 3.2, '9 7');
      g.text(449, 82, 'RK4', 23, 'start');
      g.polyline(series('production_mm'), blue, 4);
      g.polyline(series('rk4_mm'), orange, 3.2, '9 7');
      g.circle(x(run.production_peak_s * frequency), y(run.production_DAF), 5.5, ink, '#fff', 2.8);
    } else {
      g.text(936, 35, '(b)  归一化误差', 27);
      g.text(936, 82, 'Δw = 解析事件法 − RK4', 23);
      g.polyline(series('error_mm', 1e9), blue, 2.1);
    }
  }
  return g.end();
}

export function bridgeCharts(matrix, independent) {
  const cars = familyRuns(matrix, 'car');
  const base = matrix.cases.find(c => c.key === 'base');
  return [
    scheme(base.params),
    curves(matrix, 'span-frequency', '跨径比与频率比对跨中动力系数的影响', ['span', 'frequency']),
    curves(matrix, 'car-bogie', '车长与转向架中心距变化下的动力放大曲线', ['car', 'bogie']),
    curves(matrix, 'axle-damping', '轴距比与阻尼比对动力放大的影响', ['axle', 'damping']),
    responseMaps(cars),
    competingPeaks(cars),
    ...(independent ? [timeHistory(base, independent)] : []),
  ];
}
