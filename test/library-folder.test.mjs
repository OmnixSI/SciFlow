import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkedFolderFile, discoverLocalPdfs } from '../src/library-folder.mjs';

function library(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-folder-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'library');
  fs.mkdirSync(root);
  function add(name) {
    const filename = path.resolve(root, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, 'contents must not be returned');
    return filename;
  }
  return { root, add };
}

test('discover local PDFs recursively, without loading hidden entries or returning content', async t => {
  const { root, add } = library(t);
  const files = [add('A.PdF'), add('铁路/文献/test.PDF')];
  add('data.csv');
  add('A.pdf.txt');
  add('.cache/invisible.pdf');
  add('铁路/._sidecar.pdf');
  assert.deepEqual(await discoverLocalPdfs(root), { files, skipped: 4, limited: false });
  for (const file of files) assert.equal(await checkedFolderFile(root, file), file);
});

test('reject invalid roots, filesystem roots, unrelated files, hidden folders and invalid caps', async t => {
  const { root, add } = library(t);
  const other = add('../library-other/paper.pdf');
  for (const invalid of ['', null, '.', path.parse(root).root, other, path.join(root, 'absent')]) {
    await assert.rejects(discoverLocalPdfs(invalid));
  }
  for (const file of [other, add('.hidden/file.pdf'), add('notes.txt'), 'relative.pdf']) {
    await assert.rejects(checkedFolderFile(root, file));
  }
  for (const maxFiles of [0, -1, 2.5, Infinity]) await assert.rejects(discoverLocalPdfs(root, { maxFiles }), RangeError);
});

test('cap, cancellation and a subsequent rescan leave no directory handle open', async t => {
  const { root, add } = library(t);
  const files = [add('a.pdf'), add('nested/b.pdf')];
  assert.deepEqual(await discoverLocalPdfs(root, { maxFiles: 2 }), { files, skipped: 0, limited: false });
  const capped = await discoverLocalPdfs(root, { maxFiles: 1 });
  assert.equal(capped.files.length, 1);
  assert.equal(capped.limited, true);
  const stop = new AbortController();
  const scan = discoverLocalPdfs(root, { signal: stop.signal });
  stop.abort();
  await assert.rejects(scan, { name: 'AbortError' });
  await assert.rejects(discoverLocalPdfs(root, { signal: stop.signal }), { name: 'AbortError' });
  const renamed = root + '-renamed';
  fs.renameSync(root, renamed);
  assert.equal((await discoverLocalPdfs(renamed)).files.length, 2);
});

test('symlinks to directories, cycles and files cannot redirect a scan or a subsequent import', async t => {
  const { root, add } = library(t);
  const original = add('sub/valid.pdf');
  const outside = add('../library-other/valid.pdf');
  const dirLink = (target, name) => fs.symlinkSync(target, name, process.platform === 'win32' ? 'junction' : 'dir');
  const alias = path.join(root, 'alias');
  dirLink(path.dirname(original), alias);
  dirLink(root, path.join(root, 'cycle'));
  dirLink(path.dirname(outside), path.join(root, 'outside'));
  assert.deepEqual(await discoverLocalPdfs(root), { files: [original], skipped: 3, limited: false });
  await assert.rejects(discoverLocalPdfs(alias));
  const byParentLink = path.join(root, 'cycle', 'sub');
  await assert.rejects(discoverLocalPdfs(byParentLink), /符号链接/);
  await assert.rejects(checkedFolderFile(byParentLink, original), /符号链接/);
  await assert.rejects(checkedFolderFile(root, path.join(alias, 'valid.pdf')), /符号链接/);
  fs.renameSync(path.dirname(original), path.join(root, 'moved'));
  dirLink(path.dirname(outside), path.dirname(original));
  await assert.rejects(checkedFolderFile(root, original), /符号链接/);
  if (process.platform !== 'win32') {
    const link = path.join(root, 'link.pdf');
    fs.symlinkSync(outside, link);
    await assert.rejects(checkedFolderFile(root, link));
    assert.deepEqual((await discoverLocalPdfs(root)).files, [path.join(root, 'moved', 'valid.pdf')]);
  }
});

test('permission failures below the chosen root do not discard other files', {
  skip: process.platform === 'win32' || process.getuid?.() === 0,
}, async t => {
  const { root, add } = library(t);
  const readable = add('one.pdf');
  const locked = [add('protected.pdf'), path.dirname(add('private/file.pdf'))];
  try {
    for (const entry of locked) fs.chmodSync(entry, 0);
    assert.deepEqual(await discoverLocalPdfs(root), { files: [readable], skipped: 2, limited: false });
    await assert.rejects(checkedFolderFile(root, locked[0]), { code: 'EACCES' });
    await assert.rejects(discoverLocalPdfs(locked[1]), { code: 'EACCES' });
  } finally {
    for (const entry of locked) fs.chmodSync(entry, 0o700);
  }
});
