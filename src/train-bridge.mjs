import { newId } from './domain.mjs';
import { datasetFromBytes } from './files.mjs';

// Distance in m, frequency in Hz, speed in km/h, axle load in kN, mass in kg/m.
const limits = {
  span: [32, 5, 150, '跨度'], frequency: [4, 0.5, 20, '一阶频率'],
  car: [25, 5, 40, '车长'], bogie: [17.5, 0.5, 35, '转向架中心距'], axle: [2.5, 0.1, 10, '轴距'],
  cars: [8, 1, 16, '车辆数'], damping: [0.02, 0.001, 0.2, '阻尼比'],
  load: [170, 1, 500, '轴重力'], mass: [20000, 100, 500000, '单位长度质量'],
  minSpeed: [72, 10, 650, '起始速度'], maxSpeed: [432, 10, 650, '终止速度'], points: [501, 2, 1001, '速度点数'],
};
export const trainDefaults = Object.freeze(Object.fromEntries(Object.entries(limits).map(([k, [v]]) => [k, v])));

function parameters(form) {
  const values = {};
  for (const [key, [base, min, max, label]] of Object.entries(limits)) {
    const v = form[key] == null || form[key] === '' ? base : Number(form[key]);
    const integer = key === 'cars' || key === 'points';
    if (!Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) {
      throw new Error(label + '应在 ' + min + '–' + max + ' 之间' + (integer ? '，且为整数。' : '。'));
    }
    values[key] = v;
  }
  if (values.axle >= values.bogie || values.axle + values.bogie >= values.car) {
    throw new Error('轴距须小于转向架中心距，两者之和须小于车长。');
  }
  if (values.minSpeed >= values.maxSpeed) throw new Error('终止速度须高于起始速度。');
  return values;
}

// Normalize distances by L and displacements by Q = 2P / (mLω₁²).
// The static midspan influence line is π⁴/24 · u(3/4 − u²), with u the
// distance to the nearest support. It is concave between axle events.
function staticPeak(offsets, events) {
  let peak = 0;
  for (let i = 1; i < events.length; i++) {
    let lo = events[i - 1], hi = events[i];
    const mid = (lo + hi) / 2;
    const active = offsets.filter(d => d < mid && mid < d + 1);
    for (let pass = 0; pass < 48; pass++) {
      const x = (lo + hi) / 2;
      let slope = 0;
      for (const d of active) {
        const u = Math.min(x - d, 1 - x + d);
        slope += Math.sign(0.5 - x + d) * (0.75 - 3 * u * u);
      }
      if (slope > 0) lo = x;
      else hi = x;
    }
    let sum = 0;
    for (const d of active) {
      const u = Math.min(lo - d, 1 - lo + d);
      sum += u * (0.75 - u * u);
    }
    peak = Math.max(peak, sum);
  }
  return peak * Math.PI ** 4 / 24;
}

