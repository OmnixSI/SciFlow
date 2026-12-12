import fs from 'node:fs';
import path from 'node:path';
import { hash, newId, addEvent } from './domain.mjs';

export function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + newId('tmp');
  try {
    fs.writeFileSync(temporary, content, { flush: true });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

export class Store {
  constructor(root) {
    this.root = root;
    this.file = path.join(root, 'workspace.json');
    fs.mkdirSync(root, { recursive: true });
    const original = fs.existsSync(this.file) ? fs.readFileSync(this.file) : null;
    this.state = original ? JSON.parse(original.toString('utf8')) : {
      schema: 1, workspaceVersion: 7, active: '', projects: [], settings: { appearance:{mode:'warm',texture:'dots',accent:null}, model: 'deepseek-flash', codex: '', overrides: {}, skills: [] },
    };
    if (this.state.schema !== 1 || this.state.workspaceVersion > 7) throw new Error('工作区版本不受支持。');
    // Version 7 is additive. Back up the exact bytes before even recovering old jobs.
    const upgrade = this.state.workspaceVersion !== 7;
    if (upgrade) {
      const digest = hash(original);
      const backup = path.join(root, 'backups', 'pre-0.7-' + digest.slice(0, 16) + '.json');
      if (!fs.existsSync(backup)) writeAtomic(backup, original);
      if (hash(fs.readFileSync(backup)) !== digest) throw new Error('旧版工作区备份校验失败，原件未修改。');
    }
    if (upgrade || this.state.projects.some(p => p.sessions.some(s => s.status === 'running') ||
      p.claimTeams?.some(team => team.status === 'running') ||
      p.discussions?.some(d => d.status === 'running') || p.investigations?.some(d => d.status === 'running'))) {
      this.update(state => {
        state.workspaceVersion = 7;
        for (const p of state.projects) {
          for (const run of [...(p.discussions ?? []), ...(p.investigations ?? [])]) {
            if (run.status !== 'running') continue;
            run.status = 'interrupted';
            for (const branch of run.branches ?? []) {
              if (branch.status === 'running' || branch.status === 'queued') branch.status = 'interrupted';
            }
            addEvent(p, '上次交接已中断', '已保留完成项，可继续未完成部分。', run.stage || 'topic');
          }
          for (const s of p.sessions.filter(item => item.status === 'running')) {
            s.status = 'interrupted';
            addEvent(p, '上次运行已中断', s.name + ' · 可以从断点继续', s.stage);
          }
          for (const team of (p.claimTeams ?? []).filter(item => item.status === 'running')) {
            team.status = 'interrupted';
            team.error = '上次运行中断。可沿用原题面重新安排讨论。';
            for (const role of team.roles.filter(item => item.status === 'working')) role.status = 'interrupted';
            for (const packet of team.deliveries.filter(item => item.state !== 'done')) packet.state = 'failed';
          }
        }
      });
    }
  }

  update(mutate) {
    const next = structuredClone(this.state);
    const result = mutate(next);
    writeAtomic(this.file, JSON.stringify(next, null, 2));
    this.state = next;
    return result;
  }

  get active() {
    return this.state.projects.find(project => project.id === this.state.active);
  }

  project(id, mutate) {
    return this.update(state => {
      const project = state.projects.find(item => item.id === id);
      if (!project) throw new Error('找不到这个研究项目。');
      return mutate(project, state);
    });
  }

  putBlob(buffer) {
    const digest = hash(buffer);
    const file = this.blobPath(digest);
    if (!fs.existsSync(file)) writeAtomic(file, buffer);
    return digest;
  }

  blobPath(digest) {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('文件标识无效。');
    return path.join(this.root, 'objects', digest);
  }

  getBlob(digest) {
    const buffer = fs.readFileSync(this.blobPath(digest));
    if (hash(buffer) !== digest) throw new Error('本地文件校验失败，请重新导入原件。');
    return buffer;
  }
}
