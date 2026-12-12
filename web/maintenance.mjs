import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const [command, target] = process.argv.slice(2);
if (command !== 'backup' || !target) throw new Error('用法：node web/maintenance.mjs backup <新的备份路径>');
const source = path.resolve(process.env.SCIFLOW_DATA_DIR ?? 'data', 'sciflow.sqlite');
const dest = path.resolve(target);
if (fs.existsSync(dest)) throw new Error('请选择一个未使用的备份文件名。');
const db = new DatabaseSync(source, { readOnly: true });
try {
  await backup(db, dest);
  fs.chmodSync(dest, 0o600);
  const copy = new DatabaseSync(dest, { readOnly: true });
  try {
    if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('备份未通过 SQLite 校验。');
  } finally { copy.close(); }
  console.log('备份已校验：' + dest);
} finally { db.close(); }
