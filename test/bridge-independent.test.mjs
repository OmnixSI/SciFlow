import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { independentChecks, independentCsv } from '../tools/bridge-independent.mjs';

let checks;
before(() => { checks = independentChecks(); });

test('dimensional RK4 agrees with the production solution at both extremes of all six families', () => {
  const { integration, maxima } = checks;
  const byCase = Map.groupBy(integration, row => row.family + '=' + row.value);
  assert.equal(byCase.size, 13);
  for (const rows of byCase.values()) {
    for (const ratio of [0.2, 0.5, 0.75, 1, 1.004, 1.2, 1.4]) assert.ok(rows.some(row => row.eta === ratio));
  }
  assert.ok(integration.length > 13 * 7, 'include each distinct local sweep maximum');
  assert.ok(maxima.daf < 1e-6);
  assert.ok(maxima.step < 1e-6);
  assert.ok(maxima.static < 1e-11);
  assert.ok(maxima.history < 1e-6);
  const peak = integration.find(row => row.family === 'base' && row.eta === 1.004);
  assert.ok(Math.abs(peak.rk4_DAF - 2.5513661583) < 1e-7);
  assert.ok(Math.abs(peak.rk4_peak_s - peak.production_peak_s) < 1e-6);
  assert.ok(Math.abs(peak.rk4_static_mm - 3.1303375778) < 1e-8);
});

test('single axle closed form, finite resonance limit, train cancellation and dimensional similitude', () => {
  const { singleAxle, cancellation, similarity, maxima } = checks;
  assert.ok(maxima.analytic < 1e-9);
  assert.deepEqual(singleAxle.map(row => row.beta), [0.25, 1 / 3, 0.4, 1]);
  assert.ok(singleAxle.every(row => row.dampedError < 1e-9));
  assert.ok(singleAxle[1].undampedResidual < 1e-9);
  assert.ok(singleAxle[1].dampedResidual > 0.04);
  assert.ok(singleAxle[3].undampedResidual > 0.99);
  const [cancel, reinforced] = cancellation;
  assert.ok(cancel.undampedResidual < 1e-9);
  assert.ok(cancel.dampedResidual > 0.06 && cancel.dampedResidual < 0.08);
  assert.ok(reinforced.dampedResidual > 0.6);
  assert.ok(cancellation.every(row => row.dampedError < 1e-9));
  assert.equal(similarity.length, 7);
  assert.ok(maxima.similarity < 1e-11);
});

test('attachments include signed samples from first entry through four free cycles and raw controls', () => {
  const files = independentCsv(checks);
  const { history, integration } = checks;
  const peak = integration.find(row => row.family === 'base' && row.eta === 1.004);
  assert.equal(history.length, peak.samples);
  assert.equal(history[0].time_s, 0);
  assert.equal(history[0].rk4_mm, 0);
  assert.ok(Math.abs(history.at(-1).time_s - peak.exit_s - 1) < 1e-12);
  assert.ok(history.some(row => row.rk4_mm < 0));
  assert.ok(history.every(row => Math.abs(row.error_mm) <= peak.rk4_dynamic_mm * 1e-6));
  assert.equal(files['bridge-history.csv'].toString().trim().split('\n').length, history.length + 1);
  assert.equal(files['bridge-independent.csv'].toString().trim().split('\n').length, integration.length + 1);
  assert.deepEqual(JSON.parse(files['bridge-controls.json']).maxima, checks.maxima);
});
