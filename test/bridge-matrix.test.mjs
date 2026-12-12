import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/domain.mjs';
import { trainDefaults, trainHistory, trainResponse } from '../src/train-bridge.mjs';
import { eta, levels, matrixCsv, sweep } from '../tools/bridge-matrix.mjs';
import { branchPair } from '../tools/bridge-branches.mjs';

test('dimensionless sweep covers the same peak at 4 and 5 Hz and checks the full tail and modal refinement', () => {
  const base = sweep('base');
  const higher = sweep('frequency', 5);
  assert.equal(eta.length, 601);
  assert.deepEqual([eta[0], eta.at(-1)], [0.2, 1.4]);
  assert.equal(levels.car.length, 60);
  for (const [key, values] of Object.entries(levels)) {
    assert.ok(values.includes(trainDefaults[key]));
    for (const value of values) {
      const { params } = trainResponse({ [key]: value });
      assert.ok(params.axle + params.bogie < params.car);
    }
  }
  assert.ok(Math.abs(base.peak.daf - 2.5513661583) < 1e-8);
  assert.equal(higher.peak.eta, 1.004);
  assert.ok(Math.abs(higher.peak.speed - 451.8) < 1e-8);
  base.rows.forEach((row, index) => {
    assert.equal(eta[index], row.eta);
    assert.ok(Math.abs(row.daf - higher.rows[index].daf) < 1e-10);
    assert.ok(Math.abs(row.daf - row.dynamic / row.stat) < 1e-10);
    assert.ok(row.error < 0.005);
    assert.ok(row.bound <= 1 && row.refinedBound <= 1);
  });
  const csv = matrixCsv({ cases: [base, higher] });
  const peaks = parseCsv(csv['bridge-peaks.csv'].toString());
  const results = parseCsv(csv['bridge-matrix.csv'].toString());
  assert.equal(results.rows.length, 2 * eta.length);
  assert.equal(peaks.rows.length, 2);
  assert.equal(Number(peaks.rows[1][peaks.columns.indexOf('DAF')]), higher.peak.daf);
  assert.equal(Number(peaks.rows[0][peaks.columns.indexOf('max_relative_error')]), base.maxError);
  assert.throws(() => sweep('car', 20), /参数/);
});

test('signed train history has the same midspan peak and a decaying post-exit tail', () => {
  const { atSpeed, mm } = trainResponse();
  const peak = atSpeed(361.44);
  const values = trainHistory({}, 361.44, [0, peak.time, peak.exit + 1, peak.exit + 2]);
  assert.ok(Math.abs(values[0]) < 1e-10);
  assert.ok(Math.abs(Math.abs(values[1]) - peak.magnitude * mm) < 1e-9);
  assert.ok(Math.abs(values[2]) <= peak.bound * peak.magnitude * mm);
  assert.ok(Math.abs(values[3]) < Math.abs(values[2]));
  assert.throws(() => atSpeed(0), /车速/);
  assert.throws(() => atSpeed(650.01), /车速/);
  assert.ok(atSpeed(10.02 + (650 - 10.02) * 7 / 7).magnitude > 0);
  assert.throws(() => trainHistory({}, 100, [-1]), /时间/);
});

test('a centimetre grid resolves both edges of the narrow second-harmonic crossover', () => {
  const lengths = [20.87, 20.88, 21, 21.01, 21.02, 30.51, 30.52];
  const pairs = lengths.map(car => branchPair(car));
  assert.deepEqual(pairs.map(row => Math.sign(row.gap)), [1, -1, -1, -1, 1, 1, -1]);
  assert.equal(pairs[2].first.eta, 0.9784);
  assert.equal(pairs[2].second.eta, 0.4984);
  assert.ok(Math.abs(pairs[2].gap + 0.00072919626) < 1e-8);
});
