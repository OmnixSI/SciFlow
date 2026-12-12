import { affectedSources } from './revisions.mjs';
import { clean, hash, parseCsv } from './domain.mjs';
import { sectionNames } from './flow.mjs';
import { readKnowledgeFile } from './knowledge.mjs';

function byId(items, id) {
  const item = items?.find(x => x.id === id);
  if (!item) throw new Error('在当前项目中找不到这份材料。');
  return item;
}

export function sourcePage(text, offset) {
  let page = 0, start = 0;
  for (const match of text.matchAll(/^第 (\d+) 页\r?\n/gm)) {
    if (match.index > offset) break;
    page = Number(match[1]);
    start = match.index + match[0].length;
  }
  return { page, start };
}

export function dataRows(store, p, id, from = 1, limit = 30) {
  const d = byId(p.datasets, id);
  const first = Number(from);
  if (!Number.isSafeInteger(first) || first < 1 || first > d.count) throw new Error('请选择有效的原始数据行。');
  const { columns, rows } = parseCsv(store.getBlob(d.digest).toString('utf8'));
  if (d.count !== rows.length || JSON.stringify(d.columns) !== JSON.stringify(columns)) throw new Error('数据登记与原件不一致。');
  return { name: d.name, count: d.count, id: d.id, digest: d.digest, columns, from: first,
    rows: rows.slice(first - 1, first - 1 + Math.min(100, Math.max(1, Number(limit) || 30))) };
}

// Every input is an identifier within the active project. The renderer never supplies
// original text, a path, a digest or a purported paper citation for an anchor.
function locate(p, ref) {
  const kind = ref?.kind, id = ref?.id;
  if (!id || typeof id !== 'string') throw new Error('请选择项目中的材料。');
  const key = { kind, id };
  switch (kind) {
    case 'request':
    case 'response': {
      const a = byId(p.artifacts, id);
      const session = byId(p.sessions, a.sessionId);
      const msg = session.messages.find(x => x.artifactId === a.id);
      return { ref: key, title: session.name, locator: (kind === 'request' ? '本人提问' : '会话回答') + ' · ' + a.id,
        text: kind === 'request' ? msg?.request : msg?.response, stage: a.stage };
    }
    case 'evidence':
    case 'original': {
      const c = byId(p.evidence, id);
      const digest = c.attachment?.digest || c.digest || '';
      if (kind === 'original' && !digest) throw new Error('该卡片还没有原件，请从证据卡保留摘录。');
      return { ref: key, title: c.title, locator: kind === 'original' ? c.attachment?.name || '已归档原件' : c.locator,
        text: kind === 'original' ? '' : c.excerpt, stage: 'topic', digest, doi: c.doi || '', url: c.url || '' };
    }
    case 'row':
    case 'point': {
      const artifact = kind === 'point' ? byId(p.artifacts, id) : null;
      const figure = artifact?.body?.figure;
      if (artifact && !figure) throw new Error('所选记录没有图表。');
      const data = byId(p.datasets, figure?.dataId || id);
      const row = Number(ref.row);
      if (!Number.isSafeInteger(row) || row < 1 || row > data.count) throw new Error('所选数据行超出范围。');
      if (figure && (figure.dataHash !== data.digest || !figure.points.some(point => point.row === row))) {
        throw new Error('找不到此版本图上的点，请选择原始数据行。');
      }
      return { ref: { ...key, row }, stage: 'figure', title: data.name, datasetId: data.id, digest: data.digest,
        locator: (figure ? figure.x + ' × ' + figure.y + ' · ' : '') + '数据第 ' + row + ' 行（不含表头）' };
    }
    case 'branch': {
      const discussion = byId(p.discussions, id);
      const branch = byId(discussion.branches, ref.branchId);
      const msg = byId(branch.messages, ref.messageId);
      return { ref: { ...key, branchId: branch.id, messageId: msg.id },
        title: branch.name, text: msg.text, stage: discussion.stage, locator: '专家分支 · ' + msg.id };
    }
    case 'idea': {
      const research = byId(p.investigations, id);
      const direction = byId([...research.directions,...(research.previousDirections??[]).flat()], ref.directionId);
      return { ref: { ...key, directionId: direction.id }, title: research.question, stage: 'topic',
        text: [direction.title, direction.gap, direction.pilot, direction.falsifier].filter(Boolean).join('\n'),
        locator: '创新讨论 · ' + direction.id };
    }
    case 'paragraph': {
      const d = byId([p.draft, ...p.draftHistory].filter(Boolean), id);
      const part = d.sections.find(item => item.key === ref.section);
      if (!part) throw new Error('找不到该稿件章节。');
      return { ref: { ...key, section: part.key }, title: d.title || p.name, text: part.text,
        locator: sectionNames[part.key] + ' · ' + d.id, stage: 'writing' };
    }
    default: throw new Error('不支持这种原始材料。');
  }
}

export function sourceIdentity(p, ref) {
  const item = locate(p, ref);
  const version = hash(JSON.stringify(item));
  const id = item.datasetId || item.ref.id;
  let nextId;
  const seen = new Set();
  for (let itemId = id; !seen.has(itemId); itemId = nextId) {
    seen.add(itemId);
    const replacement = p.revisions?.find(x => x.previous === itemId);
    if (!replacement) break;
    nextId = replacement.next;
  }
  const excluded = ['original','evidence'].includes(ref.kind) && p.papers.some(x =>
    x.status === '排除' && (x.id === p.evidence.find(c => c.id === id)?.paperId || (item.doi && x.doi === item.doi)));
  const derivedFromPast = !!item.datasetId && !nextId && affectedSources(p).has(id);
  return { ...item, version, nextId, excluded: excluded || derivedFromPast };
}

export async function readSource(store, p, ref, withLayout = false) {
  const source = sourceIdentity(p, ref);
  if (ref.kind === 'original') {
    const c = byId(p.evidence, ref.id);
    const layout = withLayout ? [] : null;
    source.text = await readKnowledgeFile(c.attachment?.name || '原文.txt', store.getBlob(source.digest), null, layout);
    if (layout?.length) Object.defineProperty(source,'layout',{ value:layout });
  }
  if (source.datasetId) {
    const { columns, rows } = dataRows(store, p, source.datasetId, ref.row, 1);
    source.text = columns.map((name,i) => name + ' = ' + rows[0][i]).join('\n');
  }
  if (!clean(source.text)) throw new Error('此处没有可保留的原文。');
  return source;
}
