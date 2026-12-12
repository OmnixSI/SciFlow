import { plotLabels } from '../src/series.mjs';

function range(values) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (low !== high) return [low, high];
  const delta = Math.max(1, Math.abs(low) * 0.08);
  return [Math.max(-Number.MAX_VALUE, low - delta), Math.min(Number.MAX_VALUE, high + delta)];
}

const numericLabel = value => Number(value.toPrecision(5)).toString();
const blue = '#1D5B88', orange = '#D87935';

function verticalAxis(values) {
  const [low, high] = range(values);
  const target = (high - low) / 5;
  const unit = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].map(n => n * unit).find(n => n >= target);
  const first = Math.floor(low / step), last = Math.ceil(high / step);
  if (!Number.isFinite(first * step) || !Number.isFinite(last * step) || last <= first) return [low, high, 5];
  return [first * step, last * step, last - first];
}

export function drawPlot(canvas, figure, w = 980, h = 456) {
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  const scale = w / 980;
  const left = 120 * scale, right = w - 42 * scale, top = 65 * scale, bottom = h - 82 * scale;
  const bars = figure.mark === 'bar';
  const [xmin, xmax] = range(figure.points.map(point => point.x));
  const values = figure.points.map(point => point.y);
  if (bars) values.push(0);
  if (figure.compareY) values.push(...figure.points.map(point => point.compare));
  const [ymin, ymax, ticks] = verticalAxis(values);
  const normalize = (value, low, high) => Number.isFinite(high - low) ?
    (value - low) / (high - low) : (value / 2 - low / 2) / (high / 2 - low / 2);
  const x = value => left + normalize(value, xmin, xmax) * (right - left);
  const y = value => bottom - normalize(value, ymin, ymax) * (bottom - top);
  const label = (text, xpos, ypos, size, align, maxWidth) => {
    g.fillStyle = '#000';
    g.font = size * scale + 'px "Times New Roman", "SimSun", "Noto Serif CJK SC", serif';
    g.textAlign = align;
    g.fillText(text, xpos, ypos, maxWidth);
  };
  const line = (x1, y1, x2, y2, color = '#000') => {
    g.strokeStyle = color;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  };

  g.lineWidth = scale;
  const zeroTolerance = Math.max(Math.abs(ymax), Math.abs(ymin)) * 1e-12;
  for (let i = 0; i <= ticks; i++) {
    const fraction = i / ticks;
    const tickY = bottom - fraction * (bottom - top);
    line(left, tickY, right, tickY, '#DEE4EA');
    const tick = ymin * (1 - fraction) + ymax * fraction;
    label(numericLabel(Math.abs(tick) < zeroTolerance ? 0 : tick), left - 10 * scale, tickY + 5 * scale,
      17, 'right', 76 * scale);
    if (!bars) {
      label(numericLabel(xmin * (1 - fraction) + xmax * fraction), left + fraction * (right - left),
        bottom + 26 * scale, 17, 'center', 82 * scale);
    }
  }
  line(left, top, left, bottom);
  line(left, bottom, right, bottom);
  const labels = plotLabels(figure);
  label(labels.x, (left + right) / 2, h - 13 * scale, 19, 'center', right - left);
  g.save();
  g.translate(25 * scale, (top + bottom) / 2);
  g.rotate(-Math.PI / 2);
  label(labels.y, 0, 0, 19, 'center', bottom - top);
  g.restore();

  if (bars) {
    const points = [];
    const width = (right - left) / figure.points.length;
    const stride = Math.ceil(figure.points.length / 20);
    const series = figure.compareY ? [figure.y, figure.compareY] : [figure.y];
    if (figure.compareY) {
      for (const [i, name] of labels.legend.entries()) {
        const start = left + (right - left) * i / 2;
        g.fillStyle = i === 0 ? blue : orange;
        g.fillRect(start, 22 * scale, 17 * scale, 17 * scale);
        label(name, start + 26 * scale, 36 * scale, 18, 'left', (right - left) / 2 - 42 * scale);
      }
    }
    const zero = y(0);
    const barWidth = width * (figure.compareY ? 0.37 : 0.68);
    for (const [i, point] of figure.points.entries()) {
      const center = left + (i + 0.5) * width;
      if (i % stride === 0) {
        g.save();
        g.translate(center, bottom + 15 * scale);
        g.rotate(-Math.PI / 4);
        label(numericLabel(point.x), 0, 4 * scale, 16, 'right', 56 * scale);
        g.restore();
      }
      for (const [j, name] of series.entries()) {
        const value = j === 0 ? point.y : point.compare;
        const px = center + (figure.compareY ? (j - 0.5) * 0.4 * width : 0);
        const py = y(value);
        g.fillStyle = j === 0 ? blue : orange;
        g.fillRect(px - barWidth / 2, Math.min(py, zero), barWidth, Math.abs(py - zero));
        points.push({ row: point.row, x: point.x, y: value, series: name, px, py, zero, barWidth });
      }
    }
    line(left, zero, right, zero);
    return points;
  }

  const groups = figure.comparison?.primary;
  if (groups?.ready && groups.lowCut >= xmin && groups.highCut <= xmax) {
    g.save();
    g.setLineDash([5 * scale, 5 * scale]);
    for (const cut of [groups.lowCut, groups.highCut]) line(x(cut), top, x(cut), bottom, '#7a8896');
    g.restore();
    label('低组', (x(groups.lowCut) + left) / 2, top - 10 * scale, 17, 'center', 100 * scale);
    label('高组', (x(groups.highCut) + right) / 2, top - 10 * scale, 17, 'center', 100 * scale);
  }
  const points = figure.points.map(point => ({ ...point, px: x(point.x), py: y(point.y) }));
  if (figure.mark !== 'scatter') {
    g.strokeStyle = blue;
    g.lineWidth = 2.5 * scale;
    g.beginPath();
    points.forEach((point, index) => index ? g.lineTo(point.px, point.py) : g.moveTo(point.px, point.py));
    g.stroke();
  }
  if (figure.mark === 'scatter' || points.length <= 50) {
    for (const point of points) {
      g.fillStyle = !groups?.ready || point.x <= groups.lowCut ? blue :
        point.x >= groups.highCut ? orange : '#8b97a3';
      g.beginPath();
      g.arc(point.px, point.py, scale * (points.length > 500 ? 1.7 : 3.6), 0, 2 * Math.PI);
      g.fill();
    }
  }
  return points;
}

