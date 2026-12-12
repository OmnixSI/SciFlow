// node --use-env-proxy tools/verify-literature.mjs manifest.json NEW_RESULT_DIR
// The output contains research material. Keep the workspace local.
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { newProject, now, hash } from '../src/domain.mjs';
import { makeSemanticSearch } from '../src/semantic.mjs';
import { readBatch, verifySources } from '../src/auto-research.mjs';
import { registerPapers, screenAutomatically } from '../src/reading.mjs';

const [, , file, root, query] = process.argv;
const retry = query === '--retry-failed';
if (!file || !root || (!retry && fs.existsSync(root))) throw new Error('Pass the input JSON and a new, empty destination.');
const input = fs.readFileSync(file);
const rows = JSON.parse(input);
if (!Array.isArray(rows) || !rows.length || rows.some(r => !r.doi || !r.title || !r.url)) throw new Error('Expected DOI, title and URL.');
const store = new Store(root);
const p = retry ? store.active : newProject({ name:'文献批测', question:query || '铁路桥梁振动、列车车速与桥梁动力响应', guided:'on' });
if (retry) {
  const previous = JSON.parse(fs.readFileSync(path.join(root,'results.json')));
  if (previous.report.input !== hash(input) || rows.some((r,i) => r.doi !== p.papers[i]?.doi)) throw new Error('样本版本已变更。');
} else {
  registerPapers(p, rows.map((r,i) => ({ ...r, id:'paper-'+i, status:'待精读', addedAt:now() })), path.basename(file));
  if (p.papers.length !== rows.length) throw new Error('输入含重复条目。');
  store.update(s => { s.projects.push(p); s.active = p.id; });
}
const signal = new AbortController().signal;
const started = now();
const stats = await readBatch(store, p.id, {}, {
  fetch, semantic: makeSemanticSearch(root), progress: (_,message) => console.log(message),
}, signal);
store.project(p.id, screenAutomatically);
const cards = verifySources(store, store.active, store.active.evidence);
const screened = verifySources(store, store.active);
const results = store.active.papers.map(row => {
  const card = cards.find(c => c.paperId === row.id);
  const attempt = store.active.readLog.findLast(r => r.paperId === row.id);
  return { doi:row.doi,title:row.title, ...attempt, passage:card && { locator:card.locator, excerpt:card.excerpt,
    similarity:card.similarity, original:card.attachment.digest, extension:card.attachment.extension } };
});
const report = { input: hash(input), started, ended: now(), newCards: stats.learned, total: rows.length, attempts: store.active.readLog.length, read: results.filter(r=>r.read).length,
  verified: cards.length, included: screened.length, embedded: cards.filter(c => c.similarity != null).length, truncated: results.filter(r=>r.truncated).length };
fs.writeFileSync(path.join(root,retry ? 'recheck.json' : 'results.json'), JSON.stringify({ report, results }, null, 2));
console.log(report);
if (cards.length / rows.length <= .98) process.exitCode = 1;
