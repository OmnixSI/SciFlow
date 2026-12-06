import { build } from 'esbuild';

await build({
  entryPoints: ['ui/app.mjs'],
  outfile: 'ui/bundle.mjs',
  target: 'es2022',
  platform: 'browser',
  format: 'esm',
  bundle: true,
  minify: true,
  legalComments: 'external',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
});
