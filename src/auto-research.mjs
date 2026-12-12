import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { addEvent, basis, clean, computeFigure, hash, newId, newProject, now, selectedArtifact } from './domain.mjs';
import { checkedFolderFile, discoverLocalPdfs } from './library-folder.mjs';
import { fileBytes } from './files.mjs';
import { knowledgeTextLimit, readKnowledgeFile, saveKnowledge } from './knowledge.mjs';
import { activeEvidenceDecision, activeReviewDecision, inspectResearchDraft, recordReviewDecision, usableEvidence } from './research-decisions.mjs';
import { createClaimPlan, runClaimPlan } from './claim-team.mjs';
import { readOpenPaper } from './open-literature.mjs';
import { canonical, extractPassage, learnPaper, matchesLocation, paperForFile, recordFailure, registerPapers } from './reading.mjs';
import { trainSimulation, validateTrainRerun } from './train-bridge.mjs';

const bibliography = JSON.parse(fs.readFileSync(new URL('./train-sources.json', import.meta.url), 'utf8'));

const monitoring = JSON.parse(fs.readFileSync(new URL('./monitoring-sources.json', import.meta.url), 'utf8'));

export function trainProject(store, form) {
  const project = newProject({ name: '高速铁路简支梁 · 移动荷载', guided: 'on',
    question: '高速铁路简支梁的跨中挠度动力系数如何随速度比、跨度、频率、车长和轴距变化？',
    scope: '恒速多轴列车，竖向线弹性梁。检索移动荷载、共振、消振和动力放大。',
    hypothesis: '在覆盖一阶重复激励的速度区间内，动力系数可能出现局部峰值。若只出现单调变化，则该区间不支持这一预测。',
  });
  const { dataset, method, plot, plan, summary, discussion } = trainSimulation(store, form);
  project.methods.push(method);
  project.protocol = { id: newId('plan'), plan, methods: [method], links: [], at: now(), kind: '探索性 · 仿真随方案生成' };
  project.datasets.push(dataset);
  project.plot = plot;
  project.trainStudy = { dataId: dataset.id, summary, discussion };
  project.journal = '内部计算报告';
  project.journalGuide = '单列模型、参数、验证与限制。保留原文定位和 CSV。';
  project.autoScreen = true;
  project.machineArchive = true;
  if (form.online === 'on') {
    const useMonitoring = form.corpus === 'pmc';
    const registry = useMonitoring ? monitoring : bibliography;
    const origin = useMonitoring ? 'Europe PMC · 桥梁振动与监测' : '铁路桥主题书目 · Crossref / Semantic Scholar';
    const rows = registry.map(row => ({ ...structuredClone(row), id: newId('paper'), addedAt: now(),
      url: 'https://doi.org/' + row.doi, status: '待精读', origin }));
    registerPapers(project, rows, useMonitoring ? origin : '铁路桥主题书目 · railway bridge resonance / moving loads');
    project.readOnline = true;
    const queries = clean(form.query, 300);
    if (queries) Object.assign(project.searchPlan, { queries, from: 1990, rounds: 1, perRound: 10, online: true, open: true, read: true });
  }
  addEvent(project, '移动荷载仿真', summary, 'method');
  return project;
}

async function localSource(store, item) {
  const text = await readKnowledgeFile(item.id + '.' + item.source.extension, store.getBlob(item.source.digest));
  return { text, knowledgeId: item.id, url: item.source.url, channel: '知识库',
    attachment: { name: item.source.name, digest: item.source.digest, extension: '.' + item.source.extension } };
}

function matchLibrary(state, paper) {
  return state.knowledge?.find(entry => entry.origin === 'file' && !entry.archived && entry.source.digest &&
    ((paper.doi && entry.source.doi?.toLowerCase() === paper.doi.toLowerCase()) ||
    (paper.digest && paper.digest === entry.source.digest) ||
    (paper.title.length > 28 && !(paper.doi && entry.source.doi) && canonical(entry.text.slice(0, 3600)).toLowerCase().includes(canonical(paper.title).toLowerCase()))));
}

