import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { addEvent, clean, hash, newId, now, stageIndex } from './domain.mjs';
import { knowledgeFormats, readKnowledgeFile } from './knowledge.mjs';
import { dataRows } from './sources.mjs';

export const libraryFormats = [...knowledgeFormats, 'docx', 'pptx', 'png', 'jpg', 'jpeg', 'svg', 'py', 'html'];
const byteLimit = 40 * 1024 * 1024;
const extension = file => path.extname(file).slice(1).toLowerCase();

function readLocal(file) {
  if (!file || !fs.existsSync(file)) throw new Error('原件已移动。请重新关联相同版本的文件。');
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > byteLimit) throw new Error('请选择 40 MiB 以内的普通文件。');
  const bytes = fs.readFileSync(file);
  if (bytes.length !== stat.size) throw new Error('文件仍在写入，请稍后重新选择。');
  return bytes;
}

function assetById(p, id) {
  const asset = p.assets?.find(item => item.id === id);
  if (!asset) throw new Error('当前项目没有该文件。');
  return asset;
}

// Native dialogs supply the path. Paths never live inside the project, its archive,
// the renderer projection, prompts or the remote board.
export function addFiles(store, projectId, files, form = {}) {
  const inputs = files.map(file => {
    const ext = extension(file);
    if (!libraryFormats.includes(ext)) throw new Error('不支持这种成果格式。');
    const bytes = readLocal(file);
    const digest = hash(bytes);
    if (form.exported && form.digests?.[path.basename(file)] !== digest) {
      throw new Error('导出件已修改，未登记到成果库。');
    }
    const copy = form.copy === 'on';
    if (copy) store.putBlob(bytes);
    return { file, name: path.basename(file), ext, digest, bytes: bytes.length, copy };
  });
  return store.project(projectId, (p, state) => {
    const assets = p.assets ??= [];
    const paths = state.assetPaths ??= {};
    const stage = stageIndex(form.stage) >= 0 ? form.stage : 'archive';
    const result = [];
    for (const {file, ...item} of inputs) {
      const existing = assets.find(x => x.digest === item.digest && x.name === item.name &&
        x.stage === stage && (item.copy ? x.copy : paths[x.id] === file));
      if (existing) { result.push(existing.id); continue; }
      const id = newId('file');
      if (!item.copy) paths[id] = file;
      assets.push({ ...item, id, stage, at: now(), claim: clean(form.claim, 600),
        sourceId: p.selected[stage] || '', exported: !!form.exported });
      result.push(id);
    }
    addEvent(p, form.exported ? '登记导出成果' : '登记项目文件', inputs.length + ' 份 · ' +
      (form.copy === 'on' ? '项目副本' : '原地索引'), stage);
    return result;
  });
}

export function indexExport(store, projectId, dir, review) {
  const digests = review ? Object.fromEntries(Object.entries(review).map(([k,v]) => [k, hash(v)])) :
    Object.fromEntries(JSON.parse(readLocal(path.join(dir, 'manifest.json'))).files.map(f => [f.path,f.sha256]));
  const files = Object.keys(digests).filter(name => /^[\p{L}\p{N}_.-]+$/u.test(name) &&
    libraryFormats.includes(extension(name)) && name !== '研究记录.json').map(name => path.join(dir, name));
  return addFiles(store, projectId, files, { stage: review ? 'writing' : 'archive', exported: true, digests });
}

export function reconnectFile(store, projectId, id, file) {
  const bytes = readLocal(file);
  return store.project(projectId, (p, state) => {
    const asset = assetById(p,id);
    if (asset.copy) throw new Error('项目副本不需要重新关联。');
    if (hash(bytes) !== asset.digest || extension(file) !== asset.ext) {
      throw new Error('格式或 SHA-256 与原件不同。请把新版本单独登记。');
    }
    (state.assetPaths ??= {})[id] = file;
    addEvent(p,'重新关联原件',asset.name,asset.stage,true);
  });
}

export function libraryBytes(store, p, id) {
  const data = p.datasets.find(x => x.id === id);
  if (data) return { name: data.name, bytes: store.getBlob(data.digest) };
  const card = p.evidence.find(x => x.id === id);
  if (card) return card.attachment ? { name: card.attachment.name, bytes: store.getBlob(card.attachment.digest) }
    : { name: '摘录-' + card.id + '.txt', bytes: Buffer.from(card.excerpt || '') };
  const a = assetById(p, id);
  const bytes = a.copy ? store.getBlob(a.digest) : readLocal(store.state.assetPaths?.[id]);
  if (hash(bytes) !== a.digest) throw new Error('原件内容已变更，请重新关联原版本或另行登记新版。');
  return { name: a.name, bytes };
}

