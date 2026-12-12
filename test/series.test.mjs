import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFigure, hash, pythonScript } from '../src/domain.mjs';
import { closestPoint, drawPlot } from '../ui/plots.mjs';

const plot = { x: 'x', y: 'response', compareY: 'control', xUnit: 's', yUnit: 'mm', mark: 'bar' };
const fixture = 'x,response,control\n8,2,-1\n1,4,\n4,3,1e+400\n2,NaN,100\n8,6,3';
function figure(data = fixture, settings = plot) {
  return computeFigure(data, { id: 'csv', digest: hash(data), kind: 'teaching' }, settings);
}

test('comparison bars use a common complete-case sample and preserve row order for repeated x values', () => {
  const result = figure();
  assert.equal(result.count, 2);
  assert.equal(result.missing, 3);
  assert.equal(result.mean, 4);
  assert.equal(result.compareMean, 1);
  assert.deepEqual(result.points, [
    { row: 1, x: 8, y: 2, compare: -1 },
    { row: 5, x: 8, y: 6, compare: 3 },
  ]);
  const context = {
    fillRect() {}, fillText() {}, save() {}, restore() {}, translate() {}, rotate() {},
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  };
  const hits = drawPlot({ getContext: () => context }, result);
  assert.equal(hits.length, 4);
  assert.ok(hits[1].py > hits[1].zero);
  assert.ok(hits[2].py < hits[2].zero);
  const overTallBar = closestPoint(hits, hits[2].px, hits[2].zero - 1);
  assert.deepEqual([overTallBar.series, overTallBar.row, overTallBar.y], ['response', 5, 6]);
  const overControl = closestPoint(hits, hits[1].px, hits[1].zero + 1);
  assert.deepEqual([overControl.series, overControl.row, overControl.y], ['control', 1, -1]);
});

test('bar charts reject ambiguous columns, insufficient pairs and more than forty groups', () => {
  for (const compareY of ['x', 'response', 'unknown']) {
    assert.throws(() => figure(fixture, { ...plot, compareY }), /对照列/);
  }
  assert.throws(() => figure(fixture, { ...plot, mark: 'line' }), /对照列/);
  assert.throws(() => figure('x,response,control\n1,1,3\n2,5,'), /至少需要两行/);
  const dense = 'x,response,control\n' + '0,2,3\n'.repeat(40);
  assert.equal(figure(dense).count, 40);
  assert.throws(() => figure(dense + '1,2,3'), /40 组/);
  assert.equal(figure(fixture, { ...plot, compareY: '' }).count, 4);
});

test('Python export keeps user-supplied column labels literal and checks both digest and pair count', () => {
  const control = 'a"$b\nc';
  const input = 'x,response,"a""$b\nc"\n1,2,3\n2,3,4\n';
  const result = figure(input, { ...plot, compareY: control });
  const script = pythonScript(result, 'data.csv');
  assert.ok(script.includes(JSON.stringify(['x', 'response', control])));
  assert.ok(script.includes(hash(input)));
  assert.match(script, /if len\(valid\) != 2/);
  assert.match(script, /figure-reproduced\.svg/);
  assert.match(script, /figure-reproduced\.png/);
});
