import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const [reports, upstream] = process.argv.slice(2);
if (!reports || !upstream) throw new Error('Pass the research report directory and the pinned SKILL.md cache.');
const pinned = '4c84072e38c381581b8217a314211d24cc20a4d3';
const repo = 'K-Dense-AI/scientific-agent-skills';
const skills = [
  ['topic', 'literature-review'], ['method', 'hypothesis-generation'],
  ['figure', 'scientific-visualization'], ['writing', 'scientific-writing'],
  ['review', 'peer-review'], ['archive', 'citation-management'],
];
const stageIds = ['topic', 'method', 'figure', 'writing', 'review', 'archive', 'shared'];
const reviewNames = new Set(['reviewdog/reviewdog', 'danger/danger-js', 'vslavik/diff-pdf', 'dandavison/delta',
  'wilfred/difftastic', 'rtfpessoa/diff2html']);
const firstPath = path.join(reports, 'GitHub 六期案例库.md');
const secondPath = path.join(reports, '会后 v0.3', 'GitHub 第二轮案例矩阵.md');
function readRows(file, round) {
  const map = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const fields = line.slice(1, -1).split(/(?<!\\)\|/).map(field => field.trim().replace(/\\\|/g, '|'));
    if (!line.startsWith('|') || !(round === 1 ? /^[A-F]\d{2}$/ : /^[1-7]-\d{2}$/).test(fields[0])) continue;
    const [id, name, count, ...rest] = fields;
    const [node, ability, use] = round === 1 ? rest : ['', ...rest];
    map.set(name.toLowerCase(), { id, repo: name, stars: Number(count.replaceAll(',', '')), node, ability, use });
  }
  return map;
}
const first = readRows(firstPath, 1), second = readRows(secondPath, 2);
const lookup = new Set([...first.keys(), ...second.keys()]);
if (first.size !== 150 || second.size !== 154 || lookup.size !== 262) throw new Error('Unexpected numbers in case matrices.');
function firstStage(item, key) {
  const group = item.id[0];
  if (group === 'C') return item.node.includes('S8') ? 'figure' : 'method';
  if (group === 'E') return reviewNames.has(key) ? 'review' : 'archive';
  return { A: 'topic', B: 'method', D: 'writing', F: 'archive' }[group];
}
const cases = [...lookup].map(key => {
  const r1 = first.get(key), r2 = second.get(key);
  const latest = r2 ?? r1;
  return { repo: latest.repo, stars: latest.stars,
    stage: r2 ? stageIds[Number(r2.id[0]) - 1] : firstStage(r1, key),
    rounds: [r1, r2].filter(Boolean).map(({ id, stars, ability, use }) => ({ id, stars, ability, use })) };
}).sort((a, b) => b.stars - a.stars || a.repo.localeCompare(b.repo));
const installed = skills.map(([stage, name]) => {
  const file = 'kdense/' + name + '/SKILL.md';
  const data = fs.readFileSync(path.join(upstream, name + '.md'));
  fs.mkdirSync(path.dirname(path.join('modules', file)), { recursive: true });
  fs.writeFileSync(path.join('modules', file), data);
  return { id: 'kdense-' + name, stage, name, repo, stars: 59712, revision: pinned, license: 'MIT', file,
    digest: createHash('sha256').update(data).digest('hex'),
    url: 'https://github.com/' + repo + '/blob/' + pinned + '/skills/' + name + '/SKILL.md' };
});
fs.copyFileSync(path.join(upstream, 'LICENSE.md'), 'modules/kdense/LICENSE.md');
fs.writeFileSync('modules/catalog.json', JSON.stringify({
  snapshot: '2026-12-06', round1: first.size, round2: second.size, overlap: 42, installed, cases,
}, null, 2));
