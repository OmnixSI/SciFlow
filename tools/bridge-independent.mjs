import { trainDefaults, trainHistory, trainResponse } from '../src/train-bridge.mjs';
import { levels, sweep } from './bridge-matrix.mjs';

const ratios = [0.2, 0.5, 0.75, 1, 1.004, 1.2, 1.4];
const ticks = 256; // minimum comparison samples per fundamental period
const relative = (actual, reference) => Math.abs(actual / reference - 1);

function axleDistances(p) {
  const distances = [];
  for (let i = 0; i < p.cars; i++) {
    for (const bogie of [0, p.bogie]) {
      distances.push(i * p.car + bogie, i * p.car + bogie + p.axle);
    }
  }
  return distances;
}

// Physical units throughout. Between entry, midspan and exit events, the
// influence sum is cubic. Its derivative A x² + B x + C is non-increasing.
function staticMm(p, distances) {
  const L = p.span;
  const EI = p.mass * (2 * Math.PI * p.frequency) ** 2 * (L / Math.PI) ** 4;
  const events = [...new Set(distances.flatMap(d => [d, d + L / 2, d + L]))].sort((a, b) => a - b);
  let max = 0;
  for (let i = 1; i < events.length; i++) {
    const left = events[i - 1], length = events[i] - left;
    let A = 0, B = 0, C = 0, value = 0;
    for (const d of distances) {
      const mid = left - d + length / 2;
      if (mid <= 0 || mid >= L) continue;
      const sign = mid < L / 2 ? 1 : -1;
      const a = sign > 0 ? left - d : L - left + d;
      value += a * (3 * L * L - 4 * a * a);
      A -= 12 * sign;
      B -= 24 * a;
      C += sign * (3 * L * L - 12 * a * a);
    }
    let x = C <= 0 ? 0 : length;
    if (C > 0 && (A * length + B) * length + C < 0) {
      x = 2 * C / (Math.sqrt(B * B - 4 * A * C) - B);
    }
    max = Math.max(max, value + x * (C + x * (B / 2 + A * x / 3)));
  }
  return max * p.load * 1e6 / (48 * EI);
}

// Integrate each signed midspan contribution q_n in mm, seconds, with the
// actual wheel positions. Event splitting keeps each RK4 step on one smooth
// forcing branch. No production modal coefficients or rotations are reused.
function integrate(p, speed, distances, count, stepsPerPeriod) {
  const velocity = speed / 3.6;
  const exit = (distances.at(-1) + p.span) / velocity;
  const end = exit + 4 / p.frequency;
  const frames = Math.ceil(end * p.frequency * ticks);
  const stride = stepsPerPeriod / ticks;
  const dt = end / (frames * stride);
  const displacement = new Float64Array(frames * stride + 1);
  const events = [...new Set(distances.flatMap(d => [d / velocity, (d + p.span) / velocity]))].sort((a, b) => a - b);
  const scale = 2e6 * p.load / (p.mass * p.span);
  for (let i = 0; i < count; i++) {
    const n = 2 * i + 1;
    const omega = 2 * Math.PI * p.frequency * n * n;
    const stiffness = omega * omega, damping = 2 * p.damping * omega;
    const wave = n * Math.PI / p.span;
    const load = (i % 2 ? -scale : scale);
    let q = 0, v = 0, t = 0, event = 1;
    let first = 0, last = 0;
    function force(time) {
      const position = velocity * time;
      let sum = 0;
      for (let j = first; j < last; j++) sum += Math.sin(wave * (position - distances[j]));
      return sum * load;
    }
    for (let j = 1; j < displacement.length; j++) {
      const target = j * dt;
      while (t < target) {
        const stop = Math.min(target, events[event] ?? target);
        const h = stop - t;
        const center = (stop + t) / 2;
        while (last < distances.length && distances[last] <= velocity * center) last++;
        while (first < last && distances[first] + p.span <= velocity * center) first++;
        const middleForce = force(center);
        const a1 = force(t) - damping * v - stiffness * q;
        const v2 = v + h * a1 / 2;
        const a2 = middleForce - damping * v2 - stiffness * (q + h * v / 2);
        const v3 = v + h * a2 / 2;
        const a3 = middleForce - damping * v3 - stiffness * (q + h * v2 / 2);
        const v4 = v + h * a3;
        const a4 = force(stop) - damping * v4 - stiffness * (q + h * v3);
        q += h * (v + 2 * v2 + 2 * v3 + v4) / 6;
        v += h * (a1 + 2 * a2 + 2 * a3 + a4) / 6;
        t = stop;
        if (t === events[event]) event++;
      }
      displacement[j] += q;
    }
  }
  let index = 0;
  for (let i = 1; i < displacement.length; i++) {
    if (Math.abs(displacement[i]) > Math.abs(displacement[index])) index = i;
  }
  // Local quadratic interpolation on the uniform integration grid.
  let peak = Math.abs(displacement[index]), peakTime = index * dt;
  if (index > 0 && index + 1 < displacement.length) {
    const left = Math.abs(displacement[index - 1]), right = Math.abs(displacement[index + 1]);
    const curvature = 2 * peak - left - right;
    if (curvature > 0) {
      peak += (right - left) ** 2 / (8 * curvature);
      peakTime += dt * (right - left) / (2 * curvature);
    }
  }
  const time = Array.from({ length: frames + 1 }, (_, j) => j * stride * dt);
  const mm = time.map((_, j) => displacement[j * stride]);
  return { exit, dt, peak, peakTime, time, mm };
}