export async function readFolder(store, id, root, { screen = true, matchedOnly = true } = {}, io, signal) {
  const { files, skipped, limited } = await discoverLocalPdfs(root, { signal });
  const stats = { duplicate: 0, unmatched: 0, excluded: 0, failed: 0 };
  const result = await readBatch(store, id, { files, root, screen, matchedOnly, stats }, io, signal);
  return { ...result, ...stats, skipped, limited };
}

export async function readBatch(store, id, options, { fetch, semantic, progress }, signal) {
  const project = () => store.state.projects.find(p => p.id === id);
  const jobs = options.files ? options.files.map(file => ({ file })) :
    options.library ? (store.state.knowledge ?? []).filter(k => !k.archived && k.origin === 'file' &&
      (!options.entryId || options.entryId === k.id)).map(entry => ({ entry })) :
    project().papers.filter(paper => !['暂缓','排除'].includes(paper.status) && !paper.knowledgeId &&
      (!options.retry || options.retry.includes(paper.id)) && (!options.paperId || paper.id === options.paperId) && (!options.fresh || !paper.readStatus) &&
      (paper.url || paper.doi || paper.openUrls?.length)).map(paper => ({ paper }));
  if (!jobs.length) return { total: 0, learned: 0 };
  let next = 0, done = 0, learned = 0;
  const retry = [];
  const stats = options.stats ?? {};
  const seen = new Set(project().evidence.filter(ev => ev.auto).map(ev => ev.attachment?.digest));
  async function worker() {
    while (next < jobs.length) {
      signal.throwIfAborted();
      const { file, entry, paper: original } = jobs[next++];
      let pendingBytes, validBody = false;
      let paper = original, source, sourceKey = entry?.source.digest;
      const name = file ? path.basename(file) : entry?.title;
      try {
        if (file) {
          const safe = options.root ? await checkedFolderFile(options.root, file) : file;
          const bytes = fileBytes(safe, 35 * 1024 * 1024);
          const digest = hash(bytes);
          if (options.root && seen.has(digest)) { stats.duplicate++; continue; }
          seen.add(digest);
          sourceKey = digest;
          pendingBytes = bytes;
          const identity = {};
          const text = await readKnowledgeFile(name, bytes, identity);
          source = { text, identity, channel: options.root ? '关联目录' : '本地文件', attachment: { name, digest, extension: path.extname(name).toLowerCase() } };
        } else {
          const cached = entry ?? matchLibrary(store.state, paper);
          if (cached) {
            source = await localSource(store, cached);
            if (original && !cached.source.doi && !canonical(source.text.slice(0, 3600)).toLowerCase().includes(canonical(paper.title).toLowerCase())) {
              throw new Error('本机文献题名与原件不符。');
            }
          } else {
            source = { ...await readOpenPaper(fetch, paper, signal), channel: '在线' };
            if (source.format === 'pdf' && source.bytes) source.attachment = {
              name: clean(paper.title, 160) + '.pdf', extension: '.pdf', digest: store.putBlob(source.bytes),
            };
          }
        }
        signal.throwIfAborted();
        if (!original && (['.bib', '.json', '.csv', '.tsv'].includes(source.attachment.extension) ||
          /^(?:abstract|摘要)\s*[:：]?/i.test(source.text.trim()) && !/\n\s*(?:\d+\.?\s*)?(?:introduction|引言|方法|results)\b/i.test(source.text) ||
          source.attachment.extension === '.pdf' && !/\n第 \d+ 页\n/.test(source.text))) {
          throw new Error('未确认连续正文，题录和摘要不能自动作为证据。');
        }
        validBody = true;
        if (!paper) {
          paper = paperForFile(project(), name, source.text, source.attachment.digest, source.identity);
          if (entry?.source.doi && !project().papers.includes(paper)) paper.doi = entry.source.doi;
          paper = project().papers.find(item => paper.doi && item.doi?.toLowerCase() === paper.doi.toLowerCase()) ?? paper;
          if (options.matchedOnly && !project().papers.includes(paper)) { stats.unmatched++; continue; }
          if (paper.knowledgeId) { if (options.root) stats.duplicate++; continue; }
          if (['暂缓','排除'].includes(paper.status)) { if (options.root) stats.excluded++; continue; }
        }
        const passage = await extractPassage(project(), source.text, semantic, signal, paper.title);
        signal.throwIfAborted();
        if (pendingBytes) store.putBlob(pendingBytes);
        store.project(id, (p, state) => {
          if (!original && !p.papers.some(item => item.id === paper.id)) registerPapers(p, [paper], source.channel + ' · ' + name);
          const row = p.papers.find(item => item.id === paper.id);
          if (source.referencedDois?.length) row.referencedDois = [...new Set([...(row.referencedDois ?? []), ...source.referencedDois])];
          for (const key of ['openAlexId','referencedWorks']) if (source[key]?.length) row[key] = source[key];
          learnPaper(store, p, state, row, source, passage, options.screen !== false);
          Object.assign(p.readLog.at(-1), { truncated: !!source.truncated || source.text.length >= knowledgeTextLimit || source.text.endsWith('[正文已截断]'),
            format: source.format, attempts: source.attempts });
        });
        learned++;
      } catch (error) {
        signal.throwIfAborted();
        if (options.root) {
          stats.failed++;
          if (error.code || error.message?.includes(options.root)) error = new Error('目录文件未能读取，请检查权限、大小与路径。');
        }
        store.project(id, p => {
          const row = p.papers.find(item => item.id === paper?.id);
          if (row) {
            recordFailure(p, row, error, source?.channel ?? (original ? '在线' : '本地文件'), validBody);
            // One delayed pass for temporary index/network failures only.
            const cause = [error.name, error.message, ...(error.attempts ?? [])].join(' ');
            if (original && !source && options.fresh && !/429|限流/.test(cause) &&
                /timeout|timed out|连接中断|HTTP (202|5\d\d)/i.test(cause)) retry.push(row.id);
          }
          else (p.readLog ??= []).push({ at: now(), name, sourceKey, channel: entry ? '知识库' : options.root ? '关联目录' : '本地文件',
            read: validBody, learned: false, error: clean(error.message, 260) });
        });
      } finally {
        done++;
        progress?.('topic', '正文核验 ' + done + '/' + jobs.length + ' · 新增 ' + learned + ' 张卡');
      }
    }
  }
  // Avoid competing local matches and bound concurrent connections. All writes are atomic.
  const workers = Array.from({ length: options.library || options.files ? 1 : Math.min(3, jobs.length) }, worker);
  const results = await Promise.allSettled(workers);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  if (retry.length) {
    progress?.('topic', '重试 ' + retry.length + ' 篇暂时不可用的文献');
    await delay(1500, undefined, { signal });
    const more = await readBatch(store, id, { retry, screen: options.screen }, { fetch, semantic, progress }, signal);
    learned += more.learned;
  }
  if (!options.root || learned || stats.failed) store.project(id, p => addEvent(p,'批量阅读完成', '检查 ' + done + ' 项 · 新增 ' + learned + ' 张证据卡', 'topic'));
  return { total: done, learned };
}

