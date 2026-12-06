import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateColumn } from '../src/csv-calculation.mjs';
import { hash, parseCsv } from '../src/domain.mjs';
import { verifyCalculation } from '../src/files.mjs';

test('row calculation respects precedence, column names, missing data and signed exponents', () => {
  const raw = 'speed,a−b\n2,2\n3,2\n4,0\n,1\n';
  const result = calculateColumn(raw, {
    column: 'value', formula: '−[speed]^2 / [a−b] + 1e−2',
  });
  assert.deepEqual(result.used, ['speed', 'a−b']);
  assert.equal(result.valid, 2);
  assert.equal(result.missing, 2);
  assert.deepEqual(parseCsv(result.csv).rows.map(row => row.at(-1)), ['-1.99', '-4.49', '', '']);
});

test('formula replay verifies exact input and output digests and rejects unsupported syntax', () => {
  const raw = Buffer.from('speed,density\n10,1.225\n20,1.225\n30,1.225\n');
  const result = calculateColumn(raw.toString(), { column: 'q', formula: '0.5 * [density] * [speed]^2' });
  const { csv, ...recipe } = result;
  const dataset = { digest: hash(csv), calculation: { ...recipe, inputDigest: hash(raw) } };
  assert.equal(verifyCalculation(raw, dataset), 3);
  assert.throws(() => verifyCalculation(Buffer.from('changed'), dataset), /输入版本/);
  assert.throws(() => verifyCalculation(raw, { ...dataset, digest: hash('changed') }), /复算/);
  assert.throws(() => calculateColumn(raw.toString(), { column: 'q', formula: 'sum([density])' }), /只支持/);
});