function historyError(reference, actual) {
  let error = 0;
  for (let j = 0; j < reference.mm.length; j++) error = Math.max(error, Math.abs(reference.mm[j] - actual[j]));
  return error / reference.peak;
}

function residualRatio(run) {
  let amplitude = 0;
  for (let i = 0; i < run.time.length; i++) {
    if (run.time[i] >= run.exit) amplitude = Math.max(amplitude, Math.abs(run.mm[i]));
  }
  return amplitude / run.peak;
}

// One undamped axle, first mode, including the removable singularity β=1.
// The sine driver is switched off after the traversal time by superposition.
function singleAxleChecks() {
  const p = { ...trainDefaults, span: 25, frequency: 2 };
  const omega = 2 * Math.PI * p.frequency;
  const scale = 2e6 * p.load / (p.mass * p.span * omega ** 2);
  return [1 / 4, 1 / 3, 0.4, 1].map(beta => {
    const speed = 7.2 * beta * p.span * p.frequency;
    const undamped = integrate({ ...p, damping: 0 }, speed, [0], 1, 2048);
    function response(t) {
      if (t < 0) return 0;
      const a = omega * t;
      if (beta === 1) return scale * (Math.sin(a) - a * Math.cos(a)) / 2;
      return scale * (Math.sin(beta * a) - beta * Math.sin(a)) / (1 - beta * beta);
    }
    const exact = undamped.time.map(t => response(t) + response(t - undamped.exit));
    const damped = integrate(p, speed, [0], 1, 2048);
    return { beta, speed, span: p.span, frequency: p.frequency, undampedError: historyError(undamped, exact),
      dampedError: historyError(damped, trainHistory(p, speed, damped.time, 1, true)),
      undampedResidual: residualRatio(undamped), dampedResidual: residualRatio(damped) };
  });
}

function cancellationChecks() {
  // At η=N/(N+1), successive cars differ by 2π/N modulo 2π, so their
  // first-mode residual phasors sum to zero in the undamped limit.
  const p = trainDefaults;
  return [p.cars / (p.cars + 1), 1].map(eta => {
    const speed = 3.6 * p.car * p.frequency * eta;
    const response = damping => integrate({ ...p, damping }, speed, axleDistances(p), 1, 2048);
    const damped = response(p.damping);
    return { eta, speed, undampedResidual: residualRatio(response(0)), dampedResidual: residualRatio(damped),
      dampedError: historyError(damped, trainHistory(p, speed, damped.time, 1)) };
  });
}

function similarityChecks() {
  const base = trainResponse();
  const scaled = trainResponse({ span: 40, frequency: 3, car: 31.25, bogie: 21.875, axle: 3.125 });
  const lengthFactor = 40 / 32, frequencyFactor = 3 / 4;
  const scale = 1 / (lengthFactor * frequencyFactor ** 2);
  return ratios.map(eta => {
    const speed = 3.6 * base.params.car * base.params.frequency * eta;
    const scaledSpeed = speed * lengthFactor * frequencyFactor;
    const original = base.atSpeed(speed), similar = scaled.atSpeed(scaledSpeed);
    const daf = original.magnitude / base.stat, scaledDaf = similar.magnitude / scaled.stat;
    return { eta, speed, scaledSpeed, daf, scaledDaf, lengthFactor, frequencyFactor, displacementFactor: scale,
      dafError: relative(scaledDaf, daf),
      displacementError: relative(similar.magnitude * scaled.mm, scale * original.magnitude * base.mm) };
  });
}

