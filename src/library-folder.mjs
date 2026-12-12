import { constants } from 'node:fs';
import { access, lstat, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';

const isPdf = name => path.extname(name).toLowerCase() === '.pdf';
const isRoot = dir => path.dirname(dir) === dir;

async function selectedFolder(root) {
  if (typeof root !== 'string' || !root.trim() || !path.isAbsolute(root)) {
    throw new Error('请选择文献目录的绝对路径。');
  }
  const chosen = path.resolve(root);
  if (isRoot(chosen)) throw new Error('不能扫描文件系统根目录。');
  const stat = await lstat(chosen);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('请选择实际目录，不能使用符号链接。');
  const base = await realpath(chosen);
  if (isRoot(base)) throw new Error('不能扫描文件系统根目录。');
  if (path.relative(chosen, base)) throw new Error('文献目录路径中包含符号链接。');
  return base;
}

function visibleRelative(base, file) {
  const relative = path.relative(base, file);
  if (path.isAbsolute(relative) || relative.split(path.sep).some(part => part.startsWith('.'))) return '';
  return relative;
}

// A directory may have been replaced since it was queued. Reject links to
// siblings too, even if their targets would still be inside the selected tree.
async function checkEntry(base, file, directory) {
  const stat = await lstat(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) return false;
  const actual = await realpath(file);
  if (path.relative(file, actual) || !visibleRelative(base, actual)) return false;
  if (!directory) await access(file, constants.R_OK);
  return true;
}

// Call again just before import. A scan result is a snapshot, not a file handle.
export async function checkedFolderFile(root, file) {
  const base = await selectedFolder(root);
  if (typeof file !== 'string' || !path.isAbsolute(file) || !isPdf(file)) throw new Error('请选择 PDF 文件。');
  const relative = visibleRelative(base, path.resolve(file));
  if (!relative) throw new Error('文件不在所选文献目录的可见范围内。');
  let cursor = base;
  const parts = relative.split(path.sep);
  for (const [i, part] of parts.entries()) {
    cursor = path.join(cursor, part);
    if (!await checkEntry(base, cursor, i < parts.length - 1)) {
      throw new Error('文献路径已变化或包含符号链接。');
    }
  }
  return cursor;
}

const skippable = new Set(['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG', 'ESTALE', 'EBUSY']);

// skipped counts ignored entries encountered, once per excluded subtree.
// limited means at least one additional readable PDF was found past the cap.
export async function discoverLocalPdfs(root, { signal, maxFiles = 2000 } = {}) {
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(maxFiles) || maxFiles < 1) throw new RangeError('文件上限须为正整数。');
  const base = await selectedFolder(root);
  const pending = [base], files = [];
  let skipped = 0;
  while (pending.length) {
    signal?.throwIfAborted();
    const dir = pending.pop();
    try {
      if (dir !== base && !await checkEntry(base, dir, true)) { skipped++; continue; }
      // Async iteration closes the descriptor on success, early return and abort.
      for await (const entry of await opendir(dir)) {
        signal?.throwIfAborted();
        const file = path.join(dir, entry.name);
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) { skipped++; continue; }
        if (entry.isDirectory()) { pending.push(file); continue; }
        if (!entry.isFile() || !isPdf(entry.name)) { skipped++; continue; }
        try {
          if (!await checkEntry(base, file, false)) { skipped++; continue; }
        } catch (error) {
          if (!skippable.has(error.code)) throw error;
          skipped++;
          continue;
        }
        signal?.throwIfAborted();
        if (files.length === maxFiles) return { files: files.sort(), skipped, limited: true };
        files.push(file);
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (dir === base || !skippable.has(error.code)) throw error;
      skipped++;
    }
  }
  signal?.throwIfAborted();
  return { files: files.sort(), skipped, limited: false };
}