// For each odd mode the axle forcing is a finite half-wave sequence.
// At exit, adding the same delayed sine cancels its continuation since
// cos(nπ) = −1. Even modes vanish at midspan. Time τ = f₁t.
// Response after an event: exp(−kτ)(A cos(wτ) + B sin(wτ)) + C cos(qτ) + D sin(qτ).
function mode(n, r, damping, times) {
  const omega = 2 * Math.PI * n * n, k = damping * omega;
  const w = omega * Math.sqrt(1 - damping ** 2), q = Math.PI * n * r;
  const real = 1 - (q / omega) ** 2, imag = 2 * damping * q / omega;
  const scale = (n % 4 === 1 ? 1 : -1) / (n ** 4 * (real ** 2 + imag ** 2));
  const C = -imag * scale, D = real * scale, A = -C, B = (k * A - q * D) / w;
  const states = [];
  function advance([a, b, c, d], dt) {
    const decay = Math.exp(-k * dt);
    const s = decay * Math.sin(w * dt), h = decay * Math.cos(w * dt);
    const u = Math.sin(q * dt), v = Math.cos(q * dt);
    return [a * h + b * s, b * h - a * s, c * v + d * u, d * v - c * u];
  }
  for (let i = 0; i < times.length; i++) {
    const [a, b, c, d] = i ? advance(states[i - 1], times[i] - times[i - 1]) : [0, 0, 0, 0];
    states.push([a + A, b + B, c + C, d + D]);
  }
  const last = states.at(-1);
  last[2] = last[3] = 0;
  return {
    bound: tail => Math.hypot(last[0], last[1]) * Math.exp(-k * tail),
    value(i, dt) {
      const [a, , c] = advance(states[i], dt);
      return a + c;
    },
    sample(y, step) {
      // Step by exact rotations, re-anchor at every event to limit round-off.
      const [h, s, v, u] = advance([1, 0, 1, 0], step);
      let j = 0;
      for (let i = 0; i < times.length; i++) {
        const end = i + 1 < times.length ? Math.ceil(times[i + 1] / step) : y.length;
        let [a, b, c, d] = advance(states[i], j * step - times[i]);
        while (j < end) {
          y[j++] += a + c;
          const nextA = a * h - b * s, nextC = c * v - d * u;
          b = b * h + a * s;
          d = d * v + c * u;
          a = nextA;
          c = nextC;
        }
      }
    },
  };
}

function modalResponse(p, events, speed, count) {
  // Interpolation of a validated speed grid can overshoot the final point by a few ulps.
  const upper = limits.maxSpeed[2] * (1 + 4 * Number.EPSILON);
  if (!Number.isFinite(speed) || speed < limits.minSpeed[1] || speed > upper ||
      !Number.isInteger(count) || count < 1 || count > 25) throw new Error('车速或模态数超出范围。');
  const r = speed / (3.6 * p.frequency * p.span);
  const times = events.map(x => x / r);
  const modes = Array.from({ length: count }, (_, i) => mode(2 * i + 1, r, p.damping, times));
  function signed(t) {
    let i = times.length - 1;
    while (i > 0 && times[i] > t) i--;
    return modes.reduce((sum, m) => sum + m.value(i, t - times[i]), 0);
  }
  return { r, times, modes, signed };
}

function dynamicPeak(p, events, speed, count = 5, samples = 180) {
  if (!Number.isInteger(samples) || samples < 1 || samples > 2000) throw new Error('模态采样参数超出范围。');
  const { r, times, modes, signed } = modalResponse(p, events, speed, count);
  const response = t => Math.abs(signed(t));
  for (let tail = 4; tail <= 256; tail *= 2) {
    const end = times.at(-1) + tail;
    const steps = Math.ceil(end * Math.max(samples, 4 * r * (2 * count - 1)));
    const y = new Float64Array(steps + 1), dt = end / steps;
    for (const m of modes) m.sample(y, dt);
    let j = 0;
    for (let i = 1; i < y.length; i++) if (Math.abs(y[i]) > Math.abs(y[j])) j = i;
    const bound = modes.reduce((sum, m) => sum + m.bound(tail), 0);
    if (bound > Math.abs(y[j])) continue;
    // Refine the largest sampled absolute displacement inside its two neighboring intervals.
    let lo = Math.max(0, j - 1) * dt, hi = Math.min(steps, j + 1) * dt;
    for (let i = 0; i < 36; i++) {
      const delta = (hi - lo) / 3;
      if (response(lo + delta) > response(hi - delta)) hi -= delta;
      else lo += delta;
    }
    const t = response(lo) > Math.abs(y[j]) ? lo : j * dt;
    const magnitude = response(t);
    if (!(magnitude > 0 && Number.isFinite(magnitude))) throw new Error('动力响应无效，请核对输入参数。');
    return { magnitude, time: t / p.frequency, exit: times.at(-1) / p.frequency, bound: bound / magnitude };
  }
  throw new Error('离桥后响应上界校验未通过。请检查阻尼或延长计算窗口。');
}

