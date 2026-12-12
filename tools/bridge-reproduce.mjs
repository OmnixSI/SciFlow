import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bridgeMatrix, matrixCsv } from './bridge-matrix.mjs';
import { branchChecks, branchCsv } from './bridge-branches.mjs';
import { independentChecks, independentCsv } from './bridge-independent.mjs';
import { bridgeExplorer } from './bridge-explorer.mjs';

export function computeStudy() {
  const matrix = bridgeMatrix();
  const branches = branchChecks(matrix);
  const checks = independentChecks(matrix);
  return { matrix, branches, checks };
}

export function studyFiles({ matrix, branches, checks }) {
  return { ...matrixCsv(matrix), ...branchCsv(branches), ...independentCsv(checks),
    'bridge-explorer.html': bridgeExplorer(matrix) };
}

export function reproduce(directory) {
  const path = resolve(directory || '.');
  mkdirSync(path, { recursive: true });
  const target = mkdtempSync(join(path, 'bridge-run-'));
  const original = dirname(fileURLToPath(import.meta.url));
  const digest = data => createHash('sha256').update(data).digest('hex');
  let different = 0;
  for (const [name, data] of Object.entries(studyFiles(computeStudy()))) {
    writeFileSync(join(target, name), data);
    const ref = join(original, name);
    const matches = existsSync(ref) ? digest(readFileSync(ref)) === digest(data) : null;
    if (matches === false) different++;
    console.log(name, matches == null ? digest(data) : matches ? '逐字节一致' : '有差异，请复核数值精度与运行环境');
  }
  console.log('复算结果已保存至', target);
  if (different) process.exitCode = 1;
}

if (import.meta.main) reproduce(process.argv[2]);