export function keepCopy(store, p, id) {
  const asset = assetById(p, id);
  if (asset.copy) return asset.id;
  const {bytes} = libraryBytes(store,p,id);
  const existing = p.assets.find(x => x.copyOf === id);
  if (existing) return existing.id;
  store.putBlob(bytes);
  const copy = { ...asset, id:newId('file'), copy:true, copyOf:id, at:now() };
  p.assets.push(copy);
  addEvent(p, '保存项目副本', asset.name, asset.stage, true);
  return copy.id;
}

export function libraryIndex(p) {
  return [
    ...(p.assets ?? []).map(a => ({ ...a, group: a.exported ? 'export' : 'asset', kind: 'asset' })),
    ...p.datasets.map(d => ({ id:d.id, group:'data', kind:'row', stage:'figure', at:d.at, name:d.name,
      ext:'csv', digest:d.digest, bytes:d.bytes, count:d.count, copy:true, claim:d.description })),
    ...p.evidence.map(c => ({ id:c.id, group:'source', kind:c.attachment?'original':'evidence', stage:'topic',
      name:c.title, ext:c.attachment?extension(c.attachment.name):'txt', at:c.at || c.createdAt,
      digest:c.attachment?.digest || c.digest || hash(c.excerpt || ''), copy:true, bytes:c.attachment?.bytes,
      claim:c.locator })),
    ...p.artifacts.filter(a => a.body.product).map(a => ({
      id:a.id, group:a.body.figure?'figure':'product', kind:'artifact', stage:a.stage, at:a.at,
      name:a.body.title, ext:a.body.figure?'plot':a.body.draft?'draft':'note', digest:a.checksum,
      sourceId:a.id, claim:a.body.summary, selected:p.selected[a.stage]===a.id,
    })),
  ].sort((a,b) => (b.at ?? '').localeCompare(a.at ?? ''));
}

function xmlText(xml) {
  // Office preview is plain text only. Ignore images, external references, fields and scripts.
  const entities = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'" };
  const paragraphs = xml.split(/<\/(?:a|w):p>/);
  return paragraphs.map(paragraph => Array.from(paragraph.matchAll(/<(?:[wam]):t(?:\s[^>]*)?>([^<]*)<\/(?:[wam]):t>/g),
    m => m[1].replace(/&(amp|lt|gt|quot|apos);/g, (_, key) => entities[key])).join('')).filter(Boolean).join('\n');
}

async function officeText(bytes, ext) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter(k => ext === 'docx' ? k === 'word/document.xml' :
    /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a,b) => a.localeCompare(b,'en',{numeric:true}));
  if (!names.length || names.length > 300) throw new Error('文件缺少正文或页数超过预览范围。');
  const parts = [];
  let available = 8 * 1024 * 1024;
  for (const [i,name] of names.entries()) {
    const xml = await new Promise((resolve, reject) => {
      const chunks = [];
      const stream = zip.file(name).internalStream('uint8array');
      stream.on('data', chunk => {
        available -= chunk.length;
        if (available < 0) {
          stream.pause();
          reject(new Error('文稿解压后超过 8 MiB，请使用原应用查看。'));
        } else chunks.push(chunk);
      }).on('error', reject).on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))).resume();
    });
    parts.push((ext === 'pptx' ? '第 ' + (i + 1) + ' 页\n' : '') + xmlText(xml));
  }
  return parts.join('\n\n').slice(0, 120000);
}

export async function previewLibrary(store,p,form) {
  const { id } = form;
  if (p.datasets.some(x => x.id === id)) return { table:dataRows(store,p,id,form.from,form.limit) };
  const { name, bytes } = libraryBytes(store,p,id);
  const ext = extension(name);
  const info = { name, bytes:bytes.length, digest:hash(bytes) };
  if (['png','jpg','jpeg','svg'].includes(ext)) {
    const type = ext === 'svg' ? 'svg+xml' : ext === 'png' ? 'png' : 'jpeg';
    return { ...info, image:'data:image/' + type + ';base64,' + bytes.toString('base64') };
  }
  const text = ['pptx','docx'].includes(ext) ? await officeText(bytes,ext) :
    knowledgeFormats.includes(ext) ? await readKnowledgeFile(name,bytes) : bytes.toString('utf8').slice(0,120000);
  return { ...info, text };
}
