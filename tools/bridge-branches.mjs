import { trainResponse } from '../src/train-bridge.mjs';

// Integer ticks keep the 0.002 and 0.0001 meshes nested at both ends.
function range(lo, hi, step) {
  return Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
}

function localPeak(candidates, lo, hi, daf) {
  let best = candidates[0];
  for (const center of candidates) {
    for (const tick of range(Math.max(lo, center - 40), Math.min(hi, center + 40), 1)) {
      if (daf(tick) > daf(best)) best = tick;
    }
  }
  return best;
}

export function branchPair(car, previouslyComputed) {
  const { params, atSpeed, stat } = trainResponse({ car });
  const speedAt = tick => 3.6 * params.frequency * car * (tick / 10000);
  const values = new Map(previouslyComputed?.map(row => [Math.round(row.eta * 10000), row.refined]));
  const before = values.size;
  function daf(tick) {
    if (!values.has(tick)) values.set(tick, atSpeed(speedAt(tick), 9, 360).magnitude / stat);
    return values.get(tick);
  }
  function peak(lo, hi) {
    // Refine every local candidate, including one-sided maxima at the two endpoints.
    const candidates = range(lo, hi, 20).filter(tick =>
      (tick === lo || daf(tick) >= daf(tick - 20)) && (tick === hi || daf(tick) >= daf(tick + 20)));
    const best = localPeak(candidates, lo, hi, daf);
    return { eta: best / 10000, daf: daf(best), speed: speedAt(best) };
  }
  const first = peak(9000, 11000), second = peak(4500, 5500);
  return { car, first, second, gap: first.daf - second.daf, evaluations: values.size - before };
}

// Recheck the small differences near the observed reversals with two additional discretizations.
function refinePair({ car, first, second, gap }, modes, samples) {
  const { params, atSpeed, stat } = trainResponse({ car });
  const cache = new Map();
  function daf(tick) {
    const speed = 3.6 * params.frequency * car * (tick / 10000);
    if (!cache.has(tick)) cache.set(tick, atSpeed(speed, modes, samples).magnitude / stat);
    return cache.get(tick);
  }
  const a = localPeak([Math.round(first.eta * 10000)], 9000, 11000, daf);
  const b = localPeak([Math.round(second.eta * 10000)], 4500, 5500, daf);
  const refinedGap = daf(a) - daf(b);
  return { car, modes, samples, eta1: a / 10000, eta2: b / 10000, daf1: daf(a), daf2: daf(b),
    gap: refinedGap, delta: refinedGap - gap, evaluations: cache.size };
}

export function branchChecks(matrix) {
  const curves = new Map(matrix.cases.filter(c => c.key === 'base' || c.key === 'car')
    .map(c => [c.params.car, c.rows]));
  const lengths = matrix.levels.car.map(car => branchPair(car, curves.get(car)));
  const results = new Map(lengths.map(row => [row.car, row]));
  const dense = [], crossings = [];
  for (const [lo, hi] of [[2080, 2120], [3040, 3060]]) {
    let previous;
    for (const cm of range(lo, hi, 1)) {
      const car = cm / 100;
      const current = results.get(car) ?? branchPair(car);
      dense.push(current);
      if (previous && Math.sign(previous.gap) !== Math.sign(current.gap)) {
        crossings.push({ from: previous.car, to: car, winner: current.gap > 0 ? 'first' : 'second' });
      }
      previous = current;
    }
  }
  const evaluations = lengths.reduce((n, row) => n + row.evaluations, 0) +
    dense.reduce((n, row) => n + (results.has(row.car) ? 0 : row.evaluations), 0);
  const targets = new Set([21, ...crossings.flatMap(item => [item.from, item.to])]);
  const refinements = dense.filter(row => targets.has(row.car))
    .flatMap(row => [refinePair(row, 13, 720), refinePair(row, 17, 1440)]);
  return { lengths, dense, crossings, evaluations, refinements };
}

export function branchCsv({ lengths, dense, refinements }) {
  const rows = ['car_m,eta_first,DAF_first,speed_first_kmh,eta_second,DAF_second,speed_second_kmh,DAF_first_minus_second'];
  const all = new Map([...lengths, ...dense].map(row => [row.car, row]));
  for (const { car, first, second, gap } of [...all.values()].sort((a, b) => a.car - b.car)) {
    rows.push([car, first.eta, first.daf, first.speed, second.eta, second.daf, second.speed, gap].join(','));
  }
  const checks = ['car_m,odd_modes,samples_per_cycle,eta_first,eta_second,DAF_first,DAF_second,gap,change_vs_9_modes,evaluations'];
  for (const { car, modes, samples, eta1, eta2, daf1, daf2, gap, delta, evaluations } of refinements) {
    checks.push([car, modes, samples, eta1, eta2, daf1, daf2, gap, delta, evaluations].join(','));
  }
  return { 'bridge-branches.csv': Buffer.from(rows.join('\n') + '\n'),
    'bridge-branch-refine.csv': Buffer.from(checks.join('\n') + '\n') };
}