// For bars, every pixel inside the rectangle identifies the original data row.
export function closestPoint(points, xpos, ypos) {
  const distance = point => {
    if (!point.barWidth) return Math.hypot(point.px - xpos, point.py - ypos);
    const dx = Math.max(0, Math.abs(point.px - xpos) - point.barWidth / 2);
    const dy = Math.max(0, Math.min(point.py, point.zero) - ypos, ypos - Math.max(point.py, point.zero));
    return Math.hypot(dx, dy);
  };
  return points.reduce((best, point) => distance(point) < distance(best) ? point : best);
}

export function traceCanvas(root, project) {
  const area = root.querySelector('.graph-grid');
  const canvas = root.querySelector('.graph-lines');
  if (!area || !canvas) return;
  const zone = area.getBoundingClientRect();
  canvas.width = area.offsetWidth;
  canvas.height = area.offsetHeight;
  const g = canvas.getContext('2d');
  const style = getComputedStyle(area);
  const inheritedColor = style.getPropertyValue('--edge-inherited').trim();
  const candidateColor = style.getPropertyValue('--edge-candidate').trim();
  const adoptedColor = style.getPropertyValue('--edge-adopted').trim();
  const node = id => [...area.querySelectorAll('[data-node]')].find(element => element.dataset.node === id)?.getBoundingClientRect();
  function edge(a, b, color, dash, width) {
    const start = node(a), end = node(b);
    if (a === b || !start || !end) return;
    const sameLane = Math.abs(end.left - start.left) < 12;
    const x1 = (sameLane ? start.right - 9 : start.right) - zone.left;
    const x2 = (sameLane ? end.right - 4 : end.left) - zone.left;
    const y1 = start.top + start.height * 0.52 - zone.top;
    const y2 = end.top + end.height * 0.48 - zone.top;
    const span = sameLane ? 24 : Math.max(12, (x2 - x1) * .55);
    g.beginPath();
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = width;
    g.setLineDash(dash);
    g.moveTo(x1, y1);
    g.bezierCurveTo(x1 + span, y1, x2 + (sameLane ? span : -span), y2, x2, y2);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(x2, y2, width + 1.2, 0, Math.PI * 2);
    g.fill();
  }
  for (const session of project.sessions) {
    if (session.parentId && session.inherited) edge(session.parentId, session.id, inheritedColor, [4, 4], 1.2);
  }
  const highlightedEdges = [];
  for (const output of project.artifacts) {
    const active = project.selected[output.stage] === output.id;
    for (const input of output.inputs) {
      const consumed = project.artifacts.find(item => item.id === input.id);
      if (!consumed) continue;
      const highlighted = active && project.selected[consumed.stage] === consumed.id;
      if (highlighted) highlightedEdges.push([consumed.sessionId, output.sessionId]);
      else edge(consumed.sessionId, output.sessionId, candidateColor, [3, 4], 1);
    }
  }
  for (const [from, to] of highlightedEdges) edge(from, to, adoptedColor, [], 2.6);
}
