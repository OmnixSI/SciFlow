import { trainDefaults, trainResponse } from '../src/train-bridge.mjs';

// All families share one dimensional reference case. Vary just one parameter
// and transform the common η axis to physical speeds for each case.
export const levels = {
  span: [24, 28, 32, 36, 40],
  frequency: [3, 3.5, 4, 4.5, 5],
  car: Array.from({ length: 60 }, (_, i) => (101 + i) / 5),
  axle: [1.5, 2, 2.5, 3, 3.5],
  bogie: [14, 15, 16, 17.5, 19, 20, 21],
  damping: [0.005, 0.01, 0.015, 0.02, 0.025, 0.03, 0.04],
};

export const eta = Array.from({ length: 601 }, (_, i) => (100 + i) / 500);

export function sweep(key, value = null) {
  if (key === 'base' ? value !== null : !Object.hasOwn(levels, key) || !levels[key].includes(value)) {
    throw new Error('请从已定义的列车算例中选择参数和水平。');
  }
  const form = key === 'base' ? { ...trainDefaults } : { ...trainDefaults, [key]: value };
  const speedAt = ratio => 3.6 * form.frequency * form.car * ratio;
  const response = trainResponse({ ...form, minSpeed: speedAt(eta[0]), maxSpeed: speedAt(eta.at(-1)), points: eta.length });
  const rows = eta.map(ratio => {
    const speed = speedAt(ratio);
    const normal = response.atSpeed(speed);
    const fine = response.atSpeed(speed, 9, 360);
    const daf = normal.magnitude / response.stat;
    const refined = fine.magnitude / response.stat;
    return { eta: ratio, speed, daf, refined, error: Math.abs(refined / daf - 1),
      bound: normal.bound, refinedBound: fine.bound, time: normal.time, exit: normal.exit,
      dynamic: normal.magnitude * response.mm, stat: response.stat * response.mm };
  });
  const peak = rows.reduce((a, b) => a.daf >= b.daf ? a : b);
  const maxError = Math.max(...rows.map(row => row.error));
  const maxBound = Math.max(...rows.map(row => Math.max(row.bound, row.refinedBound)));
  if (!(maxError < 0.005 && maxBound <= 1)) throw new Error('加密复算或余振上界检查失败 ' + key + '=' + value);
  return { key, value, params: response.params, rows, peak, maxError, maxBound };
}

export function bridgeMatrix() {
  const cases = [sweep('base', null)];
  for (const [key, values] of Object.entries(levels)) {
    for (const value of values) {
      if (value !== trainDefaults[key]) cases.push(sweep(key, value));
    }
  }
  return { eta, levels, cases };
}

export function matrixCsv(matrix) {
  const header = ['family', 'value', 'span_m', 'frequency_hz', 'car_m', 'axle_m', 'bogie_m', 'cars', 'damping',
    'axle_kN', 'mass_kg_m', 'eta', 'speed_kmh', 'v_over_2fL', 'D_over_L', 'a_over_L', 'B_over_L',
    'DAF', 'DAF_9modes', 'relative_error', 'dynamic_mm', 'static_mm', 'peak_time_s', 'exit_time_s',
    'tail_bound_over_peak', 'refined_tail_bound_over_peak'];
  const all = [header.join(',')];
  const peaks = [[...header, 'max_relative_error', 'max_tail_bound_over_peak'].join(',')];
  for (const item of matrix.cases) {
    const { span, frequency, car, axle, bogie, cars, damping, load, mass } = item.params;
    const common = [item.key, item.value, span, frequency, car, axle, bogie, cars, damping, load, mass];
    const fields = row => [...common, row.eta, row.speed, row.speed / (7.2 * frequency * span),
      car / span, axle / span, bogie / span, row.daf, row.refined, row.error, row.dynamic, row.stat,
      row.time, row.exit, row.bound, row.refinedBound];
    for (const row of item.rows) all.push(fields(row).join(','));
    peaks.push([...fields(item.peak), item.maxError, item.maxBound].join(','));
  }
  return {
    'bridge-matrix.csv': Buffer.from(all.join('\n') + '\n'),
    'bridge-peaks.csv': Buffer.from(peaks.join('\n') + '\n'),
  };
}
