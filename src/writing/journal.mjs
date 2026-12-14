import fs from 'node:fs';
import path from 'node:path';
import { hash, newId, now } from '../domain.mjs';
import { writeAtomic } from '../store.mjs';
import { changeWorking, workingCopy } from './document.mjs';

const idPattern = /^run-[0-9a-f]{12}$/;
const keyFor = (projectId,draftId) => hash(JSON.stringify([projectId,draftId]));
const digest = record => hash(JSON.stringify(record));

function write(file,value) {
  writeAtomic(file,JSON.stringify({ schema:1, value, checksum:digest(value) }));
}

export class WritingJournal {
  constructor(store) {
    this.store = store;
    this.history = new Map();
    this.runs = new Map();
    this.alerts = new Map();
  }

  folder(projectId) {
    return path.join(this.store.root,'writing',hash(projectId));
  }

  file(projectId,draftId) {
    return path.join(this.folder(projectId),'working-'+keyFor(projectId,draftId)+'.json');
  }

  read(file,projectId,match) {
    if (!fs.existsSync(file)) return;
    const data = fs.readFileSync(file,'utf8');
    try {
      const { schema,value,checksum } = JSON.parse(data);
      if (schema === 1 && value.projectId === projectId && checksum === digest(value) && match(value)) return value;
    } catch { /* Quarantine only corrupt records, never an unreadable disk. */ }
    fs.renameSync(file,file+'.'+newId('damaged'));
    this.alerts.set(projectId,'一份暂存或协作记录损坏，已隔离原文件。请比对作者稿与本地备份。');
  }

  get(project) {
    const base = project.draft?.id || '';
    const key = keyFor(project.id,base);
    if (!this.history.has(key)) {
      const record = this.read(this.file(project.id,base),project.id,r=>r.baseDraftId === base && r.blocks && r.values);
      const original = workingCopy(project);
      this.history.set(key,record ? [original,record] : [original]);
    }
    return this.history.get(key).at(-1);
  }

  save(project,form) {
    const work = this.get(project);
    const copies = this.history.get(keyFor(project.id,work.baseDraftId));
    const updated = changeWorking(project,work,form,copies.find(x=>x.workRev===form.workRev));
    if (work !== updated) {
      write(this.file(project.id,work.baseDraftId),updated);
      copies.push(updated);
      if (copies.length > 8) copies.shift();
    }
    return updated;
  }

  previous(project) {
    const dir = this.folder(project.id);
    if (!fs.existsSync(dir)) return [];
    const old = [];
    for (const name of fs.readdirSync(dir)) {
      if (!/^working-[a-f0-9]{64}\.json$/.test(name)) continue;
      const file = path.join(dir,name);
      if (file === this.file(project.id,project.draft?.id || '')) continue;
      const value = this.read(file,project.id,r=>file===this.file(project.id,r.baseDraftId));
      if (!value?.dirty?.length || project.writingDecisions?.some(d=>d.oldId===value.baseDraftId && d.workRev===value.workRev && d.newId)) continue;
      old.push({baseDraftId:value.baseDraftId,values:value.values,dirty:value.dirty,savedAt:value.savedAt});
    }
    return old;
  }

  committed(work) {
    this.history.delete(keyFor(work.projectId,work.baseDraftId));
    try { fs.rmSync(this.file(work.projectId,work.baseDraftId),{force:true}); }
    catch { this.alerts.set(work.projectId,'作者稿已写入。旧暂存文件留在本机，可稍后清理。'); }
  }

  writeRun(run) {
    if (!idPattern.test(run.runId)) throw new Error('任务标识无效。');
    run.updatedAt = now();
    write(path.join(this.folder(run.projectId),run.runId+'.json'),run);
    this.runs.set(run.runId,run);
  }

  load(project,days = 30) {
    const dir = this.folder(project.id);
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json') || !idPattern.test(name.slice(0,-5))) continue;
      const file = path.join(dir,name);
      const r = this.read(file,project.id,v=>v.runId+'.json'===name);
      if (!r) continue;
      const decision = project.writingDecisions?.findLast(d=>d.runId===r.runId);
      if (decision && !(decision.action==='defer' && ['frozen','cancelled'].includes(r.status))) r.status = decision.action === 'defer' ? 'deferred' : decision.newId ? 'accepted' : 'rejected';
      if (['accepted','rejected','cancelled','frozen','expired'].includes(r.status) &&
          Date.now() - Date.parse(r.updatedAt) > days * 86400000) {
        fs.rmSync(file,{force:true});
        continue;
      }
      if (r.status === 'running' || r.status === 'pausing') {
        r.generation++;
        for (const req of r.requests.filter(x=>x.state==='sent')) req.state = req.provider==='local'?'cancelled':'unknown';
        if (r.requests.some(x=>x.state==='unknown')) r.status='uncertain';
        else if (r.requests.some(x=>x.state==='manual')) {
          r.status='waiting';
          for (const req of r.requests.filter(x=>x.state==='manual')) req.generation=r.generation;
        } else if (r.messages.some(m=>m.blocked)) r.status='blocked';
        else r.status=r.proposal?'review':'interrupted';
        r.recoveredAt=now();
        r.reason = r.status === 'uncertain' ? '中断时有请求送达未知。核对服务商记录后再决定，系统不会重发。' :
          r.status==='interrupted'?'上次运行中断，可从已保存的回执继续。':'';
        this.writeRun(r);
      }
      this.runs.set(r.runId,r);
    }
  }

  list(projectId) {
    return [...this.runs.values()].filter(r=>r.projectId===projectId).reverse().sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  }

  find(projectId,runId) {
    const run = this.runs.get(runId);
    if (!run || run.projectId !== projectId) throw new Error('该写作任务不属于当前项目或已经清理。');
    return run;
  }
}