function geometry(form, singleAxle = false) {
  const params = parameters(form);
  const { span, frequency, car, bogie, axle, cars } = params;
  const offsets = singleAxle ? [0] : Array.from({ length: cars }, (_, i) =>
    [0, axle, bogie, bogie + axle].map(d => (i * car + d) / span)).flat();
  const events = offsets.flatMap(d => [d, d + 1]).sort((a, b) => a - b);
  const mm = 2e6 * params.load / (params.mass * span * (2 * Math.PI * frequency) ** 2);
  return { params, offsets, events, mm };
}

// Signed midspan deflections in mm, including the free-vibration tail.
export function trainHistory(form, speed, seconds, count = 5, singleAxle = false) {
  const { params, events, mm } = geometry(form, singleAxle);
  const { signed } = modalResponse(params, events, speed, count);
  return Array.from(seconds, time => {
    if (!Number.isFinite(time) || time < 0) throw new Error('时间需要为非负有限值。');
    return signed(time * params.frequency) * mm;
  });
}

// Reuse one axle geometry and the same static datum for all speeds and refinements.
export function trainResponse(form = {}) {
  const { params, offsets, events, mm } = geometry(form);
  const stat = staticPeak(offsets, events);
  function atSpeed(speed, count = 5, samples = 180) {
    return dynamicPeak(params, events, speed, count, samples);
  }
  return { params, stat, mm, atSpeed, lastEvent: events.at(-1) };
}

export function trainSimulation(store, form = {}) {
  const { params: p, stat, mm, atSpeed, lastEvent } = trainResponse(form);
  const { span, frequency, car, bogie, axle, cars, minSpeed, maxSpeed, points } = p;
  const speedAt = i => minSpeed + (maxSpeed - minSpeed) * i / (points - 1);
  let samples = 0;
  for (let i = 0; i < points; i++) samples += 180 * (4 + lastEvent * span * frequency * 3.6 / speedAt(i));
  if (samples > 3e7) throw new Error('本轮计算量过大，请减少速度点数或提高起始速度。');

  const rows = ['speed_ratio,DAF,speed_kmh,impact_ratio,dynamic_mm,static_mm,span_m,frequency_hz,car_m,bogie_m,axle_m,cars,damping,axle_kN,mass_kg_m,v_over_2fL,D_over_L,B_over_L,a_over_L,peak_time_s,exit_time_s,tail_bound_over_peak'];
  let peak;
  for (let i = 0; i < points; i++) {
    const speed = speedAt(i), ratio = speed / (3.6 * frequency * car);
    const dyn = atSpeed(speed);
    const daf = dyn.magnitude / stat;
    rows.push([ratio, daf, speed, daf - 1, dyn.magnitude * mm, stat * mm, span, frequency, car, bogie, axle,
      cars, p.damping, p.load, p.mass, speed / (7.2 * frequency * span), car / span, bogie / span, axle / span,
      dyn.time, dyn.exit, dyn.bound].map(x => Number(x.toPrecision(12))).join(','));
    if (!peak || daf > peak.daf) peak = { speed, ratio, daf };
  }
  const refined = atSpeed(peak.speed, 9, 360).magnitude / stat;
  const error = Math.abs(refined / peak.daf - 1);
  if (!(error < 0.005)) throw new Error('峰值工况的模态与时间加密复算偏差达到 0.5%，请重新检查工况。');
  const title = '等轴重列车过简支梁 · 模态叠加';
  const plan = [
    `均匀 Euler–Bernoulli 简支梁，跨度 L = ${span} m，一阶频率 f₁ = ${frequency} Hz，质量线密度 ${p.mass} kg/m，各阶阻尼比 ${p.damping}。梁初始静止。`,
    `列车 ${cars} 辆，每轴 ${p.load} kN。车长 D = ${car} m，转向架中心距 B = ${bogie} m，轴距 a = ${axle} m。每车四轴相对首轴滞后 0、a、B、B+a，按 D 重复。`,
    `速度 ${minSpeed}–${maxSpeed} km/h 等距取 ${points} 点。横轴 η = v/(f₁D)，v 换算为 m/s。动力系数 DAF 为跨中挠度绝对峰值与同列车静力影响线叠加峰值之比。冲击增量为 DAF − 1。`,
    '取前 5 个奇数模态，fₙ = n²f₁，逐轴进出桥时分段解析推进。每基频周期至少采 180 点并局部细化。离桥后至少计算 4 个周期，核对余振包络上界。最大采样 DAF 所在车速用 9 个奇数模态和每周期至少 360 点复算，相对偏差须小于 0.5%。',
  ].join('\n');
  const summary = `速度网格上最大 DAF 为 ${peak.daf.toFixed(5)}，对应 ${Number(peak.speed.toFixed(3))} km/h（η = ${peak.ratio.toFixed(5)}）。跨中动力与准静力峰值分别为 ${(peak.daf * stat * mm).toFixed(5)} mm 和 ${(stat * mm).toFixed(5)} mm。此工况加密复算相对偏差为 ${(error * 100).toPrecision(3)}%。`;
  const discussion = `η = 1 时相邻车辆通过周期与梁一阶自振周期相同，对应 ${Number((3.6 * frequency * car).toFixed(3))} km/h。各轴相位可加强或削弱响应，峰值也受 D/L、B/L、a/L、阻尼及编组影响。网格峰值只代表给定速度采样与模型，未考虑车桥耦合、轨道不平顺或轮轨脱离，不能据此确定运营限速。`;
  const dataset = datasetFromBytes(store, '列车过桥动力系数.csv', Buffer.from(rows.join('\n') + '\n'), 'simulation',
    title, { ...p, solver: 'train-bridge-v1', refined, error });
  const plot = { dataId: dataset.id, x: 'speed_ratio', y: 'DAF', mark: 'line', xUnit: '无量纲', yUnit: '无量纲' };
  const method = { id: newId('method'), title, input: '跨度、频率、列车几何、车速、阻尼比、轴重力和质量线密度',
    inputUnit: 'm / Hz / km/h / 1 / kN / kg·m⁻¹', output: '速度比与跨中挠度动力系数', outputUnit: '无量纲',
    conditions: '线弹性简支梁，等轴重、恒速、等车长列车。', source: 'SciFlow · train-bridge-v1' };
  return { dataset, plot, method, plan, discussion, summary, peak };
}

