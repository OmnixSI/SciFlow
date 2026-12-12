import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/domain.mjs';
import { bridgePaper } from '../tools/bridge-paper.mjs';

test('train paper reproduces the published baseline and distinguishes relative and fixed thresholds', async () => {
  const paper = await bridgePaper();
  const sweeps = parseCsv(paper.attachments['bridge-sweep.csv'].toString());
  const checks = parseCsv(paper.attachments['bridge-checks.csv'].toString());
  assert.equal(sweeps.rows.length, 3 * (501 + 1001));
  assert.equal(checks.rows.length, 6);
  assert.deepEqual(paper.tables[0].rows, [
    ['4', '365.76', '1.82440', '45.90', '未达到'],
    ['8', '361.44', '2.55137', '21.35', '13.50'],
    ['12', '360.00', '2.99629', '13.95', '26.45'],
  ]);
  for (const [cars, points, , peak, width95, width90, width25, refinement] of checks.rows) {
    const curve = sweeps.rows.filter(row => row[0] === cars && row[1] === points);
    assert.equal(curve.length, Number(points));
    assert.equal(Math.max(...curve.map(row => Number(row[3]))), Number(peak));
    assert.ok(Number(width95) < Number(width90));
    assert.equal(width25 === '', cars === '4');
    assert.ok(Number(refinement) < 0.00001);
  }
  const sources = JSON.parse(paper.attachments['bridge-evidence.json']);
  assert.deepEqual(sources.map(item => item.ref), paper.references);
  assert.ok(sources.every(item => item.excerpt && item.locator && item.attachmentSHA256));
  assert.equal(paper.figures[0].png.toString('ascii', 1, 4), 'PNG');
});
