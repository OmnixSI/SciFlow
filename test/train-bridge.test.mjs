import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeFigure, hash, parseCsv } from '../src/domain.mjs';
import { trainDefaults, trainSimulation, validateTrainRerun } from '../src/train-bridge.mjs';

function run(form) {
  let csv;
  const result = trainSimulation({ putBlob(bytes) { csv = bytes.toString('utf8'); return hash(bytes); } }, form);
  const { columns, rows } = parseCsv(csv);
  return { ...result, csv, data: rows.map(values => Object.fromEntries(columns.map((k, i) => [k, Number(values[i])]))) };
}

const close = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

test('train bridge produces a reproducible simulation, figure, protocol and peak check', () => {
  const { dataset, csv, plot, data, peak, summary, plan, discussion } = run();
  assert.equal(dataset.kind, 'simulation');
  assert.equal(dataset.count, 501);
  assert.equal(dataset.digest, hash(csv));
  assert.equal(run(dataset.parameters).dataset.digest, dataset.digest);
  assert.ok(dataset.parameters.error < 0.005);
  const figure = computeFigure(csv, dataset, plot);
  assert.equal(figure.missing, 0);
  assert.equal(figure.dataId, dataset.id);
  assert.equal(figure.xUnit, '无量纲');
  assert.equal(figure.yUnit, '无量纲');
  assert.match(summary, /361\.44/);
  assert.match(plan, /DAF/);
  assert.match(discussion, /车桥耦合/);
  close(peak.speed, 361.44);
  close(peak.ratio, 1.004);
  close(figure.max, peak.daf);
  close(peak.daf, 2.5513661583);
  for (const row of data) {
    close(row.DAF, row.dynamic_mm / row.static_mm);
    close(row.impact_ratio, row.DAF - 1);
    close(row.speed_ratio, row.speed_kmh / 360);
    assert.ok(row.tail_bound_over_peak >= 0 && row.tail_bound_over_peak <= 1);
  }
  // Reference complex modal response with 13 odd modes and 720 samples/T1.
  for (const [speed, daf] of [[180, 1.0648317515], [270, 1.2672281949], [360, 2.5497648564], [432, 1.3397489098]]) {
    close(data.find(row => row.speed_kmh === speed).DAF, daf, 0.0001);
  }
});

test('DAF scales with dimensionless geometry and speed, displacements scale with load', () => {
  const form = { points: 6, minSpeed: 120, maxSpeed: 360 };
  const base = run(form).data;
  const doubled = run({ ...form, load: '340' }).data;
  const similar = run({ ...form, frequency: 3, span: 40, car: 31.25, axle: 3.125, bogie: 21.875,
    minSpeed: 112.5, maxSpeed: 337.5 }).data;
  base.forEach((row, i) => {
    close(doubled[i].DAF, row.DAF);
    close(doubled[i].dynamic_mm, row.dynamic_mm * 2);
    close(similar[i].speed_ratio, row.speed_ratio);
    close(similar[i].DAF, row.DAF);
  });
});

test('static midspan load identity, slow crossing and simultaneous entry/exit', () => {
  const { load, mass, frequency } = trainDefaults;
  const span = 5;
  const ei = mass * (2 * Math.PI * frequency) ** 2 * (span / Math.PI) ** 4;
  const separated = run({ span, axle: 6, bogie: 14, car: 32, cars: 1, points: 2 });
  close(separated.data[0].static_mm, load * 1e6 * span ** 3 / (48 * ei));
  close(run({ minSpeed: 10, maxSpeed: 11, points: 2 }).data[0].DAF, 1, 0.005);
  const coincident = run({ span: 25, car: 25, frequency: 2, minSpeed: 360, maxSpeed: 361, points: 2 });
  assert.equal(coincident.data[0].v_over_2fL, 1);
  assert.ok(Number.isFinite(coincident.data[0].DAF));
});