// V8's elementary functions can move a numerically flat peak by a few ns
// during local refinement. All other CSV fields, including DAF, stay exact.
export function validateTrainRerun(store, dataset, summary) {
  try {
    if (dataset?.kind !== 'simulation' || dataset.parameters?.solver !== 'train-bridge-v1') return false;
    // Authenticate the original before the simulation can write any new blob.
    const original = store.getBlob(dataset.digest);
    const rerun = trainSimulation(store, dataset.parameters);
    const expected = rerun.dataset;
    if (summary !== rerun.summary || dataset.count !== expected.count ||
      JSON.stringify(dataset.columns) !== JSON.stringify(expected.columns) ||
      JSON.stringify(dataset.numeric) !== JSON.stringify(expected.numeric)) return false;
    if (dataset.digest === expected.digest) return true;

    const rows = original.toString('utf8').split('\n');
    const reference = store.getBlob(expected.digest).toString('utf8').split('\n');
    if (rows.length !== reference.length || rows[0] !== reference[0] || rows.at(-1) !== '') return false;
    const time = expected.columns.indexOf('peak_time_s');
    for (let i = 1; i <= expected.count; i++) {
      if (rows[i] === reference[i]) continue;
      const cells = rows[i].split(','), target = reference[i].split(',');
      if (cells.length !== target.length) return false;
      const t = Number(cells[time]);
      if (!Number.isFinite(t) || t <= 0 || String(Number(t.toPrecision(12))) !== cells[time] ||
        Math.abs(t - Number(target[time])) > 1e-8) return false;
      if (cells.some((value, j) => j !== time && value !== target[j])) return false;
    }
    return true;
  } catch {
    // Missing, corrupt or malformed records cannot be certified.
    return false;
  }
}
