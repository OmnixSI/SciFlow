import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeAtomic } from './store.mjs';

const modelDir = fileURLToPath(new URL('../resources/research-model/', import.meta.url));
const model = path.join(modelDir, 'model.onnx');
const vocabulary = path.join(modelDir, 'vocab.txt');
const modelVersion = 'bge-small-zh-v1.5-75c43b0';

export function semanticAvailable() {
  return fs.existsSync(model) && fs.existsSync(vocabulary);
}

function tokenIds(vocab, input) {
  const tokens = input.normalize('NFKC').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
    .match(/\p{Script=Han}|[a-z0-9]+|[^\s]/gu) ?? [];
  const ids = [vocab.get('[CLS]')];
  const unknown = vocab.get('[UNK]');
  for (const word of tokens) {
    const parts = [];
    if (word.length < 101) {
      let index = 0;
      while (index < word.length) {
        let end = word.length;
        while (end > index && !vocab.has((index ? '##' : '') + word.slice(index, end))) end--;
        if (end === index) break;
        parts.push(vocab.get((index ? '##' : '') + word.slice(index, end)));
        index = end;
      }
      if (index !== word.length) parts.length = 0;
    }
    ids.push(...(parts.length ? parts : [unknown]));
    if (ids.length >= 159) break;
  }
  ids.length = Math.min(ids.length, 159);
  ids.push(vocab.get('[SEP]'));
  return ids;
}

let runtime;
async function loadModel() {
  const { env, InferenceSession, Tensor } = await import('onnxruntime-web');
  env.wasm.numThreads = 1;
  const session = await InferenceSession.create(fs.readFileSync(model), { executionProviders: ['wasm'] });
  const vocab = new Map(fs.readFileSync(vocabulary, 'utf8').trimEnd().split(/\r?\n/).map((part, id) => [part, id]));
  return { session, vocab, Tensor };
}

async function embed(text) {
  runtime ??= loadModel().catch(error => { runtime = undefined; throw error; });
  const { session, vocab, Tensor } = await runtime;
  const ids = tokenIds(vocab, text);
  const shape = [1, ids.length];
  const tensors = {
    input_ids: new Tensor('int64', BigInt64Array.from(ids, BigInt), shape),
    attention_mask: new Tensor('int64', new BigInt64Array(ids.length).fill(1n), shape),
    token_type_ids: new Tensor('int64', new BigInt64Array(ids.length), shape),
  };
  const inputs = Object.fromEntries(session.inputNames.map(name => [name, tensors[name]]));
  const result = await session.run(inputs);
  const hidden = result.last_hidden_state ?? result[session.outputNames[0]];
  const values = Array.from(hidden.data.slice(0, hidden.dims.at(-1)));
  const norm = Math.hypot(...values);
  if (!norm) throw new Error('本地语义模型未返回有效向量。');
  return values.map(value => value / norm);
}

export function makeSemanticSearch(root) {
  const file = path.join(root, 'knowledge-vectors.json');
  let cache;
  return async (question, items) => {
    if (!semanticAvailable()) return null;
    try {
      if (!cache) {
        const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
        cache = new Map(saved?.model === modelVersion ? Object.entries(saved.vectors) : []);
      }
    } catch { cache = new Map(); }
    const needle = await embed('为这个句子生成表示以用于检索相关文章：' + question);
    const scores = new Map();
    for (const item of items) {
      const values = cache.get(item.key) ?? await embed(item.text);
      cache.delete(item.key);
      cache.set(item.key, values);
      scores.set(item.key, values.reduce((sum, value, index) => sum + value * needle[index], 0));
    }
    while (cache.size > 1000) cache.delete(cache.keys().next().value);
    writeAtomic(file, JSON.stringify({ model: modelVersion, vectors: Object.fromEntries(cache) }));
    return scores;
  };
}
