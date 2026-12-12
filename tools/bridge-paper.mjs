import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { hash, parseCsv } from '../src/domain.mjs';
import { trainSimulation } from '../src/train-bridge.mjs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const records = ({ columns, rows }) => rows.map(row => Object.fromEntries(columns.map((key, i) => [key, row[i]])));

// Interpolate the two threshold crossings bounding the global peak, excluding disjoint lobes.
function peakWidth(curve, peakIndex, level) {
  if (curve[peakIndex].daf < level) return null;
  function crossing(step) {
    let i = peakIndex;
    while (curve[i + step]?.daf >= level) i += step;
    const a = curve[i], b = curve[i + step];
    if (!b) throw new Error('速度范围未覆盖主峰的阈值交点。');
    return a.speed + (level - a.daf) * (b.speed - a.speed) / (b.daf - a.daf);
  }
  return crossing(1) - crossing(-1);
}

function sweep(cars, points) {
  let csv;
  const store = { putBlob(bytes) { csv = bytes.toString('utf8'); return hash(bytes); } };
  const { dataset, peak } = trainSimulation(store, { cars, points });
  const curve = records(parseCsv(csv)).map(row => ({
    speed: Number(row.speed_kmh), daf: Number(row.DAF), dynamic: Number(row.dynamic_mm), stat: Number(row.static_mm),
  }));
  const peakIndex = curve.findIndex(row => Math.abs(row.speed - peak.speed) < 1e-8);
  const top = curve[peakIndex];
  return { cars, points, curve, top, error: dataset.parameters.error,
    width95: peakWidth(curve, peakIndex, top.daf * 0.95),
    width90: peakWidth(curve, peakIndex, top.daf * 0.90),
    width25: peakWidth(curve, peakIndex, 2.5) };
}

function checkBaseline({ curve }) {
  const original = records(parseCsv(read('../docs/bridge-study/bridge.csv')));
  const match = original.length === curve.length && original.every((row, i) =>
    Number(row.speed_kmh) === curve[i].speed && Math.abs(Number(row.DAF) - curve[i].daf) < 1e-8 &&
    Math.abs(Number(row.dynamic_mm) - curve[i].dynamic) < 1e-8 &&
    Math.abs(Number(row.static_mm) - curve[i].stat) < 1e-8);
  if (!match) throw new Error('8 辆基准工况与已发布算例不一致，请复核模型版本。');
}

function sources() {
  const papers = JSON.parse(read('../src/train-sources.json'));
  const cards = records(parseCsv(read('../docs/bridge-study/case.csv')));
  const ids = ['10.1016/s0141-0296(97)00001-1', '10.1016/j.jsv.2012.08.008', '10.1007/s40534-025-00417-0'];
  return ids.map(doi => {
    const paper = papers.find(item => item.doi === doi);
    const card = cards.find(item => item.DOI === doi && item.筛选 === '纳入');
    if (!paper || !card?.摘录 || !card.出处) throw new Error('缺少算例引用依据 ' + doi);
    const ref = [paper.authors.join(', '), paper.title, paper.venue + ', ' + paper.year, 'DOI ' + doi].join('. ');
    return { ref, doi, locator: card.出处, excerpt: card.摘录, attachmentSHA256: card.附件SHA256 };
  });
}

