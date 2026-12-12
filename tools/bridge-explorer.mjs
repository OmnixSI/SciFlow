const factors = ['span', 'frequency', 'car', 'axle', 'bogie', 'damping'];

// Only numbers and the six known keys cross into the standalone document.
function chartData({ eta, cases, levels }) {
  const base = cases.find(item => item.key === 'base');
  const numeric = value => {
    if (!Number.isFinite(value)) throw new Error('工况包含无效数值。');
    return value;
  };
  if (!base || eta.length < 2 || eta.some((value, i) => !(numeric(value) > 0) || i && value <= eta[i - 1])) {
    throw new Error('需要基准工况和严格递增的速度比网格。');
  }
  const keys = [...factors, 'cars', 'mass', 'load'];
  const params = Object.fromEntries(keys.map(key => [key, numeric(base.params[key])]));
  const groups = {};
  const curves = [];
  function store(item) {
    if (item?.rows.length !== eta.length) throw new Error('工况缺失或速度比网格不完整。');
    const series = { daf: [], refined: [], time: [], exit: [], stat: numeric(item.rows[0].stat), peak: 0 };
    item.rows.forEach((point, i) => {
      if (eta[i] !== point.eta || !(point.daf > 0) || point.stat !== series.stat) throw new Error('工况网格或静力基准不一致。');
      for (const field of ['daf', 'refined', 'time', 'exit']) series[field].push(numeric(point[field]));
      if (point.daf > series.daf[series.peak]) series.peak = i;
    });
    return curves.push(series) - 1;
  }
  const reference = store(base);
  for (const key of factors) {
    const values = levels[key];
    if (!values?.includes(params[key]) || values.length < 2) throw new Error('各组需含基准参数及对照工况。');
    groups[key] = values.map(value => {
      if (value === params[key]) return { value, index: reference };
      const item = cases.find(entry => entry.key === key && entry.value === value);
      if (!item || keys.some(k => item.params[k] !== (k === key ? value : params[k]))) throw new Error('单因素工况参数不一致。');
      return { value: numeric(value), index: store(item) };
    });
  }
  return { eta, params, groups, curves };
}

