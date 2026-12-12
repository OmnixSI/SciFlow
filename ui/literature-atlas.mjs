import { stages, sectionNames } from '../src/flow.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const action = (name, id, label) => `<button type="button" class="btn text" data-do="${name}" data-id="${escape(id)}">${escape(label)}</button>`;
const doi = value => String(value ?? '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase();
const work = value => String(value ?? '').trim().replace(/^https?:\/\/openalex\.org\//i, '').toUpperCase();
const year = paper => /^\d{4}$/.test(paper.year) ? Number(paper.year) : null;
const ordinal = i => String(i + 1).padStart(2, '0');
const current = (p, stage) => p.artifacts?.find(item => item.id === p.selected?.[stage] && item.stage === stage);
const draftSections = p => p.draft?.stale ? [] : p.draft?.sections ?? [];

function paperNodes(p) {
  const nodes = p.papers.map(paper => ({ paper, cards: [] }));
  const ids = new Map(nodes.map(node => [node.paper.id, node]));
  const dois = new Map(nodes.filter(n => doi(n.paper.doi)).map(n => [doi(n.paper.doi), n]));
  const unlinked = new Map();
  for (const card of p.evidence) {
    // A stale paper ID must never silently relink by title or by another paper's DOI.
    let node = card.paperId ? ids.get(card.paperId) : dois.get(doi(card.doi));
    if (!node) {
      const key = card.paperId || doi(card.doi) || card.knowledgeId || card.id;
      if (!unlinked.has(key)) {
        node = { paper: { title: card.title, year: card.year, doi: card.doi, url: card.url }, cards: [] };
        unlinked.set(key, node);
        nodes.push(node);
      } else node = unlinked.get(key);
    }
    node.cards.push(card);
  }
  return nodes.sort((a, b) => (year(a.paper) ?? Infinity) - (year(b.paper) ?? Infinity));
}

function citationEdges(nodes) {
  const dois = new Map(), works = new Map(), edges = [];
  nodes.forEach(({ paper }, i) => {
    if (doi(paper.doi)) dois.set(doi(paper.doi), i);
    if (work(paper.openAlexId)) works.set(work(paper.openAlexId), i);
  });
  nodes.forEach(({ paper }, from) => {
    const targets = new Set([
      ...(paper.referencedDois ?? paper.referenceDois ?? []).map(id => dois.get(doi(id))),
      ...(paper.referencedWorks ?? []).map(id => works.get(work(id))),
    ]);
    for (const to of targets) if (to != null && from !== to) edges.push({ from, to });
  });
  return edges;
}

function indexTerms(cards) {
  const terms = new Set();
  for (const card of cards) {
    for (const tag of card.tags ?? []) if (String(tag).trim()) terms.add(String(tag).trim());
    if (!card.tags?.length && card.relation) terms.add('用途 · ' + card.relation);
  }
  return terms;
}

function strands(nodes) {
  const lines = new Map();
  nodes.forEach((node, i) => {
    for (const label of indexTerms(node.cards)) {
      if (!lines.has(label)) lines.set(label, { label, members: [] });
      lines.get(label).members.push(i);
    }
  });
  return [...lines.values()].sort((a, b) => b.members.length - a.members.length);
}

function citationArcs(edges, count) {
  if (!edges.length) return '';
  const arcs = edges.map(({ from, to }) => {
    const start = from * 100 + 50, end = to * 100 + 50;
    const top = 30 - 27 * Math.sqrt(Math.abs(from - to) / count);
    return `<g data-edge="p${from} p${to}">
      <path d="M${start} 42 Q${start} ${top} ${(start + end) / 2} ${top} T${end} 42" />
      <polygon points="${end - 4},36 ${end + 4},36 ${end},43" /></g>`;
  }).join('');
  return `<svg class="atlas-arcs" aria-hidden="true" viewBox="0 0 ${count * 100} 46" preserveAspectRatio="none">${arcs}</svg>`;
}

function timeGraph(nodes, lines, edges) {
  const visible = lines.slice(0, 5);
  const labels = visible.map(({ label, members }, k) =>
    `<button type="button" class="atlas-line hue-${k}" data-strand="${k}" aria-pressed="false" title="${escape(label)} · ${members.length} 篇">
      <i></i><span>${escape(label)}</span><b>${members.length}</b></button>`).join('');
  const columns = nodes.map(({ paper, cards }, i) => {
    const name = paper.authors?.[0]?.split(/\s+/).at(-1) || paper.title;
    const cells = visible.map(({ members }, k) => {
      const active = members.includes(i);
      const before = members[0] < i && i <= members.at(-1);
      const after = members[0] <= i && i < members.at(-1);
      return `<span data-lane="t${k}" class="atlas-cell hue-${k}${before ? ' before' : ''}${after ? ' after' : ''}">${active ? '<i></i>' : ''}</span>`;
    }).join('');
    return `<button type="button" data-paper="${i}" class="atlas-column" aria-pressed="false"
      title="${escape(paper.title)}" aria-label="P${ordinal(i)} · ${year(paper) ?? '年份待查'} · ${escape(paper.title)} · ${cards.length} 张证据">
      <span class="atlas-year">${year(paper) ?? '年份待查'}</span><span class="atlas-author">P${ordinal(i)} · ${escape(name)}</span>
      <span class="atlas-station${cards.length ? ' has-cards' : ''}"><i></i></span>${cells}</button>`;
  }).join('');
  return `<div class="atlas-scroll" tabindex="0" role="region" aria-label="按发表年份排列的文献图谱">
    <div class="atlas-key"><strong>发表年份</strong><span>文献编号</span><div>时间轴 →</div>${labels}</div>
    <div class="atlas-columns">${columns}${citationArcs(edges, nodes.length)}</div>
  </div>
  <div class="atlas-legend"><span><i></i>有证据卡</span><span><i></i>暂无证据卡</span>
    ${visible.length ? '<span><b></b>共享标签或用途</span>' : ''}
    ${edges.length ? '<span>↷ 参考文献指向被引篇目 · ' + edges.length + ' 条</span>' : '<span>暂无可核对的篇间引文</span>'}
    <span>按发表顺序等距排列，缺年项列在末尾</span></div>`;
}

function relatedPapers(edges, i) {
  return edges.flatMap(({ from, to }) => {
    if (from !== i && to !== i) return [];
    const target = from === i ? to : from;
    return [`<button type="button" class="btn text" data-paper="${target}">${from === i ? '引用 P' + ordinal(target) : '被 P' + ordinal(target) + ' 引用'}</button>`];
  }).join('');
}

function evidenceLine(p, card, lines) {
  const sections = draftSections(p).filter(section => section.refs.includes(card.id));
  const inputs = stages.filter(stage => current(p, stage.id)?.evidenceIds?.includes(card.id));
  const terms = indexTerms([card]);
  const indexes = lines.flatMap(({ label }, k) => terms.has(label) ? [k] : []);
  const excerpt = String(card.excerpt || '').replace(/\s+/g, ' ');
  return `<div class="atlas-evidence" data-terms="${indexes.join(' ')}">
      <div class="atlas-proof"><span class="tag">${escape(card.relation)}</span>
        ${action('readEvidence', card.id, card.locator || '查看摘录')}
        ${card.auto ? '<span class="detail">' + escape(card.extraction || '自动提取') + '</span>' : ''}
        ${indexes.map(k => `<button type="button" class="btn text" data-strand="${k}">${escape(lines[k].label)}</button>`).join('')}
      </div>
      <p>${escape(excerpt.slice(0, 240))}${excerpt.length > 240 ? '…' : ''}</p>
      <div class="atlas-uses">
        ${inputs.length ? '<span>阶段输入 · ' + inputs.map(s => s.short).join('、') + '</span>' : ''}
        ${sections.length ? action('navigate', 'writing', '已引用 → ' + sections.map(s => sectionNames[s.key] || s.key).join('、')) :
          p.draft?.stale ? '旧稿待复核' : '尚未入稿'}
      </div></div>`;
}

function sourceEntry(p, { paper, cards }, i, lines, edges) {
  const knowledge = [...new Set([paper.knowledgeId, ...cards.map(item => item.knowledgeId)].filter(Boolean))];
  const references = relatedPapers(edges, i);
  const description = [year(paper), paper.venue, paper.status, paper.readStatus, paper.doi].filter(Boolean);
  const source = paper.fullTextUrl || paper.url;
  return `<article data-entry="${i}" class="atlas-entry">
    <div class="atlas-number">P${ordinal(i)}</div><div>
      <h3>${escape(paper.title)}</h3>
      <div class="atlas-meta">${escape(description.join(' · '))}
        ${/^https?:\/\//i.test(source) ? action('openUrl', source, '访问来源 ↗') : ''}
        ${knowledge.map((id, k) => action('knowledgeDetail', id, knowledge.length > 1 ? '知识条目 ' + (k + 1) : '知识条目')).join('')}
        ${references}</div>
      ${cards.map(card => evidenceLine(p, card, lines)).join('') || '<p class="detail">' + escape(paper.readError || '暂无可定位的原文摘录。') + '</p>'}
    </div></article>`;
}

export function literatureAtlas(p) {
  const nodes = paperNodes(p);
  if (!nodes.length) return '';
  const lines = strands(nodes), edges = citationEdges(nodes);
  const cited = new Set(draftSections(p).flatMap(s => s.refs));
  const count = p.evidence.filter(card => cited.has(card.id)).length;
  return `<section class="card sf-atlas" aria-label="文献时间图谱">
    <div class="card-title"><h2>文献时间图谱</h2><span class="detail">${nodes.length} 篇来源 · ${p.evidence.length} 张证据 · ${count} 张已入稿</span></div>
    <p class="detail atlas-help">点击年份追踪引文${lines.length ? '，点击左侧标签对读相关摘录' : ''}。${lines.length > 5 ? '图中显示覆盖篇数最多的 5 个标签，全部标签见知识索引。' : ''}</p>
    ${timeGraph(nodes, lines, edges)}
    <div class="atlas-filter"><h3>知识索引</h3><span class="detail" aria-live="polite">${nodes.length} 篇</span>
      <select aria-label="按知识标签或文献筛选" data-atlas-filter>
        <option value="">全部来源</option>
        ${lines.length ? '<optgroup label="按知识标签">' + lines.map(({ label }, i) => `<option value="t${i}">${escape(label)}</option>`).join('') + '</optgroup>' : ''}
        <optgroup label="按文献">${nodes.map(({ paper }, i) => `<option value="p${i}">P${ordinal(i)} · ${escape(paper.title.slice(0, 70))}</option>`).join('')}</optgroup>
      </select>
      <button type="button" data-atlas-clear class="btn text">重置</button>
    </div>
    <div class="atlas-index" role="region" tabindex="0" aria-label="知识索引及引用去向">
      ${nodes.map((node, i) => sourceEntry(p, node, i, lines, edges)).join('')}
    </div>
  </section>`;
}

function filterIndex(root, value) {
  root.querySelector('[data-atlas-filter]').value = value;
  const topic = value.startsWith('t') ? value.slice(1) : '';
  let count = 0;
  for (const entry of root.querySelectorAll('[data-entry]')) {
    const cards = entry.querySelectorAll('[data-terms]');
    for (const card of cards) card.hidden = !!topic && !card.dataset.terms.split(' ').includes(topic);
    entry.hidden = topic ? ![...cards].some(card => !card.hidden) : !!value && value !== 'p' + entry.dataset.entry;
    if (!entry.hidden) count++;
  }
  root.querySelector('.atlas-index').scrollTop = 0;
  root.querySelector('.atlas-filter span').textContent = count + ' 篇';
  for (const edge of root.querySelectorAll('[data-edge]')) {
    edge.classList.toggle('atlas-dim', value.startsWith('p') && !edge.dataset.edge.split(' ').includes(value));
  }
  for (const cell of root.querySelectorAll('[data-lane]')) {
    cell.classList.toggle('atlas-dim', !!topic && Number(topic) < 5 && cell.dataset.lane !== value);
  }
  for (const item of root.querySelectorAll('[aria-pressed]')) {
    const key = item.dataset.paper != null ? 'p' + item.dataset.paper : 't' + item.dataset.strand;
    item.setAttribute('aria-pressed', String(key === value));
    if (key === value && item.dataset.paper != null) item.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', event => {
    const control = event.target.closest('[data-paper], [data-strand], [data-atlas-clear]');
    const root = control?.closest('.sf-atlas');
    if (!root) return;
    const { paper, strand } = control.dataset;
    const value = paper != null ? 'p' + paper : strand != null ? 't' + strand : '';
    filterIndex(root, control.getAttribute('aria-pressed') === 'true' ? '' : value);
  });
  document.addEventListener('change', event => {
    if (event.target.matches('.sf-atlas [data-atlas-filter]')) filterIndex(event.target.closest('.sf-atlas'), event.target.value);
  });
}

export function researchJourney(p, job, waits = {}) {
  const figure = current(p, 'figure')?.body.figure;
  const issues = current(p, 'review')?.body.issues;
  const refs = new Set(draftSections(p).flatMap(section => section.refs));
  const metrics = {
    topic: `${p.papers.length} 篇 · ${p.evidence.length} 张证据`,
    method: `${p.methods.length} 种方法 · ${p.datasets.length} 份数据`,
    figure: figure ? `${figure.count} 点 · ${figure.y}` : p.plot ? p.plot.x + ' × ' + p.plot.y : '待选择坐标',
    writing: p.draft?.stale ? '旧稿待复核' : p.draft ? `${draftSections(p).length} 节 · 引用 ${p.evidence.filter(c => refs.has(c.id)).length} 张` : '待生成稿件',
    review: issues ? `${issues.length} 项提示 · ${p.comments.filter(c => !c.response).length} 条待复` : '待检查稿件',
    archive: p.submission?.status || '本地候选',
  };
  const adopted = stages.map(stage => current(p, stage.id));
  const next = stages[adopted.findIndex(a => !a)];
  const steps = stages.map((stage, i) => {
    const done = adopted[i], running = job?.stage === stage.id;
    const linked = done && adopted[i - 1]?.checksum && done.inputs?.some(input =>
      input.id === adopted[i - 1].id && input.checksum === adopted[i - 1].checksum);
    const status = running ? '运行中' : done ? '已采用' : next === stage && waits[stage.id] ? '待补材料' : '未采用';
    return `<button type="button" class="journey-step${linked ? ' linked' : ''}${done ? ' completed' : ''}${next === stage ? ' next' : ''}"
      data-do="navigate" data-id="${stage.id}">
      <span class="journey-stop">${done ? '✓' : ordinal(i)}</span>
      <strong>${stage.short}</strong><span class="detail">${escape(metrics[stage.id])}</span>
      <small>${status}</small></button>`;
  }).join('');
  return `<section class="card sf-journey">
    <div class="card-title"><h2>科研主流程</h2><span class="detail">已采用 ${adopted.filter(Boolean).length} / ${stages.length} · 实线表示相邻版本已交接</span></div>
    <div class="journey-steps">${steps}</div>
    ${next && !job ? `<div class="journey-next">${action('navigate', next.id, next.title + ' →')}<span>${escape(waits[next.id] ?? '查看阶段材料和交接状态。') || '材料已就绪，可自动推进。'}</span></div>` : ''}
  </section>`;
}