function comparisonChart(cases) {
  const canvas = createCanvas(2200, 1020);
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 1100, 510);
  ctx.textBaseline = 'middle';
  const text = (value, x, y, align = 'center', bold = false) => {
    ctx.font = (bold ? 'bold 25' : '23') + 'px "Times New Roman", "Liberation Serif", serif';
    ctx.fillStyle = 'black';
    ctx.textAlign = align;
    ctx.fillText(String(value), x, y);
  };
  function stroke(points, color = 'black', width = 1.6, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.stroke();
  }
  const x = speed => 66 + (speed - 288) * 3.4;
  const y = daf => 428 - (daf - 1) * 155;
  const widthY = width => 428 - width * 6.6;
  text('(a)  Midspan amplification (DAF)', 42, 26, 'left', true);
  text('(b)  Speed bandwidth (km/h)', 626, 26, 'left', true);
  for (const tick of [1, 1.5, 2, 2.5, 3]) {
    stroke([[66, y(tick)], [x(432), y(tick)]], '#cccccc', 1);
    text(tick.toFixed(1), 53, y(tick), 'right');
  }
  for (const tick of [0, 10, 20, 30, 40, 50]) {
    stroke([[658, widthY(tick)], [1082, widthY(tick)]], '#cccccc', 1);
    text(tick, 645, widthY(tick), 'right');
  }
  stroke([[66, 98], [66, 428], [x(432), 428]]);
  stroke([[658, 98], [658, 428], [1082, 428]]);
  for (const speed of [288, 312, 336, 360, 384, 408, 432]) {
    stroke([[x(speed), 428], [x(speed), 435]]);
    text(speed, x(speed), 454);
  }
  text('Speed (km/h)', 311, 489);
  text('Number of cars', 870, 489);
  const fills = ['#176b84', '#cc622f'];
  const colors = ['#0072B2', '#222222', '#D55E00'];
  const styles = [[4, 5], [], [15, 6]];
  ['95% of peak', 'DAF ≥ 2.5'].forEach((label, i) => {
    ctx.fillStyle = fills[i];
    ctx.fillRect(692 + i * 197, 60, 20, 18);
    text(label, 721 + i * 197, 70, 'left');
  });
  cases.forEach(({ curve, cars, width95, width25 }, i) => {
    const color = colors[i], dash = styles[i];
    const left = 88 + i * 160;
    stroke([[left, 70], [left + 46, 70]], color, 3.5, dash);
    text(cars + ' cars', left + 54, 70, 'left');
    stroke(curve.filter(row => row.speed >= 288).map(row => [x(row.speed), y(row.daf)]), color, 3.5, dash);
    const middle = 730 + 140 * i;
    text(cars, middle, 454);
    [width95, width25].forEach((width, series) => {
      const center = middle + (series ? 32 : -32);
      const top = widthY(width ?? 0);
      ctx.fillStyle = fills[series];
      ctx.fillRect(center - 23, top, 46, 428 - top);
      ctx.fillStyle = 'white';
      ctx.fillRect(center - 30, top - 30, 60, 26);
      text(width === null ? '–' : width.toFixed(2), center, top - 17);
    });
  });
  return canvas.toBuffer('image/png');
}

function attachments(runs, citations) {
  const csv = rows => Buffer.from(rows.map(row => row.join(',')).join('\n') + '\n');
  return {
    'bridge-sweep.csv': csv([['cars', 'points', 'speed_kmh', 'DAF', 'dynamic_mm', 'static_mm'],
      ...runs.flatMap(run => run.curve.map(row => [run.cars, run.points, row.speed, row.daf, row.dynamic, row.stat]))]),
    'bridge-checks.csv': csv([['cars', 'points', 'peak_kmh', 'peak_DAF', 'width_95pct_kmh', 'width_90pct_kmh',
      'width_DAF_2.5_kmh', 'mode_time_relative_error'],
      ...runs.map(run => [run.cars, run.points, run.top.speed, run.top.daf, run.width95, run.width90, run.width25, run.error])]),
    'bridge-evidence.json': Buffer.from(JSON.stringify(citations, null, 2)),
  };
}