test('rejects invalid geometry, degenerate, unbounded and excessively costly sweeps', () => {
  for (const form of [{ car: 20 }, { axle: 3, bogie: 3 }, { frequency: 'NaN' }, { minSpeed: 432 },
    { damping: 0 }, { cars: 2.5 }, { mass: 0 }, { points: 1 }, { points: 1002 }]) {
    assert.throws(() => trainSimulation({}, form), /间|小于|高于/);
  }
  assert.throws(() => trainSimulation({}, { frequency: 20, cars: 16, minSpeed: 10, maxSpeed: 11, points: 1001 }), /计算量/);
});

// Optional cross-check against the separately generated Python sensitivity sweep.
// SCIFLOW_TRAIN_REFERENCE=/path/to/sensitivity.csv node --test test/train-bridge.test.mjs
if (process.env.SCIFLOW_TRAIN_REFERENCE) test('cross-check each speed in all Python sweep cases', t => {
  const { columns, rows } = parseCsv(fs.readFileSync(process.env.SCIFLOW_TRAIN_REFERENCE, 'utf8'));
  const records = rows.map(row => Object.fromEntries(columns.map((k, i) => [k, row[i]])));
  const cases = Map.groupBy(records, row => row.case);
  let maxError = 0, maxTimeError = 0;
  for (const [label, reference] of cases) {
    const b = reference[0];
    const { data } = run({
      span: b.span_m, frequency: b.frequency_hz, car: b.car_m, bogie: b.bogie_m, axle: b.axle_m, cars: b.cars,
      damping: b.damping, load: b.axle_kN, mass: b.mass_kg_m, minSpeed: b.speed_kmh,
      maxSpeed: reference.at(-1).speed_kmh, points: reference.length,
    });
    data.forEach((row, i) => {
      const expected = reference[i];
      close(row.speed_kmh, Number(expected.speed_kmh));
      maxError = Math.max(maxError, Math.abs(row.DAF - expected.DAF));
      maxTimeError = Math.max(maxTimeError, Math.abs(row.peak_time_s - expected.peak_time_s));
      assert.ok(maxError < 1e-8 && maxTimeError < 1e-5, label + ' at ' + expected.speed_kmh + ' km/h');
    });
  }
  t.diagnostic(JSON.stringify({ cases: cases.size, samples: rows.length, maxError, maxTimeError }));
});

test('cross-runtime replay permits only nanosecond peak timing differences and authenticates the original', () => {
  const blobs = new Map();
  const store = {
    putBlob(bytes) { const digest = hash(bytes); blobs.set(digest, bytes); return digest; },
    getBlob(digest) { const bytes = blobs.get(digest); assert.equal(hash(bytes), digest); return bytes; },
  };
  const { dataset, summary } = trainSimulation(store, { points: 3 });
  const csv = store.getBlob(dataset.digest).toString('utf8');
  const altered = text => ({ ...dataset, digest: store.putBlob(Buffer.from(text)) });
  const check = text => validateTrainRerun(store, altered(text), summary);
  function modify(key, transform) {
    const lines = csv.split('\n'), fields = lines[1].split(','), index = dataset.columns.indexOf(key);
    fields[index] = transform(fields[index]);
    lines[1] = fields.join(',');
    return lines.join('\n');
  }
  const delta = amount => value => Number((Number(value) + amount).toPrecision(12));
  assert.ok(validateTrainRerun(store, dataset, summary));
  assert.ok(check(modify('peak_time_s', delta(6e-9))));
  assert.equal(check(modify('peak_time_s', delta(2e-8))), false);
  for (const key of ['DAF', 'speed_ratio', 'exit_time_s', 'dynamic_mm']) {
    assert.equal(check(modify(key, delta(1e-9))), false);
  }
  for (const invalid of ['NaN', 'Infinity', '', '1,2', '-1']) {
    assert.equal(check(modify('peak_time_s', () => invalid)), false);
  }
  assert.equal(check(modify('peak_time_s', t => ' ' + t)), false);
  assert.equal(check(csv.replace('DAF', 'daf')), false);
  assert.equal(check(csv.trimEnd()), false);
  assert.equal(check(csv + '\n'), false);
  assert.equal(validateTrainRerun(store, dataset, summary + '!'), false);
  blobs.set(dataset.digest, Buffer.from(modify('peak_time_s', delta(6e-9))));
  assert.equal(validateTrainRerun(store, dataset, summary), false);
});
