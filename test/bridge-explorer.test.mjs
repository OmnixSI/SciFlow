import assert from 'node:assert/strict';
import test from 'node:test';
import { trainDefaults, trainResponse } from '../src/train-bridge.mjs';
import { bridgeExplorer } from '../tools/bridge-explorer.mjs';

function sample() {
  const eta = [0.8, 1, 1.004, 1.2];
  const levels = { span: [32, 40], frequency: [4, 5], car: [25, 30], axle: [2.5, 3], bogie: [17.5, 20], damping: [0.02, 0.04] };
  const cases = [{ key: 'base', value: null }, ...Object.entries(levels).map(([key, values]) => ({ key, value: values[1] }))];
  for (const item of cases) {
    const model = trainResponse(item.key === 'base' ? trainDefaults : { [item.key]: item.value });
    item.params = model.params;
    item.rows = eta.map(ratio => {
      const speed = 3.6 * model.params.frequency * model.params.car * ratio;
      const { magnitude, time, exit } = model.atSpeed(speed);
      return { eta: ratio, daf: magnitude / model.stat, refined: model.atSpeed(speed, 9, 360).magnitude / model.stat,
        stat: model.stat * model.mm, time, exit };
    });
  }
  return { eta, levels, cases };
}

test('offline explorer preserves all six comparisons, one shared baseline and the actual per-curve peaks', () => {
  const matrix = sample();
  const html = bridgeExplorer(matrix);
  assert.doesNotMatch(html, /<(?:script|link|img)\b[^>]*(?:src|href)=/i);
  const data = JSON.parse(html.match(/<script type="application\/json" id="matrix">([^<]+)<\/script>/)[1]);
  assert.equal(data.curves.length, 7);
  assert.deepEqual(data.eta, matrix.eta);
  assert.equal(data.curves[0].peak, 2);
  for (const [key, levels] of Object.entries(matrix.levels)) {
    assert.deepEqual(data.groups[key].map(item => item.value), levels);
    assert.equal(data.groups[key][0].index, 0);
    const curve = data.curves[data.groups[key][1].index];
    const { rows } = matrix.cases.find(item => item.key === key);
    assert.deepEqual(curve.daf, rows.map(row => row.daf));
    assert.deepEqual(curve.refined, rows.map(row => row.refined));
    assert.equal(curve.daf[curve.peak], Math.max(...curve.daf));
  }
  matrix.cases[1].params.car++;
  assert.throws(() => bridgeExplorer(matrix), /单因素/);
  matrix.cases[1].params.car--;
  matrix.cases[0].rows[0].eta = 0.99;
  assert.throws(() => bridgeExplorer(matrix), /网格/);
});