export async function bridgePaper() {
  const runs = [501, 1001].flatMap(points => [4, 8, 12].map(cars => sweep(cars, points)));
  const cases = runs.slice(0, 3);
  const [short, base, long] = cases;
  checkBaseline(base);
  const maxWidthChange = Math.max(...cases.map((run, i) => Math.abs(run.width95 - runs[i + 3].width95)));
  const maxRefinement = Math.max(...cases.map(run => run.error)) * 100;
  const citations = sources();
  return {
    title: '列车编组长度对简支梁跨中挠度放大峰及速度带宽的影响',
    abstract: '高铁简支梁的选速验算需要同时识别响应峰值及其覆盖的速度范围。' +
      '本文对 32 m 简支梁施加恒速移动轴载，比较 4、8、12 辆编组在 72–432 km/h 内的跨中挠度。' +
      `三组准静力峰值相同，动力系数峰值从 ${short.top.daf.toFixed(3)} 增至 ${long.top.daf.toFixed(3)}，` +
      `达到各自峰值 95% 的主峰带宽从 ${short.width95.toFixed(2)} 缩至 ${long.width95.toFixed(2)} km/h。` +
      `以同一准静力挠度的 2.5 倍为阈值，8 辆与 12 辆的带宽却由 ${base.width25.toFixed(2)} 扩至 ${long.width25.toFixed(2)} km/h。` +
      '两种带宽分别服务于峰值搜索和给定挠度水平下的工况筛选。',
    keywords: ['简支梁', '移动荷载', '列车编组', '动力系数', '速度带宽'],
    talk: {
      abstract: `32 m 简支梁仿真中，编组由 4 辆增至 12 辆，动力系数峰值由 ${short.top.daf.toFixed(3)} 升至 ${long.top.daf.toFixed(3)}，95% 峰值带宽由 ${short.width95.toFixed(2)} 缩至 ${long.width95.toFixed(2)} km/h。采用相同的挠度门槛，12 辆编组的超阈区间却比 8 辆更宽。`,
      introduction: [
        '怎样选取验算车速，才能兼顾峰顶和超阈区间？',
        '相继到达的轴载可使振动加强或抵消。离桥后的自由振动和整段过桥时程的最大挠度是两个不同的观测量[1,2]。',
        '以跨中挠度为判据，比较不同编组各自接近最大响应的速度范围，以及超过同一挠度的速度范围。',
      ],
      methods: [
        '固定桥梁和单车参数，分别计算 4、8、12 辆编组。',
        '32 m 简支梁的基频为 4 Hz，阻尼比为 2%。每车长 25 m，四轴荷载各 170 kN，恒速通过桥梁。',
        '在 72–432 km/h 取 501 个速度点。用各组峰值的 95% 和固定动力系数 2.5 分别切取主峰，插值求区间宽度。',
      ],
      results: [
        `三组准静力峰值相同，8 辆编组在 ${base.top.speed.toFixed(2)} km/h 达到最大动挠度。`,
        `8 辆与 12 辆的 95% 峰值带宽分别为 ${base.width95.toFixed(2)} 与 ${long.width95.toFixed(2)} km/h。采用同一挠度门槛，带宽分别为 ${base.width25.toFixed(2)} 与 ${long.width25.toFixed(2)} km/h。`,
        `将速度网格加密至 1 001 点，95% 峰值带宽最大变化 ${maxWidthChange.toFixed(4)} km/h。将相对阈值改为 90%，编组间排序一致。`,
      ],
      discussion: [
        '360 km/h 时，相邻车辆同位轴的到达间隔恰等于梁的一阶周期。',
        '车速偏离这一条件，相位差逐车累积，较长编组的峰顶对速度变化更加敏感。',
        '较高的峰可以在更宽的区间超过固定门槛。实际线路还需结合车桥耦合、轨道不平顺与安全准则评估。',
      ],
      conclusion: [
        '峰顶宽度和超阈区间回答两种不同的选速问题。',
        '定位峰值时，依据各编组自身的峰顶宽度，选择需要加密取点的速度区间。',
        '筛选复核工况时，采用同一挠度门槛比较各编组的超阈区间。',
      ],
    },
    sections: [
      { key: 'introduction', heading: '引言', paragraphs: [
        '列车以怎样的速度通过简支梁时，跨中挠度最大？等间距重复的车厢使轴载具有周期性，连续到达的荷载既可加强振动，也可相互抵消[1]。单个移动力离桥后的自由振动幅值随速度出现极大值与消振点[2]。对多轴列车，跨中最大挠度还可能发生在车辆仍在桥上时，选速验算因而需要覆盖整个过桥过程。',
        '峰值车速可以定位最强响应，却无法回答相邻多宽的速度区间也会产生较大挠度。本文在桥梁和单车参数固定的条件下改变编组长度，比较两类速度区间。一类追踪每条曲线自身的峰顶，另一类考察相同挠度水平在不同编组下的覆盖范围。',
      ] },
      { key: 'methods', heading: '移动轴载模型与速度带宽', paragraphs: [
        '列车按相同的车内轴距排列，以恒速通过初始静止的均匀 Euler–Bernoulli 简支梁。梁跨 32 m，质量线密度 20 000 kg/m，一阶频率 f₁ 为 4 Hz，各阶阻尼比均为 2%。每车长 D 为 25 m，四轴相对首轴依次滞后 0、2.5、17.5、20 m，每轴荷载 170 kN。列车分别由 4、8、12 辆同型车辆组成。',
        '非等距荷载幅值谱可用于分析列车引起的桥梁自由振动[3]。为同时捕捉过桥期间及离桥后的峰值，本文在每个车轴进出梁端的时刻切分时程，分段解析求解前 5 个奇数模态。每个基频周期至少取 180 点，并在最大绝对挠度附近细化搜索。列车离桥后计算至少 4 个周期，直至剩余自由振动的包络上界低于已得峰值。',
        '式（1）中，v 以 m/s 计，η 表示车辆通过频率与梁基频之比。式（2）中，动挠度峰值取整个时程的跨中绝对最大值，静挠度峰值取同一列车沿桥移动时的静力影响线叠加极值。车速从 72 到 432 km/h 等距取 501 点。在最大动力系数所在的连续区间内，以相邻两点线性插值求阈值交点，取左右交点之差为带宽。相对阈值取各组峰值的 95%，固定阈值取动力系数 2.5，后者用作等挠度比较基准。',
      ] },
      { key: 'results', heading: '峰值与速度带宽', paragraphs: [
        `三组准静力挠度峰值均为 ${base.top.stat.toFixed(5)} mm。8 辆基准编组的最大动挠度为 ${base.top.dynamic.toFixed(5)} mm，对应 ${base.top.speed.toFixed(2)} km/h。车速继续增至 432 km/h 时，动力系数由 ${base.top.daf.toFixed(5)} 降至 ${base.curve.at(-1).daf.toFixed(5)}。图 1 展示主峰所在的高速区段。`,
        `编组从 4 辆增至 12 辆时，最大动力系数上升 ${((long.top.daf / short.top.daf - 1) * 100).toFixed(1)}%，95% 峰值带宽收窄 ${((1 - long.width95 / short.width95) * 100).toFixed(1)}%（表 1）。固定阈值 2.5 对应动挠度 ${(base.top.stat * 2.5).toFixed(3)} mm。4 辆编组全程未达到这一挠度，12 辆编组的超阈区间宽度为 8 辆编组的 ${(long.width25 / base.width25).toFixed(2)} 倍。`,
        `将相对阈值改为 90%，三组带宽按编组从短到长依次为 ${cases.map(run => run.width90.toFixed(2)).join('、')} km/h，排序一致。全区间加密至 1 001 点后，95% 峰值带宽的最大改变量为 ${maxWidthChange.toFixed(4)} km/h。各组基准网格峰速处改用 9 个奇数模态、每基频周期至少 360 点复算，动力系数最大相对变化为 ${maxRefinement.toFixed(6)}%。`,
      ] },
      { key: 'discussion', heading: '重复荷载与选速策略', paragraphs: [
        '车速为 360 km/h 时，相邻车辆同位轴的到达间隔为 0.25 s，恰等于梁的一阶周期。接近该速度时，连续车厢可在相近的振动相位施加载荷。车速偏离这一条件后，相邻车辆的相位差逐车累积，较长编组的峰顶因而对速度偏移更为敏感。这一解释与三组曲线在 η 接近 1 时的变化相符。',
        '相对带宽随峰高采用不同的挠度门槛，固定带宽则在同一高度切取各条曲线。对 12 辆编组，较高的峰顶使其在更宽的速度区间超过固定门槛。数值选速时，可在相对峰顶区间内加密取点，再根据具体挠度目标筛选复核工况。上述区间对应恒速移动荷载仿真，实际线路的运营限速还取决于车桥耦合、轨道不平顺与适用的安全准则。',
      ] },
      { key: 'conclusion', heading: '结论', paragraphs: [
        '在给定简支梁与轴载配置下，编组增长使跨中挠度放大峰升高，峰顶附近的相对速度带收窄。8 辆与 12 辆的对照表明，即使峰顶更窄，同一挠度水平仍可覆盖更宽的速度范围。将相对带宽用于确定扫速精度，将固定阈值带宽用于筛选复核工况，可兼顾峰值定位与区间覆盖。',
      ] },
    ],
    equations: [
      { label: '速度比', terms: [{ text: 'η = v/(' }, { text: 'f', sub: '1' }, { text: 'D)' }] },
      { label: '动力系数', terms: [{ text: 'DAF = ' }, { text: 'w', sub: 'dyn,max' }, { text: '/' }, { text: 'w', sub: 'stat,max' }] },
    ],
    tables: [{ caption: '各编组的跨中动力系数峰值与主峰带宽（501 点网格）',
      headers: ['编组（辆）', '峰速（km/h）', '峰值 DAF', '95% 带宽（km/h）', '固定带宽（km/h）'],
      rows: cases.map(({ cars, top, width95, width25 }) => [String(cars), top.speed.toFixed(2), top.daf.toFixed(5),
        width95.toFixed(2), width25 === null ? '未达到' : width25.toFixed(2)]) }],
    figures: [{ caption: '不同编组的高速段动力系数曲线（a）及相对与固定阈值下的速度带宽（b）', png: comparisonChart(cases) }],
    references: citations.map(item => item.ref),
    attachments: attachments(runs, citations),
  };
}
