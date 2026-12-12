function range(values) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (low !== high) return [low, high];
  const delta = Math.max(1, Math.abs(low) * 0.08);
  return [low - delta, high + delta];
}

const numericLabel = value => Number(value.toPrecision(4)).toString();

export function drawPlot(canvas, figure, w = 980, h = 456) {
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  const left = 112, right = w - 38, top = 68, bottom = h - 70;
  const [xmin, xmax] = range(figure.points.map(point => point.x));
  const [ymin, ymax] = range(figure.points.map(point => point.y));
  const normalize = (value, low, high) => (value / 2 - low / 2) / (high / 2 - low / 2);
  const x = value => left + normalize(value, xmin, xmax) * (right - left);
  const y = value => bottom - normalize(value, ymin, ymax) * (bottom - top);
  const label = (text, xpos, ypos, size = 14, color = '#526367', align = 'left') => {
    g.fillStyle = color;
    g.font = '900 ' + size + 'px "HarmonyOS Sans SC Black", "PingFang SC", "Microsoft YaHei", sans-serif';
    g.textAlign = align;
    g.fillText(text, xpos, ypos);
  };
  label(figure.source + ' · ' + figure.datasetName, left, 32, 19, '#132c2f');
  for (let i = 0; i <= 5; i++) {
    const tick = (i / 5) * (bottom - top);
    g.strokeStyle = '#e5ebec';
    g.beginPath();
    g.moveTo(left, bottom - tick);
    g.lineTo(right, bottom - tick);
    g.stroke();
    label(numericLabel(ymin * (1 - i / 5) + ymax * (i / 5)), left - 12, bottom - tick + 5, 14, '#526367', 'right');
    label(numericLabel(xmin * (1 - i / 5) + xmax * (i / 5)), left + (i / 5) * (right - left), bottom + 26, 14, '#526367', 'center');
  }
  g.strokeStyle = '#879b9d';
  g.beginPath();
  g.moveTo(left, top);
  g.lineTo(left, bottom);
  g.lineTo(right, bottom);
  g.stroke();
  const groups = figure.comparison?.primary;
  if (groups?.ready && groups.lowCut >= xmin && groups.highCut <= xmax) {
    g.save();
    g.strokeStyle = '#7a8896';
    g.setLineDash([5, 5]);
    for (const cut of [groups.lowCut, groups.highCut]) {
      g.beginPath();
      g.moveTo(x(cut), top);
      g.lineTo(x(cut), bottom);
      g.stroke();
    }
    g.restore();
    label('低组', (x(groups.lowCut) + left) / 2, top - 10, 14, '#245bb1', 'center');
    label('高组', (x(groups.highCut) + right) / 2, top - 10, 14, '#974524', 'center');
  }
  const points = figure.points.map(point => ({ ...point, px: x(point.x), py: y(point.y) }));
  g.strokeStyle = '#3f4fbb';
  g.lineWidth = 2.5;
  if (figure.mark !== 'scatter') {
    g.beginPath();
    points.forEach((point, index) => index ? g.lineTo(point.px, point.py) : g.moveTo(point.px, point.py));
    g.stroke();
  }
  for (const point of points) {
    g.fillStyle = !groups?.ready ? '#5469d6' : point.x <= groups.lowCut ? '#245bb1' :
      point.x >= groups.highCut ? '#ad4c28' : '#8b97a3';
    g.beginPath();
    g.arc(point.px, point.py, points.length > 500 ? 1.7 : 3.6, 0, 2 * Math.PI);
    g.fill();
  }
  label(figure.x + (figure.xUnit ? ' / ' + figure.xUnit : ''), (left + right) / 2, h - 16, 15, '#264349', 'center');
  g.save();
  g.translate(25, (top + bottom) / 2);
  g.rotate(-Math.PI / 2);
  label(figure.y + (figure.yUnit ? ' / ' + figure.yUnit : ''), 0, 0, 15, '#264349', 'center');
  g.restore();
  return points;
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
