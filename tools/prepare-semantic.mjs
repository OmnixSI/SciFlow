import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const output = fileURLToPath(new URL('../resources/research-model/', import.meta.url));
const base = 'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/';
const assets = [
  ['model.onnx', 'onnx/model_quantized.onnx', '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc'],
  ['vocab.txt', 'vocab.txt', '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c'],
];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
await fs.mkdir(output, { recursive: true });
await Promise.all(assets.map(async ([name, source, expected]) => {
  const file = path.join(output, name);
  if (await fs.readFile(file).then(data => sha(data) === expected, () => false)) return;
  const response = await fetch(base + source + '?download=true', { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error('Could not download the pinned embedding asset ' + name + ' (HTTP ' + response.status + ')');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha(bytes) !== expected) throw new Error('Embedding asset checksum mismatch: ' + name);
  const partial = file + '.download';
  await fs.writeFile(partial, bytes);
  await fs.rename(partial, file);
}));
console.log('Local research embedding model verified.');
