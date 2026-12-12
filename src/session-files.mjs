import path from 'node:path';
import { basis, hash, parseCsv } from './domain.mjs';
import { writeAtomic } from './store.mjs';
import { sourceNames } from './flow.mjs';
import { knowledgeFormats, readKnowledgeFile } from './knowledge.mjs';

const previewLimit = 16000;
const validDigest = digest => typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest);

// The original name is a suggestion for the native save dialog, never a path.
function displayName(name, extension) {
  const leaf = path.win32.basename(String(name ?? ''));
  const stem = leaf.toLowerCase().endsWith(extension) ? leaf.slice(0, -extension.length) : leaf;
  const safe = Array.from(stem.replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_')).slice(0, 72).join('')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return (!safe || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe) ? '附件' : safe) + extension;
}

const upstream = { archive: 'review', review: 'writing', writing: 'figure' };

function linkedFiles(project, artifact) {
  const files = new Map();
  const evidenceIds = new Set();
  function addDataset(id, digest) {
    while (id && validDigest(digest) && !files.has(id)) {
      const data = project.datasets.find(item => item.id === id && item.digest === digest);
      if (!data) break;
      files.set(id, { digest, name: displayName(data.name, '.csv'), extension: '.csv',
        kind: 'csv', label: sourceNames[data.kind], count: data.count });
      const recipe = data.calculation;
      if (recipe?.evidenceId) evidenceIds.add(recipe.evidenceId);
      id = recipe?.inputId;
      digest = recipe?.inputDigest;
    }
  }

  // Follow only the recorded review → manuscript → figure chain. A topic
  // handoff may include many papers that were never cited in the manuscript.
  let current = artifact;
  while (current) {
    const { stage, body } = current;
    for (const section of body.draft?.sections ?? body.sections ?? []) {
      for (const ref of section.refs ?? []) evidenceIds.add(ref);
    }
    // For remote providers evidenceIds is the context sent to the model.
    // Outside the topic stage a context item is not necessarily a citation.
    if (stage === 'topic' || (stage === 'method' && current.provider === 'local')) {
      for (const id of current.evidenceIds ?? []) evidenceIds.add(id);
    }
    if (stage === 'method' && current.provider !== 'local') {
      const methods = body.product && current.basis === basis(project, stage) ? project.methods : body.methods;
      for (const method of methods ?? []) evidenceIds.add(method.source);
    }
    if (stage === 'method' && body.product) {
      // Older method outputs have no per-file snapshot. Only use the current
      // registration list if its original material digest is still valid.
      let refs = body.datasetRefs;
      if (!refs && current.basis === basis(project, 'method')) refs = project.datasets;
      for (const ref of refs ?? []) addDataset(ref.id, ref.digest);
    }
    if (stage === 'figure' && body.figure) {
      addDataset(body.figure.dataId, body.figure.dataHash);
    } else if (stage === 'figure' && body.plot && current.basis === basis(project, stage)) {
      const data = project.datasets.find(d => d.id === body.plot.dataId);
      if (data) addDataset(data.id, data.digest);
    }
    const previous = upstream[stage];
    if (!previous) break;
    const input = current.inputs?.find(item => item.stage === previous);
    if (!input || (body.draft && !evidenceIds.has(input.id))) break;
    current = project.artifacts.find(item => item.stage === previous &&
      item.id === input.id && item.checksum === input.checksum);
  }

  for (const card of project.evidence) {
    const attachment = card.attachment;
    if (!evidenceIds.has(card.id) || !validDigest(attachment?.digest)) continue;
    const extension = String(attachment.extension).toLowerCase();
    if (!extension.startsWith('.') || !knowledgeFormats.includes(extension.slice(1))) continue;
    files.set(card.id, { digest: attachment.digest, kind: 'evidence', label: '证据原件', extension,
      name: displayName(attachment.name, extension), title: card.title });
  }
  return Array.from(files, ([key, file]) => ({
    id: hash(JSON.stringify([project.id, artifact.id, key, file.digest])), ...file,
  }));
}

export function sessionFiles(project, artifact) {
  return linkedFiles(project, artifact).map(({ digest, ...metadata }) => metadata);
}

export function readSessionFile(store, artifactId, fileId) {
  const project = store.active;
  const artifact = project?.artifacts.find(item => item.id === artifactId);
  const file = artifact && linkedFiles(project, artifact).find(item => item.id === fileId);
  if (!file) throw new Error('此附件不属于当前项目的这份成果，或版本已有变化。');
  const { digest, ...metadata } = file;
  try {
    return { ...metadata, bytes: store.getBlob(digest) };
  } catch {
    throw new Error('附件缺失或内容校验失败，请重新导入原件。');
  }
}

export async function previewSessionFile(store, artifactId, fileId) {
  const { bytes, ...metadata } = readSessionFile(store, artifactId, fileId);
  const content = metadata.kind === 'csv' ? bytes.subarray(0, previewLimit * 4 + 4).toString('utf8') :
    await readKnowledgeFile(metadata.name, bytes);
  const text = content.slice(0, previewLimit).replace(/[\uD800-\uDBFF]$/, '');
  const result = { ...metadata, text, size: bytes.length, truncated: text.length < content.length };
  if (metadata.kind === 'csv') {
    // The final row of a bounded sample can be incomplete, including quoted line breaks.
    const sample = bytes.length <= previewLimit ? content : text.slice(0, Math.max(0, text.lastIndexOf('\n')));
    try {
      const { columns, rows } = parseCsv(sample);
      result.table = { columns, rows: rows.slice(0, 12) };
    } catch {
      // The escaped text preview is still available for an unusually long first record.
    }
  }
  return result;
}

export async function saveSessionFile(store, artifactId, fileId, chooseFile) {
  const { bytes, ...metadata } = readSessionFile(store, artifactId, fileId);
  const target = await chooseFile(metadata);
  if (!target) return false;
  writeAtomic(target, bytes);
  return true;
}