export function independentChecks(matrix) {
  const history = [], integration = [];
  const settings = [['base', null]];
  for (const [key, values] of Object.entries(levels)) {
    settings.push([key, values[0]], [key, values.at(-1)]);
  }
  for (const [key, value] of settings) {
    const item = matrix ? matrix.cases.find(c => c.key === key && c.value === value) : sweep(key, value);
    if (!item) throw new Error('缺少独立校核工况 ' + key + '=' + value);
    const { params, rows, peak } = item;
    const distances = axleDistances(params);
    const stat = staticMm(params, distances);
    for (const eta of new Set([...ratios, peak.eta])) {
      const row = rows.find(r => r.eta === eta);
      if (!row) throw new Error('缺少独立校核速度比 ' + eta);
      const coarse = integrate(params, row.speed, distances, 5, 1024);
      const fine = integrate(params, row.speed, distances, 5, 2048);
      const actual = trainHistory(params, row.speed, fine.time);
      const daf = fine.peak / stat;
      integration.push({ family: key, value, eta, speed_kmh: row.speed, exit_s: fine.exit, dt_s: fine.dt,
        samples: fine.time.length, production_DAF: row.daf, rk4_DAF: daf, coarse_DAF: coarse.peak / stat,
        production_peak_s: row.time, rk4_peak_s: fine.peakTime, rk4_dynamic_mm: fine.peak, rk4_static_mm: stat,
        staticError: relative(row.stat, stat), dafError: relative(row.daf, daf),
        stepError: relative(coarse.peak, fine.peak), historyError: historyError(fine, actual) });
      if (key === 'base' && eta === peak.eta) {
        fine.time.forEach((time, j) => history.push({ speed_kmh: row.speed, time_s: time,
          production_mm: actual[j], rk4_mm: fine.mm[j], error_mm: actual[j] - fine.mm[j] }));
      }
    }
  }
  const singleAxle = singleAxleChecks(), cancellation = cancellationChecks(), similarity = similarityChecks();
  const maxima = {
    daf: Math.max(...integration.map(r => r.dafError)),
    history: Math.max(...integration.map(r => r.historyError)),
    step: Math.max(...integration.map(r => r.stepError)),
    static: Math.max(...integration.map(r => r.staticError)),
    analytic: Math.max(...singleAxle.map(r => r.undampedError)),
    similarity: Math.max(...similarity.map(r => Math.max(r.dafError, r.displacementError))),
  };
  if (!Object.values(maxima).every(Number.isFinite) || !history.length) throw new Error('校核时程或误差无效。');
  return { singleAxle, integration, history, similarity, cancellation, maxima };
}

export function independentCsv({ history, integration, ...controls }) {
  function csv(records) {
    const header = Object.keys(records[0]);
    return Buffer.from([header, ...records.map(row => header.map(k => row[k]))].map(row => row.join(',')).join('\n') + '\n');
  }
  return {
    'bridge-independent.csv': csv(integration),
    'bridge-history.csv': csv(history),
    'bridge-controls.json': Buffer.from(JSON.stringify({
      conventions: {
        baseParameters: trainDefaults, speedUnit: 'km/h', displacementUnit: 'mm', timeUnit: 's',
        relativeError: '|production / fine RK4 - 1|, fraction',
        stepError: '|coarse RK4 / fine RK4 - 1|, fraction',
        historyError: 'max |comparison(t) - fine RK4(t)| / peak |fine RK4|',
        residual: 'sampled peak after exit through 4 fundamental periods / full peak, first mode',
        historySamplesPerPeriodAtLeast: ticks, coarseStepsPerPeriodAtLeast: 1024, fineStepsPerPeriodAtLeast: 2048,
      }, ...controls,
    }, null, 2) + '\n'),
  };
}

if (import.meta.main) console.log(JSON.stringify(independentChecks(), null, 2));
