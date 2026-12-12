import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/domain.mjs';

// Analytical symbols remain native Office Math runs in the review document.
const t = (text, sub, sup) => ({ text, sub, sup });
const fraction = (numerator, denominator) => ({ numerator, denominator });
const formula = (label, ...terms) => ({ label, terms: terms.map(term => typeof term === 'string' ? t(term) : term) });
const at = (after, kind, number) => ({ after, [kind]: number });
const fig = (after, i) => at(after, 'figure', i);
const eq = (after, i) => at(after, 'equation', i);
const tbl = (after, i) => at(after, 'table', i);
const f = t('f', '1'), w = t('ω', '1'), x = t('x', 'j'), q = t('q', 'n'), z = t('z', 'j');
const pi2 = t('π', '', '2'), n2 = t('n', '', '2');
const equations = [
  formula('振型展开', 'w(x,t) = Σ', q, '(t) sin(nπx/L),    ', t('ω', 'n'), ' = ', n2, w),
  formula('模态方程', t('q̈', 'n'), ' + 2ζ', t('ω', 'n'), t('q̇', 'n'), ' + ', t('ω', 'n', '2'), q,
    ' = ', fraction([t('2P')], [t('mL')]), ' Σ', t('χ', 'j'), ' sin(nπ', x, '/L)'),
  formula('相似变量', 'τ = ', f, 't,    η = v/(', f, 'D),    δ = D/L,    r = ηδ'),
  formula('轴位与尺度', z, ' = rτ − ', t('d', 'j'), '/L,    Q = ', fraction([t('2P')], [t('mL'), t('ω', '1', '2')]), ',    ', t('y', 'n'), ' = ', q, '/Q'),
  formula('无量纲方程', t('y″', 'n'), ' + 4πζ', n2, t('y′', 'n'), ' + 4', pi2, t('n', '', '4'), t('y', 'n'),
    ' = 4', pi2, ' Σ', t('χ', 'j'), ' sin(nπ', z, ')'),
  formula('静力影响线', t('w', 's'), '/Q = ', fraction([t('π', '', '4')], [t('24')]), ' Σ', t('χ', 'j'), t('u', 'j'),
    '(3/4 − ', t('u', 'j', '2'), ')'),
  formula('动力系数', 'DAF = ', fraction([t('max', 'τ'), t(' |Σ '), t('y', 'n'), t(' sin(nπ/2)|')],
    [t('max', 'τ'), t(' ( '), t('w', 's'), t('/Q )')]), ',    I = DAF − 1'),
  formula('车内轴组', t('G', 'k'), ' = |cos(πka/D) cos(πkB/D)|,    k = 1, 2, …'),
  formula('单轴响应', 'g(t) = ', fraction([t('sin(β'), w, t('t) − β sin('), w, t('t)')], [t('1 − '), t('β', '', '2')]), ',    t ≥ 0,  β ≠ 1'),
  formula('离桥余振', 'H(β) = ', fraction([t('2β |cos(π/(2β))|')], [t('|1 − '), t('β', '', '2'), t('|')]), ',    H(1) = π/2'),
];

export function bridgeReferences() {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const records = JSON.parse(read('../src/train-sources.json'));
  const { columns, rows } = parseCsv(read('../docs/bridge-study/case.csv'));
  const cards = rows.map(row => Object.fromEntries(columns.map((key, i) => [key, row[i]])));
  return [
    ['10.1016/s0141-0296(97)00001-1', '列车作用下消振与共振并存，文中指向式（25）'],
    ['10.1016/j.jsv.2012.08.008', '单个移动力离桥后的自由振动与消振速度'],
    ['10.1061/(asce)0733-9445(2005)131:3(405)', '相似系统的消振条件，文中指向式（4a）及（46）'],
  ].map(([doi, use], i) => {
    const paper = records.find(entry => entry.doi === doi);
    const card = cards.find(entry => entry.DOI === doi && entry.筛选 === '纳入');
    if (!paper || !card?.摘录 || !card.出处) throw new Error('请补充已核验引文 ' + doi);
    const citation = [paper.authors.join(', '), paper.title + ' [J]', paper.venue + ', ' + paper.year,
      'DOI ' + doi].join('. ') + '.';
    return { index: i + 1, citation, doi, use, locator: card.出处, excerpt: card.摘录,
      attachmentSha256: card.附件SHA256, excerptSource: 'SciFlow docs/bridge-study/case.csv' };
  });
}

