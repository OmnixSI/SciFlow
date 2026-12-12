import { build } from 'esbuild';
import JSZip from 'jszip';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paperWord } from '../src/paper-word.mjs';
import { paperSlides } from '../src/paper-slides.mjs';
import { publishReview } from '../src/paper-export.mjs';
import { bridgeCharts } from './bridge-charts.mjs';
import { bridgeManuscript } from './bridge-manuscript.mjs';
import { bridgeTalk } from './bridge-talk.mjs';
import { computeStudy, studyFiles } from './bridge-reproduce.mjs';

// The standalone HTML includes explore.toString(). Freeze the browser function
// before the bundler rewrites local names, quoting and whitespace.
const preserveExplorer = {
  name: 'preserve-explorer',
  setup(builder) {
    builder.onLoad({ filter: /[/\\]bridge-explorer\.mjs$/ }, ({ path }) => {
      const source = readFileSync(path, 'utf8');
      const runtime = source.match(/^function explore\([\s\S]*?^\}/m)?.[0];
      if (!runtime || !source.includes('explore.toString()')) throw new Error('请检查交互图的脚本入口。');
      return { contents: source.replace('explore.toString()', () => JSON.stringify(runtime)), loader: 'js' };
    });
  },
};

// The computation handed to the reader runs offline, with no npm install or Electron runtime.
export async function portableRunner() {
  const { outputFiles } = await build({
    stdin: { contents: "import { reproduce } from './bridge-reproduce.mjs'; reproduce(process.argv[2]);",
      resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    format: 'esm', charset: 'utf8', bundle: true, platform: 'node', target: 'node24', write: false,
    define: { 'import.meta.main': 'false' }, plugins: [preserveExplorer],
  });
  return Buffer.from(outputFiles[0].contents);
}

export async function studyReport(study) {
  const { matrix, branches, checks } = study;
  const paper = bridgeManuscript(matrix, branches, checks, bridgeCharts(matrix, checks));
  const files = {
    '简支梁动力系数-审阅稿.docx': await paperWord(paper),
    '简支梁动力系数-答辩.pptx': await paperSlides(bridgeTalk(paper)),
    '阅读与复算.md': readFileSync(new URL('../docs/bridge-reproduction.md', import.meta.url)),
    'bridge-sources.json': JSON.stringify(paper.sources, null, 2) + '\n',
    ...studyFiles(study),
    'reproduce.mjs': await portableRunner(),
  };
  paper.figures.forEach(({ id, svg }, index) => { files['Fig' + (index + 1) + '-' + id + '.svg'] = svg; });
  return files;
}

export async function exportStudy(directory) {
  mkdirSync(directory, { recursive: true });
  const files = await studyReport(computeStudy());
  const target = publishReview(directory, files);
  const zip = new JSZip();
  for (const name of [...Object.keys(files), 'SHA256SUMS.txt']) zip.file(name, readFileSync(join(target, name)));
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  writeFileSync(target + '.zip', bytes, { flag: 'wx' });
  return target;
}

if (import.meta.main) {
  console.log('正在复算 84 组车桥参数、细化峰区并执行独立积分。');
  console.log(await exportStudy(resolve(process.argv[2] || 'dist')));
}
