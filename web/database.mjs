import { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const decode = value => JSON.parse(value);
const uid = () => randomUUID();
const hour = 3_600_000;
const minute = 60_000;
const maxOpenTasks = 1000;
const activeRun = ['queued', 'claimed', 'running'];
const failedRun = ['failed', 'interrupted', 'cancelled'];
const providerIds = new Set(['local', 'codex', 'deepseek']);

export const digest = value => createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');

export class BoardError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function need(condition, status, message) {
  if (!condition) throw new BoardError(status, message);
}

function field(value, name, max, required = true) {
  const text = typeof value === 'string' ? value.trim() : '';
  need(text.length <= max && (!required || text.length), 400, name + '长度无效。');
  return text;
}

function choose(value, options, name) {
  need(options.includes(value), 400, name + '无效。');
  return value;
}

function readTask(body) {
  const provider = choose(body.provider, [...providerIds], '模型');
  need(provider === 'local' || body.allowModel === true, 400, '请授权将题面和范围发送给所选模型。');
  return {
    title: field(body.title, '任务标题', 120),
    proposition: field(body.proposition, '题面', 1200),
    scope: field(body.scope, '适用范围', 1600, false),
    max: choose(body.max, [2, 3, 4], '角色上限'),
    provider,
    share: choose(body.share, ['status', 'result'], '回传范围'),
    allowModel: provider !== 'local',
    device: field(body.device, '设备编号', 80, false),
  };
}

function readProviders(body) {
  need(Array.isArray(body.providers) && body.providers.length && body.providers.length <= 3, 400, '设备模型配置无效。');
  return [...new Set(body.providers.map(item => choose(item, [...providerIds], '设备模型')))];
}

const roleIds = ['frame', 'evidence', 'method', 'skeptic'];
const validText = value => typeof value === 'string';
const recordDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

function verifyProgress(data) {
  need(data && Array.isArray(data.roles) && Array.isArray(data.deliveries) &&
    data.roles.length >= 2 && data.roles.length <= 4 && data.deliveries.length <= 6, 400, 'S2 回执结构无效。');
  const byRole = new Map();
  for (const r of data.roles) {
    need(r && roleIds.includes(r.id) && !byRole.has(r.id) && validText(r.title) &&
      Array.isArray(r.inputIds) && r.inputIds.every(validText) &&
      ['waiting', 'working', 'done', 'failed', 'interrupted'].includes(r.status), 400, '角色回执结构无效。');
    byRole.set(r.id, r);
  }
  const byReceipt = new Map();
  for (const d of data.deliveries) {
    need(d && validText(d.id) && !byReceipt.has(d.id) && d.from !== d.to && byRole.has(d.from) && byRole.has(d.to) &&
      ['claimed', 'working', 'done', 'failed'].includes(d.state) && recordDate(d.sentAt) &&
      (!d.receivedAt || recordDate(d.receivedAt)), 400, '交接回执结构无效。');
    byReceipt.set(d.id, d);
  }
  for (const role of byRole.values()) {
    need(role.inputIds.every(id => byReceipt.get(id)?.to === role.id && byReceipt.get(id).receivedAt),
      400, '角色输入与收件编号不一致。');
  }
}

function verifyResult(data, provider, roles) {
  need(data && typeof data === 'object' && !Array.isArray(data), 400, '缺少需要共享的 S2 结构化产物。');
  const { sha256, ...result } = data;
  need(result.kind === 'S2' && result.status === 'proposed' && result.provider === provider &&
    validText(result.proposition) && validText(result.scope) &&
    Array.isArray(result.roles) && result.roles.length === roles.length &&
    result.roles.every((r, index) => r?.id === roles[index].id && validText(r.title) &&
      validText(r.output?.summary) && Array.isArray(r.output.points) && r.output.points.every(validText) &&
      (!r.output.claims || Array.isArray(r.output.claims) && r.output.claims.every(c => validText(c?.statement) && validText(c?.falsifier)))) &&
    sha256 === digest(JSON.stringify(result)), 400, '共享成果与当前运行或 SHA-256 不一致。');
}

function taskView(row) {
  return { id: row.id, projectId: row.project_id, ...decode(row.input), status: row.status,
    createdAt: row.created_at, updatedAt: row.updated_at, runId: row.run_id, review: row.review };
}

function runView(row, detail) {
  return {
    id: row.id, attempt: row.attempt, status: row.status, deviceId: row.device_id,
    progress: decode(row.progress), error: row.error, createdAt: row.created_at, updatedAt: row.updated_at,
    ...(detail ? { result: row.result ? decode(row.result) : null } : {}),
  };
}

const schema = `
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), token TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL, platform TEXT NOT NULL, providers TEXT NOT NULL, share TEXT NOT NULL,
    state TEXT NOT NULL, last_seen INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS pairings (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), code TEXT NOT NULL UNIQUE,
    share TEXT NOT NULL, expires INTEGER NOT NULL, status TEXT NOT NULL, verify TEXT, device_id TEXT REFERENCES devices(id)
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL,
    input TEXT NOT NULL, status TEXT NOT NULL, run_id TEXT, review TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS mcp_grants (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id), token_hash TEXT NOT NULL UNIQUE, mode TEXT NOT NULL, expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS mcp_proposals (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), version TEXT NOT NULL, draft TEXT NOT NULL,
    created_at INTEGER NOT NULL, decision TEXT, decided_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS mcp_pending ON mcp_proposals(task_id) WHERE decision IS NULL;
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), attempt INTEGER NOT NULL,
    request_id TEXT NOT NULL, input TEXT NOT NULL, status TEXT NOT NULL, target_id TEXT,
    device_id TEXT REFERENCES devices(id), lease TEXT, lease_until INTEGER, progress TEXT NOT NULL DEFAULT '{}',
    result TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    UNIQUE(task_id, attempt), UNIQUE(task_id, request_id)
  );
  CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL REFERENCES runs(id),
    event_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, at INTEGER NOT NULL,
    UNIQUE(run_id, event_id)
  );
  CREATE INDEX IF NOT EXISTS tasks_project_status ON tasks(project_id, status, updated_at);
  CREATE INDEX IF NOT EXISTS runs_ready ON runs(status, created_at);
  CREATE INDEX IF NOT EXISTS runs_device ON runs(device_id,status);
`;

export class BoardStore {
  constructor({ file, password, name = '我的科研工作区', now = Date.now, leaseMs = 90_000, onlineMs = 45_000 }) {
    if (file !== ':memory:') {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.closeSync(fs.openSync(file, 'a', 0o600));
    }
    this.db = new DatabaseSync(file);
    this.now = now;
    this.leaseMs = leaseMs;
    this.onlineMs = onlineMs;
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000');
    this.db.exec(schema);
    if (!this.get("SELECT value FROM settings WHERE name='password'")) {
      if (typeof password !== 'string' || password.length < 16 || password.length > 256) {
        this.db.close();
        throw new Error('首次启动需要设置 16–256 字符的 SCIFLOW_ADMIN_PASSWORD。');
      }
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(password, salt, 64).toString('hex');
      this.transaction(() => {
        this.run("INSERT INTO settings VALUES ('password',?)", salt + ':' + hash);
        this.createProject(name);
      });
    }
  }

  get(sql, ...params) { return this.db.prepare(sql).get(...params); }
  all(sql, ...params) { return this.db.prepare(sql).all(...params); }
  run(sql, ...params) { return this.db.prepare(sql).run(...params); }

  transaction(operation) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const value = operation();
      this.db.exec('COMMIT');
      return value;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  login(password) {
    const value = field(password, '密码', 256);
    const [salt, hash] = this.get("SELECT value FROM settings WHERE name='password'").value.split(':');
    need(timingSafeEqual(scryptSync(value, salt, 64), Buffer.from(hash, 'hex')), 401, '密码有误。');
    const token = secret();
    this.run('DELETE FROM sessions WHERE expires<=?', this.now());
    this.run('INSERT INTO sessions VALUES (?, ?)', digest(token), this.now() + 12 * hour);
    return token;
  }

  member(token) {
    return !!token && !!this.get('SELECT 1 FROM sessions WHERE hash=? AND expires>?', digest(token), this.now());
  }

  logout(token) {
    if (token) this.run('DELETE FROM sessions WHERE hash=?', digest(token));
  }

  createProject(name) {
    const title = field(name, '课题名称', 80);
    need(!this.get('SELECT id FROM projects WHERE name=?', title), 409, '已有同名课题。');
    const id = uid();
    this.run('INSERT INTO projects VALUES (?,?,?)', id, title, this.now());
    return { id, name: title };
  }

  project(id) {
    const project = this.get('SELECT id,name FROM projects WHERE id=?', id);
    need(project, 404, '找不到课题。');
    return project;
  }

  state(projectId) {
    const projects = this.all('SELECT id,name FROM projects ORDER BY created_at');
    const project = projectId ? this.project(projectId) : projects[0];
    const devices = this.all("SELECT * FROM devices WHERE project_id=? AND state='active' ORDER BY name", project.id).map(d => ({
      id: d.id, name: d.name, platform: d.platform, providers: decode(d.providers), share: d.share,
      paused: !!d.paused, online: this.now() - d.last_seen < this.onlineMs, lastSeen: d.last_seen || null,
      check: this.get("SELECT status FROM tasks WHERE project_id=? AND kind='check' AND json_extract(input,'$.device')=? ORDER BY updated_at DESC LIMIT 1", project.id, d.id)?.status ?? null,
    }));
    return {
      projects, project, devices,
      pairings: this.all(
        "SELECT p.id,p.expires AS expiresAt,p.status,coalesce(d.share,p.share) AS share,p.verify,d.name,d.platform,d.providers FROM pairings p LEFT JOIN devices d ON d.id=p.device_id WHERE p.project_id=? AND p.status IN ('open','claimed') AND p.expires>? ORDER BY p.expires DESC",
        project.id, this.now(),
      ).map(p => ({ ...p, providers: p.providers ? decode(p.providers) : [] })),
      tasks: this.all("SELECT * FROM tasks WHERE project_id=? AND kind='research' ORDER BY updated_at DESC", project.id).map(taskView),
    };
  }

  issuePair(projectId, share) {
    this.project(projectId);
    choose(share, ['status', 'result'], '回传范围');
    const n = this.get("SELECT count(*) AS total FROM pairings WHERE project_id=? AND status IN ('open','claimed') AND expires>?", projectId, this.now()).total;
    need(n < 8, 409, '待确认连接已达到上限。请确认或拒绝现有请求。');
    const code = Array.from(randomBytes(12), b => alphabet[b & 31]).join('');
    const id = uid(), expiresAt = this.now() + 10 * minute;
    this.run("INSERT INTO pairings (id,project_id,code,share,expires,status) VALUES (?,?,?,?,?,'open')",
      id, projectId, digest(code), share, expiresAt);
    return { id, code: code.match(/.{4}/g).join('-'), expiresAt };
  }

  pair(token, body) {
    const normalized = field(body.code, '配对码', 24).toUpperCase().replace(/[\s-]/g, '');
    need(normalized.length === 12, 400, '请输入完整配对码。');
    const providers = readProviders(body);
    const name = field(body.name, '设备名称', 70);
    const platform = choose(body.platform, ['win32', 'darwin', 'linux'], '设备平台');
    const requestedShare = choose(body.share, ['status', 'result'], '设备回传范围');
    return this.transaction(() => {
      const p = this.get('SELECT * FROM pairings WHERE code=?', digest(normalized));
      need(p && p.expires > this.now(), 404, '配对码已失效。请在网页重新生成。');
      const previous = p.device_id && this.get('SELECT id,share FROM devices WHERE id=? AND token=?', p.device_id, digest(token));
      if (p.status === 'claimed' && previous) {
        return { status: 'pending', verify: p.verify, expiresAt: p.expires, project: this.project(p.project_id), share: previous.share };
      }
      need(p.status === 'open', 409, '配对码已被领取或关闭。');
      const id = uid(), verify = String(randomInt(1_000_000)).padStart(6, '0');
      const share = p.share === 'result' ? requestedShare : 'status';
      this.run('INSERT INTO devices (id,project_id,token,name,platform,providers,share,state) VALUES (?,?,?,?,?,?,?,?)',
        id, p.project_id, digest(token), name, platform, JSON.stringify(providers), share, 'pending');
      this.run("UPDATE pairings SET status='claimed',verify=?,device_id=? WHERE id=?", verify, id, p.id);
      return { status: 'pending', verify, expiresAt: p.expires, project: this.project(p.project_id), share };
    });
  }

  decidePair(id, approve) {
    return this.transaction(() => {
      const p = this.get('SELECT * FROM pairings WHERE id=?', id);
      need(p && ['open','claimed'].includes(p.status) && p.expires > this.now(), 409, '这次配对已结束。');
      need(!approve || p.status === 'claimed', 409, '请先在本机连接器领取配对码。');
      this.run('UPDATE pairings SET status=? WHERE id=?', approve ? 'confirmed' : 'rejected', id);
      if (p.device_id) this.run('UPDATE devices SET state=? WHERE id=?', approve ? 'active' : 'revoked', p.device_id);
    });
  }

  device(token, active = true) {
    const d = this.get('SELECT * FROM devices WHERE token=?', digest(token));
    need(d, 401, '连接凭证无效。');
    need(d.state !== 'revoked', 403, '该设备已撤销。');
    need(!active || d.state === 'active', 403, '请先在网页确认设备。');
    return d;
  }

  deviceInfo(token) {
    const d = this.device(token, false);
    const pair = this.get('SELECT verify,expires FROM pairings WHERE device_id=?', d.id);
    need(d.state !== 'pending' || pair?.expires > this.now(), 410, '配对码已失效。请在网页重新生成。');
    return { id: d.id, status: d.state, paused: !!d.paused, name: d.name, project: this.project(d.project_id),
      share: d.share, ...(d.state === 'pending' ? { verify: pair.verify, expiresAt: pair.expires } : {}) };
  }

  touch(token, paused) {
    const d = this.device(token);
    const nextPaused = typeof paused === 'boolean' ? +paused : d.paused;
    this.run('UPDATE devices SET last_seen=?,paused=? WHERE id=?', this.now(), nextPaused, d.id);
    return { ...d, paused: nextPaused };
  }

  revoke(id) {
    return this.transaction(() => {
      const d = this.get("SELECT id FROM devices WHERE id=? AND state='active'", id);
      need(d, 404, '设备连接已不存在。');
      this.run("UPDATE devices SET state='revoked' WHERE id=?", id);
      for (const r of this.all("SELECT * FROM runs WHERE device_id=? AND status IN ('claimed','running')", id)) {
        this.finish(r, 'interrupted', '设备连接已撤销。', null);
      }
    });
  }

  leave(token) {
    const d = this.device(token, false);
    if (d.state === 'active') return this.revoke(d.id);
    this.transaction(() => {
      this.run("UPDATE devices SET state='revoked' WHERE id=?", d.id);
      this.run("UPDATE pairings SET status='rejected' WHERE device_id=?", d.id);
    });
  }

  createTask(projectId, body) {
    this.project(projectId);
    const n = this.get("SELECT count(*) AS total FROM tasks WHERE project_id=? AND kind='research'", projectId).total;
    need(n < maxOpenTasks, 409, '课题达到 1,000 条任务上限。可新建课题。');
    return this.addTask(projectId, 'research', readTask(body));
  }

  addTask(projectId, kind, input) {
    const id = uid(), time = this.now();
    this.run("INSERT INTO tasks (id,project_id,kind,input,status,created_at,updated_at) VALUES (?,?,?,?,'draft',?,?)",
      id, projectId, kind, JSON.stringify(input), time, time);
    return id;
  }

  checkedDevice(input, project) {
    const d = this.get("SELECT * FROM devices WHERE id=? AND project_id=? AND state='active'", input.device, project);
    need(d && this.compatible(input, d), 409, '指定设备当前不具备所需的模型或产物回传授权。');
  }

  compatible(input, d) {
    return (input.share === 'status' || d.share === 'result') && decode(d.providers).includes(input.provider);
  }

  testDevice(id) {
    const d = this.get("SELECT * FROM devices WHERE id=? AND state='active'", id);
    need(d, 404, '设备连接已不存在。');
    return this.transaction(() => {
      const prior = this.get("SELECT * FROM tasks WHERE kind='check' AND json_extract(input,'$.device')=? AND status IN ('queued','claimed','running')", id);
      if (prior) return prior.run_id;
      const input = { title: '设备连通性测试', provider: 'local', share: 'status', device: id };
      const taskId = this.addTask(d.project_id, 'check', input);
      return this.enqueue(this.taskRow(taskId), input, uid()).id;
    });
  }

  taskRow(id) {
    const t = this.get('SELECT * FROM tasks WHERE id=?', id);
    need(t, 404, '找不到任务。');
    return t;
  }

  // A local stdio client receives one short-lived capability. It never gets a
  // workspace cookie, a device lease, an execution tool or arbitrary file access.
  grantAgent(id, mode) {
    const t = this.taskRow(id);
    need(t.kind === 'research', 404, '请选择研究任务。');
    choose(mode, ['read','suggest'], '授权范围');
    need(mode === 'read' || (t.status === 'draft' && decode(t.input).provider === 'local'), 409,
      '仅本机规则的待派发草稿可申请改写。');
    const token = secret(), expires = this.now() + 30 * minute;
    this.run('DELETE FROM mcp_grants WHERE expires<=?',this.now());
    this.run('INSERT OR REPLACE INTO mcp_grants VALUES (?,?,?,?)', id, digest(token), mode, expires);
    return { token, mode, expires };
  }

  revokeAgent(id) {
    this.run('DELETE FROM mcp_grants WHERE task_id=?', id);
  }

  taskGrant(id) {
    return this.get('SELECT mode,expires FROM mcp_grants WHERE task_id=? AND expires>?',id,this.now());
  }

  proposal(id) {
    const row = this.get('SELECT id,draft,created_at FROM mcp_proposals WHERE task_id=? AND decision IS NULL',id);
    return row && { id:row.id, ...decode(row.draft), createdAt:row.created_at };
  }

  agentTool(token, name, args) {
    return this.transaction(() => {
      const grant = this.get('SELECT * FROM mcp_grants WHERE token_hash=? AND expires>?',digest(token),this.now());
      need(grant,401,'单任务授权已到期或被撤销。');
      const task = this.taskRow(grant.task_id);
      const { title, proposition, scope, provider } = decode(task.input);
      const version = digest(task.input);
      const canSuggest = grant.mode === 'suggest' && task.status === 'draft' && provider === 'local' && !this.proposal(task.id);
      need(args && typeof args === 'object' && !Array.isArray(args),400,'工具参数无效。');
      if (name === 'task_suggest') {
        need(canSuggest,403,'当前授权不能提交改写。');
        need(Object.keys(args).every(k => ['version','title','proposition','scope'].includes(k)),400,'只允许修改题面、标题和适用范围。');
        need(args.version === version,409,'题面版本已变化。');
        const draft = {
          title:field(args.title,'任务标题',120),proposition:field(args.proposition,'题面',1200),
          scope:field(args.scope,'适用范围',1600,false),
        };
        this.run('INSERT INTO mcp_proposals VALUES (?,?,?,?,?,NULL,NULL)',uid(),task.id,version,JSON.stringify(draft),this.now());
        this.run("UPDATE mcp_grants SET mode='read' WHERE task_id=?",task.id);
        return { pending:true, message:'已保存一份改写建议，等待研究者复核。' };
      }
      need(!Object.keys(args).length,400,'此工具无需指定任务或其他参数。');
      if (name === 'task_access') return { canSuggest, expires:grant.expires };
      if (name === 'task_read') return { title, proposition, scope, version, status:task.status, canSuggest };
      need(name === 'task_receipts',404,'仅允许单任务工具。');
      const rows = this.all('SELECT r.attempt,e.kind,e.at FROM events e JOIN runs r ON r.id=e.run_id WHERE r.task_id=? ORDER BY e.seq DESC LIMIT 51',task.id);
      return { status:task.status, receipts:rows.slice(0,50).reverse(), earlier:rows.length>50 };
    });
  }

  decideProposal(id, proposalId, accept) {
    this.transaction(() => {
      const task = this.taskRow(id);
      const row = this.get('SELECT * FROM mcp_proposals WHERE id=? AND task_id=? AND decision IS NULL',proposalId,id);
      need(row && task.status === 'draft' && row.version === digest(task.input),409,'建议或任务版本已变化，请重新查看。');
      need(typeof accept === 'boolean',400,'请本人决定采用或拒绝。');
      if (accept) {
        const draft = readTask({ ...decode(task.input), ...decode(row.draft) });
        this.run('UPDATE tasks SET input=?,updated_at=? WHERE id=?',JSON.stringify(draft),this.now(),id);
      }
      this.run('UPDATE mcp_proposals SET decision=?,decided_at=? WHERE id=?',accept?'accepted':'declined',this.now(),proposalId);
    });
  }

  task(id) {
    const t = this.taskRow(id);
    return { ...taskView(t), grant:this.taskGrant(id), proposal:this.proposal(id), attempts: this.all('SELECT * FROM runs WHERE task_id=? ORDER BY attempt DESC', id)
      .map(r => ({ ...runView(r, true), events: this.all('SELECT seq,kind,label,at FROM events WHERE run_id=? ORDER BY seq', r.id) })) };
  }

  dispatch(id, request) {
    const requestId = field(request, '派单请求编号', 80);
    return this.transaction(() => {
      const t = this.taskRow(id);
      const prior = this.get('SELECT * FROM runs WHERE task_id=? AND request_id=?', t.id, requestId);
      if (prior) return runView(prior);
      if (activeRun.includes(t.status)) return runView(this.runRow(t.run_id));
      need(!this.proposal(id),409,'请先在任务详情中处理待复核的改写建议。');
      need(t.status === 'draft' || failedRun.includes(t.status), 409, '当前任务已交付或归档。');
      const input = decode(t.input);
      if (input.device) this.checkedDevice(input, t.project_id);
      return this.enqueue(t, input, requestId);
    });
  }

  enqueue(t, input, requestId) {
    const id = uid(), time = this.now();
    const attempt = this.get('SELECT count(*)+1 AS next FROM runs WHERE task_id=?', t.id).next;
    this.run("INSERT INTO runs (id,task_id,attempt,request_id,input,status,target_id,created_at,updated_at) VALUES (?,?,?,?,?,'queued',?,?,?)",
      id, t.id, attempt, requestId, JSON.stringify(input), input.device || null, time, time);
    this.run("UPDATE tasks SET status='queued',run_id=?,updated_at=? WHERE id=?", id, time, t.id);
    this.event(id, 'enqueue', 'queued', '派发入队');
    return runView(this.runRow(id));
  }

  runRow(id) {
    const r = this.get('SELECT * FROM runs WHERE id=?', id);
    need(r, 404, '找不到这次运行。');
    return r;
  }

  event(id, eventId, kind, label) {
    this.run('INSERT INTO events(run_id,event_id,kind,label,at) VALUES (?,?,?,?,?)', id, eventId, kind, label, this.now());
  }

  claim(token) {
    return this.transaction(() => {
      const d = this.touch(token);
      if (d.paused || this.get("SELECT 1 FROM runs WHERE device_id=? AND status IN ('claimed','running')", d.id)) return null;
      const row = this.all("SELECT r.*,t.kind FROM runs r JOIN tasks t ON t.id=r.task_id WHERE r.status='queued' AND t.project_id=? AND (r.target_id IS NULL OR r.target_id=?) ORDER BY r.created_at",
        d.project_id, d.id).find(r => this.compatible(decode(r.input), d));
      if (!row) return null;
      const lease = secret(), time = this.now();
      this.run("UPDATE runs SET status='claimed',device_id=?,lease=?,lease_until=?,updated_at=? WHERE id=?",
        d.id, digest(lease), time + this.leaseMs, time, row.id);
      this.run("UPDATE tasks SET status='claimed',updated_at=? WHERE run_id=?", time, row.id);
      this.event(row.id, 'claim', 'claimed', d.name + ' 已领取');
      return { runId: row.id, attempt: row.attempt, kind: row.kind, projectId: d.project_id,
        input: decode(row.input), lease, leaseMs: this.leaseMs };
    });
  }

  currentLease(row, lease) {
    need(['claimed', 'running'].includes(row.status) && row.lease === digest(lease || '') &&
      row.lease_until > this.now(), 409, '此尝试的租约已结束。');
  }

  renew(token, id, lease) {
    const d = this.touch(token);
    const row = this.runRow(id);
    need(d.id === row.device_id, 403, '设备与领单记录不匹配。');
    this.currentLease(row, lease);
    this.run('UPDATE runs SET lease_until=? WHERE id=?', this.now() + this.leaseMs, row.id);
  }

  report(token, id, body) {
    return this.transaction(() => {
      const d = this.touch(token);
      const row = this.runRow(id);
      need(row.device_id === d.id, 403, '设备与领单记录不匹配。');
      need(row.lease === digest(body.lease || ''), 409, '无效租约。');
      const eventId = field(body.eventId, '回执编号', 80);
      need(/^client-[1-9][0-9]*$/.test(eventId), 400, '回执编号无效。');
      if (this.get('SELECT seq FROM events WHERE run_id=? AND event_id=?', row.id, eventId)) return { accepted: true };
      this.currentLease(row, body.lease);
      const kind = choose(body.kind, ['running', 'progress', 'completed', 'failed', 'interrupted'], '回执状态');
      const label = field(body.label, '回执描述', 180);
      if (kind === 'running' || kind === 'progress') {
        if (kind === 'progress') verifyProgress(body.progress);
        const progress = JSON.stringify(kind === 'progress' ? body.progress : {});
        need(progress.length <= 25_000, 400, '运行回执过长。');
        this.run("UPDATE runs SET status='running',progress=?,updated_at=? WHERE id=?", progress, this.now(), row.id);
        this.run("UPDATE tasks SET status='running',updated_at=? WHERE run_id=?", this.now(), row.id);
      } else {
        const input = decode(row.input);
        const share = input.share === 'result' && d.share === 'result';
        const completing = kind === 'completed' && this.taskRow(row.task_id).kind === 'research';
        if (completing) {
          const progress = decode(row.progress);
          need(progress.roles?.length >= 2 && progress.roles.every(r => r.status === 'done') &&
            progress.deliveries.every(p => p.state === 'done' && p.receivedAt), 400, '仍有角色未交付。');
          if (share) verifyResult(body.result, input.provider, progress.roles);
        }
        const result = completing && share ? JSON.stringify(body.result) : null;
        need(!result || result.length <= 160_000, 400, '回传产物过长。');
        this.finish(row, kind === 'completed' ? 'review' : kind, kind === 'completed' ? null : label, result, false);
      }
      this.event(row.id, eventId, kind, label);
      return { accepted: true };
    });
  }

  finish(row, status, error, result, serverEvent = true) {
    const time = this.now();
    this.run('UPDATE runs SET status=?,error=?,result=?,updated_at=?,lease_until=NULL WHERE id=?', status, error, result, time, row.id);
    this.run('UPDATE tasks SET status=?,updated_at=? WHERE run_id=?', status, time, row.id);
    if (serverEvent && error && !this.get('SELECT 1 FROM events WHERE run_id=? AND event_id=?', row.id, 'terminal')) {
      this.event(row.id, 'terminal', status, error);
    }
  }

  expire() {
    const rows = this.all("SELECT * FROM runs WHERE status IN ('claimed','running') AND lease_until<=?", this.now());
    if (!rows.length) return false;
    this.transaction(() => {
      for (const r of rows) this.finish(r, 'interrupted', '设备连接超时，等待核对本机记录后重派。', null);
    });
    return true;
  }

  cancel(id) {
    this.transaction(() => {
      const t = this.taskRow(id);
      need(activeRun.includes(t.status), 409, '当前任务无法取消。');
      this.finish(this.runRow(t.run_id), 'cancelled', '派单人已取消本次尝试。', null);
    });
  }

  archive(id, text) {
    const review = field(text, '复核记录', 1200);
    this.transaction(() => {
      const t = this.taskRow(id);
      need(t.status === 'review', 409, '请等待交付后复核。');
      this.run("UPDATE tasks SET status='archived',review=?,updated_at=? WHERE id=?", review, this.now(), id);
      this.event(t.run_id, 'archive', 'archived', '研究者已复核归档');
    });
  }
}