export async function checkClaims(store, id, signal) {
  const project = store.state.projects.find(p => p.id === id);
  if (project.claimTeams?.some(run => run.basis === basis(project,'topic') && run.status === 'completed')) return;
  const plan = createClaimPlan(project, store.state, { proposition: project.hypothesis, scope: project.scope,
    knowledgeIds: usableEvidence(project).map(card => card.knowledgeId).filter(Boolean) });
  await runClaimPlan(plan, { provider: 'local', config: store.state.settings, signal, commit: run => store.project(id, p => {
    const teams = p.claimTeams ??= [];
    if (teams[0]?.id === run.id) teams[0] = run;
    else teams.unshift(run);
  }) });
}

export function verifySources(store, project, cards = usableEvidence(project)) {
  for (const ev of cards.filter(e => e.auto)) {
    const entry = store.state.knowledge?.find(item => item.id === ev.knowledgeId);
    const text = store.getBlob(ev.digest).toString('utf8');
    if (!entry || entry.archived || entry.source?.digest !== ev.attachment?.digest ||
      !matchesLocation(text, ev) || !matchesLocation(entry.text, ev) ||
      !project.papers.some(row => row.id === ev.paperId && row.knowledgeId === entry.id)) {
      throw new Error('引用回查失败，请核对知识库原件和条目。' + ev.title);
    }
    store.getBlob(ev.attachment.digest);
  }
  return cards;
}