function factors(car, k) {
  const b = car / (2 * k * 32);
  const h = 2 * b * Math.abs(Math.cos(Math.PI / (2 * b)) / (1 - b * b));
  const theta = k * Math.PI / car;
  const g = Math.abs(Math.cos(theta * 2.5) * Math.cos(theta * 17.5));
  return { h, g, combined: h * g };
}

const exp = x => {
  const [c, power] = x.toExponential(2).split('e');
  return c + '×10' + [...String(Number(power))].map(c => c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]).join('');
};

// This is a worked example. Keep the interpretation tied to the documented grid and branch order.
export function bridgeManuscript(matrix, branches, checks, figures) {
  const { cases, levels, eta } = matrix;
  const base = cases[0];
  const find = (key, value) => cases.find(c => c.key === key && c.value === value) ??
    (base.params[key] === value ? base : undefined);
  const fine = car => branches.lengths.find(row => row.car === car);
  const peak = base.peak;
  const note = bridgeReferences();
  const maxError = Math.max(...cases.map(row => row.maxError));
  const maxBound = Math.max(...cases.map(row => row.maxBound));
  const fError = Math.max(...cases.filter(row => row.key === 'frequency').flatMap(row =>
    row.rows.map((v, i) => Math.abs(v.daf - base.rows[i].daf))));
  const { maxima, integration } = checks;
  const samples = integration.reduce((n, row) => n + row.samples, 0);
  if (cases.length !== 84 || eta.length !== 601 || levels.car.length !== 60 ||
      peak.daf.toFixed(5) !== '2.55137' || peak.eta !== 1.004 || find('frequency', 5).peak.speed.toFixed(1) !== '451.8' ||
      fine(25).first.eta !== 1.0034 || fError > 1e-11 || maxError > 5e-5 || maxBound >= 1 ||
      branches.crossings.map(c => c.from).join() !== '20.87,21.01,30.51' ||
      integration.length !== 98 || maxima.daf > 1e-7 || figures.length !== 7) {
    throw new Error('算例与报告中解释的网格或数值不一致，请重审图文与计算依据。');
  }
  const tables = [
    { caption: '基准车列在五个频率比下的峰值与挠度换算',
      headers: ['f₁/f₀', 'η 峰值位置', '车速/(km/h)', '动挠度/mm', '静挠度/mm', 'DAF'],
      rows: levels.frequency.map(value => {
        const row = find('frequency', value).peak;
        return [(value / 4).toFixed(3), row.eta.toFixed(3), row.speed.toFixed(2), row.dynamic.toFixed(3),
          row.stat.toFixed(3), row.daf.toFixed(5)];
      }) },
    { caption: '两条速度带的局部加密最大值及其差值',
      headers: ['D/L', 'η₁', '峰值一', 'η₂', '峰值二', '一减二'],
      rows: [20.8, 21, 21.2, 30.4, 30.6, 32].map(car => {
        const { first: a, second: b, gap } = fine(car);
        return [(car / 32).toFixed(5), a.eta.toFixed(4), a.daf.toFixed(5), b.eta.toFixed(4), b.daf.toFixed(5), gap.toFixed(5)];
      }) },
    { caption: '单轴与轴组相位因子的分解（理想相干速度）',
      headers: ['D/m', 'G₁', 'G₂', 'H₁G₁', 'H₂G₂'],
      rows: [21, 23.4, 25, 30.6, 32].map(car => {
        const a = factors(car, 1), b = factors(car, 2);
        return [car.toFixed(1), ...[a.g, b.g, a.combined, b.combined].map(n => n.toFixed(4))];
      }) },
    { caption: '分层数值校核及最大偏差（无量纲）',
      headers: ['检查项目', '对照范围', '最大偏差'],
      rows: [['模态与时间加密', '50 484 点', exp(maxError)],
        ['积分步长减半', integration.length + ' 个工况', exp(maxima.step)],
        ['独立积分峰值比', integration.length + ' 个工况', exp(maxima.daf)],
        ['有符号时程', samples.toLocaleString('fr-FR') + ' 对', exp(maxima.history)],
        ['几何与频率相似', '7 个速度比', exp(maxima.similarity)]] },
  ];
  const sections = [
    { key: 'introduction', heading: '问题与车桥模型', blocks: [fig(2, 1)], paragraphs: [
      '同一座桥换用另一种车长的列车后，最值得复核的速度可能降至原来的一半。原因在于相邻车辆可以同时加强某一振型的响应，而单轴过桥和车内不同轴组又会在特定相位相互抵消。已有研究分别讨论了列车共振与消振[1]、单轴离桥后的自由振动[2]。判断哪一支峰值控制跨中挠度，还需比较完整过桥时程。',
      '取均匀 Euler–Bernoulli 简支梁，跨度 L，线密度 m，抗弯刚度 EI。梁初始静止。N 辆车以恒速 v 通过，每轴为向下的集中力 P。车长 D 决定重复节距，B 为两转向架中心距，a 为同一转向架内的轴距。第 i 辆车有四个相对首轴的滞后距离 iD 加上 0、a、B、B+a，i 从 0 起计。',
      '基准梁取 L＝32 m、m＝20 000 kg/m、f₁＝4 Hz、各阶阻尼比 ζ＝0.02。梁质量为 640 t。由 ω₁＝π²√(EI/m)/L² 得 EI＝1.360×10¹¹ N·m²。基准列车取 N＝8、P＝170 kN、D＝25 m、B＝17.5 m、a＝2.5 m。上述参数定义演算工况，轴力保持恒定。',
    ] },
    { key: 'methods', heading: '从移动轴力到无量纲动力系数', blocks: [
      eq(1, 1), eq(1, 2), eq(2, 3), eq(2, 4), eq(2, 5), eq(3, 6), eq(4, 7)], paragraphs: [
      '取跨中向下挠度为正。第 j 轴坐标为 xⱼ＝vt−dⱼ，其中 dⱼ 为该轴滞后首轴的距离。χⱼ 在 0＜xⱼ＜L 时为 1，在其余时刻为 0。将点力投影到正弦振型，利用振型平方积分 L/2，得到零初值模态方程。点号表示对时间 t 求导。',
      '令 ω₁＝2πf₁，速度以 m/s 代入。用一阶周期归一化时间，用跨度归一化轴位，取一阶模态的静位移尺度 Q。将式（2）两端同除以 Qf₁²，撇号改为对 τ 求导，得式（5）。',
      '同一列车慢速过桥时，跨中静挠度按简支梁单位荷载影响线叠加。取 uⱼ＝min(zⱼ, 1−zⱼ)，与近端支座相距 uⱼL 的单轴在跨中产生挠度 PL³uⱼ(3/4−uⱼ²)/(12EI)。代入 Q 和基频关系，即得式（6）。',
      '沿列车位置连续求静力最大值。每个进出桥事件之间影响线之和为凹函数，比较导数零点和端点即可。动力分子覆盖首轴入桥至末轴离桥后的自由振动，取绝对值的全程最大值。两个峰值可发生在不同位置。',
      '式（7）采用总动静比，冲击增量为 I。跨中偶数阶振型为零。控制量为 η、D/L、B/L、a/L、ζ 和 N。同一线性模型下 P 与 m 进入公共位移尺度，保持 f₁ 及几何条件时不改变动静比。',
    ] },
    { key: 'results', heading: '跨度改变峰幅，频率决定车速换算', blocks: [fig(1, 2), tbl(3, 1)], paragraphs: [
      '六类单因素扫描共用 η＝0.2～1.4，间隔 0.002，每条曲线 601 点。改变 L 或 f₁ 时按基频关系同步确定 EI，分别考察跨径和时间尺度的作用。其余尺寸、轴力与线密度取基准值。图 2 的两组结果采用同一横轴，f₀＝4 Hz。',
      '跨度依次为 24、28、32、36、40 m。峰值依次为 ' + levels.span.map(v => find('span', v).peak.daf.toFixed(3)).join('、') + '。从 24 m 到 36 m，峰值随跨度增长而下降，到 40 m 出现回升。改变 L 同时改变 D/L、B/L、a/L，跨越时间和同桥轴数一起变化，峰幅因而呈非单调变化。',
      '固定几何比后，各频率的无量纲曲线逐点重合，最大绝对差为 ' + exp(fError) + '。表 1 给出相同 η 下的速度和挠度尺度。频率从 3 Hz 提高到 5 Hz，主峰车速从 271.08 增到 451.80 km/h，峰值挠度则按 f₁⁻² 缩放。',
      '基准点动挠度 ' + peak.dynamic.toFixed(4) + ' mm，静挠度 ' + peak.stat.toFixed(4) + ' mm，DAF＝' + peak.daf.toFixed(5) + '，相应冲击增量为 1.55137。按统一速度比确定边界，可完整捕捉频率变化后的主峰。',
    ] },
    { key: 'geometry', heading: '车长、车辆定距、轴距与阻尼的分工', blocks: [fig(1, 3), fig(2, 4)], paragraphs: [
      '固定 L＝32 m，车长从 20.2 m 增至 32.0 m，间隔 0.2 m。图 3 选取代表曲线展示主峰位置的改变。单独改变车辆定距 B 时，B/L 从 0.4375 增至 0.65625，七档峰值由 1.535 逐级上升至 3.213，峰位保持在 η＝0.992～1.006。',
      '轴距 a 从 1.5 m 增至 3.5 m，每 0.5 m 一档。图 4 中五条曲线的主峰由 2.594 降至 2.489，降幅 4.1%。同一转向架内两轴到达时差 a/v 增大，一阶相位一致性下降。',
      '阻尼比从 0.005 增至 0.04，七档主峰由 3.172 降至 2.047，降幅 35.5%。阻尼加快相邻车辆到达间隔内的振动衰减，主峰高度随之降低。两项降幅对应各自的扫描区间。',
    ] },
    { key: 'map', heading: '两条共振带如何交换主峰', blocks: [fig(1, 5), tbl(3, 2)], paragraphs: [
      '相邻车辆经过同一点的间隔为 D/v。一阶模态在此间隔内推进 2π/η。当 1/η 接近整数 k 时，相邻车辆的响应接近同相。图 5 中 η≈1 与 η≈0.5 对应相隔一个和两个周期。改用 r＝v/(f₁L)，两条带沿 r≈δ/k 移动。',
      '表 2 在 η＝0.90～1.10、0.45～0.55 两个窗口比较峰值。取九个奇数阶，在窗口内各极大值及候选端点附近 ±0.004 加密至 Δη＝0.0001。峰差用未舍入值计算。',
      'D 由 30.4 增至 30.6 m，两支峰值次序反转。常规网格主峰从 2.533 变至 2.538，峰速却从 433.38 降至 220.32 km/h。图 5 右图空白区在扫描范围外。',
    ] },
    { key: 'branches', heading: '主峰切换的定位与车内轴组相位', blocks: [fig(1, 6), eq(3, 8)], paragraphs: [
      '在 D＝20.8～21.2 m 与 30.4～30.6 m 两段内把车长步长减为 0.01 m。合并原有网格后共 117 个车长。按表 2 的口径比较两峰，峰差在 ' + branches.crossings.map(c => c.from + '～' + c.to + ' m').join('、') + ' 三处改变符号。',
      '图 6 展示原始 60 档的分支竞争。局部复算表明，短车区的第二支在 20.88～21.01 m 连续 14 个取值上占优，随后第一支重新控制。长车区在 30.52 m 起转由第二支控制，直至本次扫描上限。上述区间给出网格分辨率下的定位。',
      '取理想相干速度 v＝f₁D/k。车内四个轴力的相位因子可分解为两对等间距荷载的乘积。将四个单位相量的矢量和幅值除以 4，得到几何因子 Gₖ。它表征车内各轴对一阶振动的同相程度。',
      '例如第二支 k＝2 在 B/D＝3/4 时两转向架的振动反相。基准定距 B＝17.5 m 对应 D＝23.33 m，邻近取值 23.4 m 的 G₂ 为 0.0105。车长增至 32 m 时，G₂ 升至 0.8439，而 G₁ 降至 0.1423，轴组相位转向加强第二支。',
      '为核对微小峰差，在三处切换区间的六个端点和 21.00 m 处，再用 13 和 17 个奇数阶模态、每周期 720 和 1 440 个采样间隔复算。14 组检验均保持原峰差符号。',
    ] },
    { key: 'mechanism', heading: '单轴过桥与整列车的消振条件', blocks: [eq(1, 9), eq(2, 10), tbl(3, 3)], paragraphs: [
      '无阻尼单轴解析解可分离单次过桥与各轴相位的作用。令 β＝r/2，且 g(t) 在 t＜0 时为零。将一阶正弦荷载在离桥时截断，得跨中位移 w/Q＝g(t)＋g(t−L/v)。β＝1 时，式（9）的极限为 (sin ω₁t−ω₁t cos ω₁t)/2。',
      '离桥后受迫项抵消，合并两项自由振动得归一化余振幅值 H。β＝1/3 时 H 为零，等价于 r＝2/3。短车 D＝21 m 在 η＝1 时 β＝0.3281，靠近该消振点，第一支受到抑制。',
      '表 3 取 Hₖ＝H(D/(2kL))。乘积 HₖGₖ 同时计入单轴过桥和车内相位。它描述无阻尼一阶的残余振幅趋势。全程峰值还包含在桥受迫响应、阻尼、有限车数和高阶模态，切换区间据完整时程确定。',
      '另取八辆基准列车的一阶响应，取 η＝8/9 时，相邻车相位差扣除整周后为 2π/8，八个等幅相量闭合。末轴离桥后四周期内峰值与全程峰值之比，无阻尼时为 ' + exp(checks.cancellation[0].undampedResidual) + '，ζ＝0.02 时为 0.07069。取 η＝1 作对照，两者分别为 0.82011 和 0.64082。消振在此处指离桥余振的相消，在桥时仍有挠度。',
    ] },
    { key: 'validation', heading: '全域加密与独立积分校核', blocks: [fig(2, 7), tbl(3, 4)], paragraphs: [
      '按轴进出桥时刻分段，在每段内对正弦激励和衰减自由振动解析递推。常规解取第 1、3、5、7、9 阶，每个一阶周期至少采样 180 次，在最大采样点相邻区间细化。全部 50 484 点均增至前九个奇数阶、每周期 360 次，以加密值除以常规值与 1 的差的绝对值计偏差。',
      '独立求解式（2），按轴进出桥事件拆分四阶 Runge–Kutta 积分步。基准和六类参数的两端共 13 组，各取七个公共速度比及本组主峰。步长从 T₁/1024 减半，静挠度按分段三次式求极值。',
      '图 7 峰值时刻为 ' + peak.time.toFixed(4) + ' s，末轴于 ' + peak.exit.toFixed(4) + ' s 离桥。计算末端各模态衰减包络之和与已捕捉峰值的比值全域最高为 ' + maxBound.toFixed(4) + '，后续响应受此上界约束。',
      '积分与常规解同取五个奇数阶。表 4 的时程误差为两时程最大绝对差除以积分绝对峰值。另用式（9）校核 β＝1/4、1/3、0.4、1，最大偏差 ' + exp(maxima.analytic) + '。',
    ] },
    { key: 'conclusion', heading: '相似关系与控制车速的选取', paragraphs: [
      '在式（5）中保持 δ、B/L、a/L、η、ζ 和 N 相同，可将一组无量纲解映射到几何相似的车桥体系。桥梁共振消除条件的相似性亦见文献[3]。将 L、D、B、a 同乘 1.25，频率乘 0.75，速度乘 0.9375，保持 P 和 m 不变。按式（4），位移应变为原来的 1/(1.25×0.75²) 倍。七个速度比的动静比与动挠度缩放均符合该预测。',
      '对于基准车桥，常规网格主峰为 η＝1.004、DAF＝2.55137。峰区局部加密后为 η＝1.0034、DAF＝' + fine(25).first.daf.toFixed(6) + '，对应 ' + fine(25).first.speed.toFixed(3) + ' km/h。三位有效数字下，两种网格均给出约 361 km/h、动力系数 2.55。',
      '若桥梁频率改变而几何比不变，可按 v＝ηf₁D 直接换算待查速度。若车长、轴距或定距发生变化，应分别复核 η≈1 和 η≈0.5 两个速度带。在本算例中，30.51～30.52 m 之间的主峰切换使后一速度带成为长车工况的重点。',
      '这两步可用于恒速、等轴重移动力模型下的挠度工况筛选。对实际线路，需把候选车速与运营速度区间取交集，再按所需响应量开展车桥耦合与实桥复核。',
    ] },
  ];
  return {
    title: '高速铁路简支梁动力系数的无量纲分析',
    abstract: '改变列车车长，可能使简支梁跨中挠度的控制车速发生跳变。本文以同列车的最大静挠度为基准，建立等轴重移动荷载模型，在统一速度比下比较 84 组车桥参数。基准梁的动力系数主峰为 2.55137。固定几何比时，五种基频的无量纲曲线重合。固定 32 m 跨度与轴组尺寸时，车长由 30.4 增至 30.6 m，控制车速从 433.38 降至 220.32 km/h，两支峰值的高低次序发生反转。单轴消振与车内轴组的相位关系解释了这一竞争，为确定需要加密复核的速度带提供依据。',
    keywords: ['高速铁路', '简支梁', '移动荷载', '动力系数', '无量纲分析', '消振'],
    equations, sections, figures: figures.map((item, i) => ({ ...item, widthCm: [15.6, 15, 14.6, 14.6, 14.8, 15.6, 13.8][i] })),
    tables, references: note.map(r => r.citation), sources: note, sectionPerPage: true,
  };
}