// Included verbatim in the HTML, so all runtime state stays inside this function.
function explore({ eta, params, groups, curves }) {
  const get = id => document.getElementById(id);
  const write = (id, value) => { get(id).textContent = value; };
  const reference = curves[0];
  const factors = {
    span: ['跨度', 'D/L', p => p.car / p.span, 'L', 'm'],
    frequency: ['基频', 'f₁/f₀', p => p.frequency / params.frequency, 'f₁', 'Hz'],
    car: ['车长', 'D/L', p => p.car / p.span, 'D', 'm'],
    axle: ['轴距', 'a/L', p => p.axle / p.span, 'a', 'm'],
    bogie: ['转向架中心距', 'B/L', p => p.bogie / p.span, 'B', 'm'],
    damping: ['阻尼比', 'ζ', p => p.damping, 'ζ', ''],
  };
  const fmt = (number, digits = 5) => Number(number.toFixed(digits)).toString();
  const signed = value => (value > 0 ? '+' : '') + value.toFixed(2) + '%';
  const speed = (p, i) => 3.6 * p.frequency * p.car * eta[i];
  const chart = get('plot');
  const slider = get('eta');
  const selector = get('level');
  let key = 'span', chosen = params, curve = reference, limits, axes;
  slider.max = eta.length - 1;
  slider.value = curve.peak;

  function ratio(p) {
    const [, name, value] = factors[key];
    return name + ' = ' + fmt(value(p));
  }

  function units(p) {
    const [, , , symbol, unit] = factors[key];
    return unit ? symbol + ' = ' + p[key] + ' ' + unit : fmt(100 * p.damping) + '%';
  }

  function chooseGroup(next) {
    key = next;
    const group = groups[key];
    for (const button of get('groups').children) button.setAttribute('aria-pressed', button.value === key);
    selector.replaceChildren(...group.map(({ value, index }, position) => {
      const p = { ...params, [key]: value };
      const label = ratio(p) + '　' + units(p) + (index === 0 ? '（基准）' : '');
      return new Option(label, position, false, index === 0);
    }));
    limits = eta.map((_, i) => {
      const values = group.map(({ index }) => curves[index].daf[i]);
      return [Math.min(...values), Math.max(...values)];
    });
    write('family', factors[key][0] + '组包络 · ' + group.length + ' 档');
    write('baseline', '基准 ' + ratio(params));
    selectCase();
  }

  function selectCase() {
    const { value, index } = groups[key][Number(selector.value)];
    chosen = { ...params, [key]: value };
    curve = curves[index];
    get('prev').disabled = selector.selectedIndex === 0;
    get('next').disabled = selector.selectedIndex === groups[key].length - 1;
    write('active', ratio(chosen));
    write('peakDaf', curve.daf[curve.peak].toFixed(5));
    write('peakInfo', 'η = ' + eta[curve.peak].toFixed(3) + '　·　' + speed(chosen, curve.peak).toFixed(2) + ' km/h');
    write('peakDelta', '与基准峰值相比　' + signed((curve.daf[curve.peak] / reference.daf[reference.peak] - 1) * 100));
    write('factors', Object.keys(factors).map(k => {
      const [, , , symbol, unit] = factors[k];
      return symbol + ' = ' + chosen[k] + (unit ? ' ' + unit : '');
    }).join('　'));
    write('ratios', ['car', 'frequency', 'axle', 'bogie'].map(k =>
      factors[k][1] + ' = ' + fmt(factors[k][2](chosen))).join('　'));
    draw();
  }

  function draw() {
    const width = chart.clientWidth;
    const height = chart.clientHeight;
    const left = 42, right = width - 21, top = 32, bottom = height - 50;
    const max = Math.ceil(Math.max(...limits.map(pair => pair[1])) * 2) / 2;
    const ticks = width < 550 ? 4 : 6;
    const x = value => left + (right - left) * (value - eta[0]) / (eta.at(-1) - eta[0]);
    const y = value => bottom - (bottom - top) * value / max;
    axes = { x, y, left, right, top, bottom };
    const points = values => values.map((value, i) => x(eta[i]).toFixed(2) + ',' + y(value).toFixed(2));
    const grid = [];
    for (let i = 0; i <= ticks; i++) {
      const value = eta[0] + (eta.at(-1) - eta[0]) * i / ticks;
      grid.push(`<path class="grid" d="M${x(value)},${top} V${bottom}"/>
        <text x="${x(value)}" y="${bottom + 21}">${fmt(value, 3)}</text>`);
    }
    const step = Math.max(0.5, Math.ceil(max / 4) / 2);
    for (let value = 0; value <= max; value += step) {
      grid.push(`<path class="grid" d="M${left},${y(value)} H${right}"/>
        <text x="${left - 20}" y="${y(value) + 4}">${fmt(value)}</text>`);
    }
    const envelope = [...points(limits.map(pair => pair[0])), ...points(limits.map(pair => pair[1])).reverse()];
    const px = x(eta[curve.peak]), py = y(curve.daf[curve.peak]);
    const baseline = get('compare').checked && curve !== reference ?
      `<polyline class="ref" points="${points(reference.daf).join(' ')}"/>` : '';
    chart.innerHTML = `<text x="${left}" y="17">DAF</text>${grid.join('')}
      <text x="${(left + right) / 2}" y="${height - 5}">速度比 η = v / (f₁D)</text>
      <polygon fill="#d9eeea" fill-opacity=".8" points="${envelope.join(' ')}"/>
      ${baseline}<polyline class="line" points="${points(curve.daf).join(' ')}"/>
      <line id="guide" stroke="#143a42" stroke-dasharray="3 4"/>
      <path d="M${px},${py - 10} l10,10 -10,10 -10,-10 Z" fill="#d0571a"/>
      <text class="peak" x="${px > width / 2 ? px - 55 : px + 55}" y="${py - 9}">峰 ${curve.daf[curve.peak].toFixed(4)}</text>
      <circle id="cursor" fill="#fff" stroke="#006a65" stroke-width="3" r="4.5"/>`;
    move();
  }

  function move() {
    const i = Number(slider.value);
    const daf = curve.daf[i], velocity = speed(chosen, i);
    const x = axes.x(eta[i]);
    get('guide').setAttribute('x1', x);
    get('guide').setAttribute('x2', x);
    get('guide').setAttribute('y1', axes.top);
    get('guide').setAttribute('y2', axes.bottom);
    get('cursor').setAttribute('cx', x);
    get('cursor').setAttribute('cy', axes.y(daf));
    const label = 'η = ' + eta[i].toFixed(3) + '　·　' + velocity.toFixed(2) + ' km/h';
    slider.setAttribute('aria-valuetext', label);
    write('speed', label);
    write('daf', daf.toFixed(5));
    write('baseDaf', reference.daf[i].toFixed(5) + '　' + speed(params, i).toFixed(2) + ' km/h');
    write('delta', signed((daf / reference.daf[i] - 1) * 100));
    write('displacement', (daf * curve.stat).toFixed(5) + ' / ' + curve.stat.toFixed(5) + ' mm');
    write('time', curve.time[i].toFixed(3) + ' / ' + curve.exit[i].toFixed(3) + ' s');
    write('fine', curve.refined[i].toFixed(5));
    write('error', (Math.abs(curve.refined[i] / daf - 1) * 100).toFixed(6) + '%');
  }

  for (const [name, [label]] of Object.entries(factors)) {
    const button = document.createElement('button');
    button.value = name;
    button.textContent = label;
    button.onclick = () => chooseGroup(name);
    get('groups').append(button);
  }
  selector.onchange = selectCase;
  get('prev').onclick = () => { selector.selectedIndex--; selectCase(); };
  get('next').onclick = () => { selector.selectedIndex++; selectCase(); };
  get('compare').onchange = draw;
  slider.oninput = move;
  get('peak').onclick = () => { slider.value = curve.peak; move(); };
  chart.onclick = event => {
    const { left, right } = axes;
    const ratio = (event.clientX - chart.getBoundingClientRect().left - left) / (right - left);
    const target = eta[0] + ratio * (eta.at(-1) - eta[0]);
    slider.value = eta.reduce((best, value, i) => Math.abs(value - target) < Math.abs(eta[best] - target) ? i : best, 0);
    move();
  };
  window.addEventListener('resize', draw);
  write('scope', params.cars + ' 辆等轴重列车 · 每轴 ' + params.load + ' kN · 梁质量线密度 ' + params.mass +
    ' kg/m · 基准频率 f₀ = ' + params.frequency + ' Hz');
  write('samples', curves.length + ' 组工况，每组 ' + eta.length + ' 个速度点。');
  chooseGroup(key);
}