export async function auditStage(store, id, stage, semantic, signal) {
  const p = store.state.projects.find(item => item.id === id);
  const selected = selectedArtifact(p, stage);
  const results = [];
  const verify = (ok, text) => {
    if (!ok) throw new Error('自动核验未通过 · ' + text);
    results.push(text);
  };
  verify(selected?.checksum === hash(JSON.stringify(selected?.body)), '产物哈希');
  verify(selected.inputs.every(ref => selectedArtifact(p, ref.stage)?.checksum === ref.checksum), '上游版本');
  if (stage === 'topic') {
    verify(verifySources(store, p).length > 0, '原文与知识条目');
    const team = p.claimTeams?.find(run => run.basis === basis(p, 'topic'));
    verify(team?.status === 'completed' && team.deliveries.every(packet => packet.state === 'done'), '协作回执');
  }
  if (stage === 'method') {
    verify(p.protocol && p.methods.length && p.datasets.length && p.datasets.every(item => store.getBlob(item.digest).length), '方案与数据');
    if (p.trainStudy) {
      const dataset = p.datasets.find(d => d.id === p.trainStudy.dataId);
      verify(validateTrainRerun(store, dataset, p.trainStudy.summary), '移动荷载复算');
    }
  }
  if (stage === 'figure') {
    const d = p.datasets.find(d => d.id === p.plot.dataId);
    const fig = computeFigure(store.getBlob(d.digest).toString('utf8'), d, p.plot);
    verify(fig.dataHash === selected.body.figure.dataHash && fig.max === selected.body.figure.max &&
      JSON.stringify(fig.points) === JSON.stringify(selected.body.figure.points), 'CSV 配对与图点');
  }
  if (stage === 'writing') {
    const ids = new Set(p.draft?.sections.flatMap(s => s.refs));
    verify(verifySources(store, p).some(c => ids.has(c.id)), '引文进入稿件');
    if (p.trainStudy && p.plot.dataId === p.trainStudy.dataId && p.plot.y === 'DAF' && !p.plot.comparison) {
      verify(p.draft.sections.find(s => s.key === 'results')?.text.includes(p.trainStudy.summary), '仿真结果版本');
    }
  }
  if (stage === 'review') verify(selected.body.issues.length === inspectResearchDraft(p).length, '重检内审提示');
  if (stage === 'archive') verify(activeReviewDecision(p)?.approved && activeEvidenceDecision(p) && !p.draft.stale, '筛选、稿件和内审版本');
  const text = selected.body.summary + '\n' + (selected.body.draft?.sections.map(s => s.text).join('\n') ?? '');
  const key = hash(text);
  const scores = semantic && await semantic(p.question, [{ key, text }]).catch(() => null);
  signal.throwIfAborted();
  store.project(id, live => {
    (live.audits ??= {})[stage] = { at: now(), artifactId: selected.id, checks: results,
      similarity: scores?.has(key) ? Number(scores.get(key).toFixed(4)) : null };
  });
}

export function archiveCandidate(p, state) {
  const review = selectedArtifact(p,'review');
  if (!p.machineArchive || !activeEvidenceDecision(p)?.auto || !review || activeReviewDecision(p) ||
      p.comments.some(c => !c.response) || inspectResearchDraft(p).length ||
      ['topic','method','figure','writing','review'].some(stage => p.audits?.[stage]?.artifactId !== p.selected[stage])) return;
  const decision = recordReviewDecision(p, { decision: 'approve', checked: 'on', reviewId: review.id,
    reason: '仅归档本地候选。已回查原文、知识条目、输入与图件，规则内审无待办。机器核验不代表学术审定、投稿或工程许可。' });
  decision.auto = true;
  decision.actor = '自动核验';
  saveKnowledge(state, { title: '候选内审 · ' + p.name, text: decision.reason, citation: decision.draftId },
    { kind:'decision', key:decision.id, projectId:p.id, stage:'review' });
  addEvent(p, '自动核验通过', decision.reason, 'review');
}