export function bridgeExplorer(matrix) {
  const payload = JSON.stringify(chartData(matrix)).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>列车过桥 · 跨中挠度动力系数</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f6f5;color:#142c32;font:15px/1.55 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1320px;margin:auto;padding:28px 3.5vw}h1,h2,p,dl{margin:0}h1{font-size:clamp(22px,3vw,32px);letter-spacing:-.025em}
h2{font-size:18px}p,#legend,dt{color:#465e64}p{margin-top:5px}button,select{font:inherit;color:inherit;cursor:pointer;background:white;border:1px solid #b5c8c7;border-radius:7px;padding:7px 13px}
button:hover,select:hover{border-color:#006a65}button:disabled{opacity:.38;cursor:default}button[aria-pressed=true],#peak{background:#006a65;border-color:#006a65;color:#fff}
.row,#groups,#legend{display:flex;align-items:center;flex-wrap:wrap;gap:7px}.row{justify-content:space-between}nav{margin:20px 0 15px}select{max-width:100%;min-width:218px}
.columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(328px,30%);gap:16px}section,aside{background:white;border:1px solid #dbe5e3;border-radius:12px;min-width:0;padding:20px}
#legend{font-size:14px;gap:18px}#legend span:before{display:inline-block;content:"";vertical-align:middle;width:22px;margin-right:6px;border-top:3px solid #006a65}
#legend #family:before{border-width:10px;border-color:#d9eeea}input{accent-color:#006a65}#baseline{border-bottom:2px dashed #626c89}
svg{display:block;width:100%;height:clamp(305px,39vh,445px);margin:10px 0 19px;cursor:crosshair}svg text{font:13px system-ui,sans-serif;text-anchor:middle;fill:#233a41}
.grid{stroke:#d9e2e2}.line,.ref{fill:none;stroke:#006a65;stroke-width:2.6;stroke-linejoin:round}.ref{stroke:#626c89;stroke-width:2;stroke-dasharray:6 4}
.peak{fill:#983a0c;font-weight:700;paint-order:stroke;stroke:white;stroke-width:4px;stroke-linejoin:round}
#eta{width:100%;margin:14px 0 0}#speed{font-size:18px;font-weight:650}#peakDaf{display:block;font-size:34px;color:#ae430d;line-height:1.3;margin-top:5px}
aside h2:nth-of-type(2){padding-top:15px;margin-top:15px;border-top:1px solid #dbe5e3}dl{display:grid;grid-template-columns:auto 1fr;gap:10px 6px;margin-top:14px;font-size:14px}
dd{margin:0;text-align:right;font-weight:600}#daf{color:#006a65;font-size:19px}footer{margin-top:20px;font-size:14px}#factors,#ratios{color:#142c32}
@media(max-width:900px){.columns{grid-template-columns:1fr}main{padding:18px}section,aside{padding:14px}nav{gap:13px!important}}
@media(max-width:460px){main{padding:10px}button,select{padding:7px 9px}select{min-width:0}#legend{gap:8px}#speed{font-size:15px}}
</style></head><body><main>
<h1>列车过桥 · 跨中挠度动力系数</h1><p id="scope"></p>
<nav class="row"><div id="groups" role="group" aria-label="单因素工况"></div>
<div class="row"><button id="prev" aria-label="上一档">−</button><select id="level" aria-label="参数取值"></select><button id="next" aria-label="下一档">＋</button></div></nav>
<div class="columns"><section>
<div id="legend"><span id="active"></span><span id="family"></span>
<label><input id="compare" type="checkbox" checked> <b id="baseline"></b></label></div>
<svg id="plot" role="img" aria-label="速度比与跨中挠度动力系数曲线"></svg>
<div class="row"><output id="speed" for="eta"></output><button id="peak">定位主峰</button></div>
<input type="range" id="eta" min="0" step="1" aria-label="速度比">
<p>点击曲线或拖动滑块选点。浅色带为同组各档在相同 η 下的极值范围。</p>
</section><aside>
<h2>网格主峰 DAF</h2><strong id="peakDaf"></strong><p id="peakInfo"></p><p id="peakDelta"></p>
<h2>当前速度点</h2><dl>
<dt>动力系数 DAF</dt><dd id="daf"></dd><dt>同 η 基准</dt><dd id="baseDaf"></dd><dt>相对基准</dt><dd id="delta"></dd>
<dt>动 / 静峰值</dt><dd id="displacement"></dd><dt>峰时 / 离桥</dt><dd id="time"></dd>
<dt>加密 DAF</dt><dd id="fine"></dd><dt>相对偏差</dt><dd id="error"></dd></dl></aside></div>
<footer><h2>当前模型</h2><p id="factors"></p><p id="ratios"></p>
<p>每次只调整一个参数。跨度组固定车长 D，车长组固定跨度 L。速度 v = η f₁D，单位 m/s，换算为 km/h 时乘 3.6。基频或车长变化后，同一 η 对应的实际车速会改变。</p>
<p><span id="samples"></span>DAF 为全过程跨中挠度绝对峰值与同列车准静力峰值之比。实线使用前 5 个奇数模态，每基频周期至少 180 点。加密复算使用 9 个奇数模态和至少 360 点。相对偏差取加密值与实线值之比减一的绝对值。</p>
</footer><noscript>请在支持 JavaScript 的浏览器中打开此离线文件。</noscript>
</main><script type="application/json" id="matrix">${payload}</script>
<script>(${explore.toString()})(JSON.parse(document.getElementById('matrix').textContent))</script></body></html>`;
}
