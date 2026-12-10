import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClaimPlan, runClaimPlan } from './claim-team.mjs';
import { clean, hash } from './domain.mjs';
import { writeAtomic } from './store.mjs';

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const safeId = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const stopStatus = new Set([401, 403, 410]);
const providerNames = new Set(['local', 'codex', 'deepseek']);

export function boardOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('请输入看板的完整 HTTPS 地址。'); }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password ||
    !(url.protocol === 'https:' || url.protocol === 'http:' && localHosts.has(url.hostname))) {
    throw new Error('使用独立的 HTTPS 域名。本机测试可用回环 HTTP 地址。');
  }
  return url.origin;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

function eventData(snapshot) {
  return {
    roles: snapshot.roles.map(({ id, title, status, inputIds }) => ({ id, title, status, inputIds })),
    deliveries: snapshot.deliveries.map(({ id, from, to, state, sentAt, receivedAt }) =>
      ({ id, from, to, state, sentAt, receivedAt })),
  };
}

function resultData(snapshot) {
  return {
    kind: 'S2', provider: snapshot.provider, proposition: snapshot.proposition, scope: snapshot.scope,
    status: 'proposed',
    entries: snapshot.entries.map(({ id, title, citation }) => ({ id, title, citation })),
    roles: snapshot.roles.map(({ id, title, output }) => ({ id, title, output })),
  };
}

async function request(target, fetcher, route, payload, signal, ms = 32_000) {
  const timeout = AbortSignal.timeout(ms);
  const response = await fetcher(target.origin + '/api/device/' + route, {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + target.token },
    body: JSON.stringify(payload),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const data = await response.json();
  if (!response.ok) {
    const e = new Error(clean(data.error, 220) || '看板暂时无法接通。');
    e.status = response.status;
    throw e;
  }
  return data;
}

export class BoardConnector {
  constructor({ directory, lock, unlock, research, key, notify = () => {}, fetcher = fetch, modelFetch = fetch,
    platform = process.platform, tickerMs = 12_000, pollDelay = 600, statusDelay = 1600 }) {
    this.directory = directory;
    this.file = path.join(directory, 'connection.json');
    this.runs = path.join(directory, 'runs');
    fs.mkdirSync(this.runs, { recursive: true });
    this.lock = lock;
    this.unlock = unlock;
    this.research = research;
    this.key = key;
    this.fetcher = fetcher;
    this.modelFetch = modelFetch;
    this.platform = platform;
    this.notify = notify;
    this.tickerMs = tickerMs;
    this.pollDelay = pollDelay;
    this.statusDelay = statusDelay;
    this.phase = 'idle';
    this.message = '';
    this.connection = readJson(this.file);
    this.history = new Map();
    this.current = null;
    for (const name of fs.readdirSync(this.runs).filter(n => n.endsWith('.json') && safeId.test(n.slice(0, -5)))) {
      const item = readJson(path.join(this.runs, name));
      if (item?.job?.runId === name.slice(0, -5)) this.history.set(item.job.runId, item);
    }
  }

  view() {
    const c = this.connection;
    const runs = [...this.history.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8).map(r => ({
      id: r.job.runId, title: r.job.input.title, attempt: r.job.attempt, provider: r.job.input.provider,
      status: r.status, delivered: r.sent === r.events.length, expired: r.expired === true, updatedAt: r.updatedAt,
    }));
    return { status: this.phase, message: this.message, current: this.current?.job.input.title ?? '', runs,
      connection: c ? { origin: c.origin, name: c.name, localProjectId: c.localProjectId, project: c.project,
        providers: c.providers, share: c.share, paused: c.paused, verify: c.verify, expiresAt: c.expiresAt } : null };
  }

  readRun(id) {
    const run = this.history.get(id);
    if (!run) throw new Error('本机没有这次运行。');
    return { status: run.status, snapshot: run.snapshot ? resultData(run.snapshot) : null, hash: run.outputHash ?? '',
      message: run.events.at(-1)?.label ?? '' };
  }

  state(phase, message = '') {
    if (this.phase === phase && this.message === message) return;
    this.phase = phase;
    this.message = message;
    this.notify();
  }

  save(value) {
    writeAtomic(this.file, JSON.stringify(value, null, 2));
    this.connection = value;
  }

  async target(connection = this.connection) {
    return { origin: connection.origin, token: await this.unlock(connection.encrypted) };
  }

  async pair(form) {
    if (this.connection || this.pairing) throw new Error('请先断开上一次连接。');
    if (!this.research(form.localProjectId)) throw new Error('请先选择一个本机科研项目。');
    const origin = boardOrigin(form.origin);
    const providers = Array.isArray(form.providers) ? [...new Set(form.providers)] : ['local'];
    if (!providers.includes('local') || providers.some(p => !providerNames.has(p))) throw new Error('模型设置无效。');
    const knowledgeIds = (Array.isArray(form.knowledgeIds) ? form.knowledgeIds : []).slice(0, 8);
    const name = clean(form.name, 70);
    if (!name) throw new Error('请输入设备名称。');
    const target = { origin, token: randomBytes(32).toString('base64url') };
    this.pairing = true;
    try {
      // Seal before contacting the server so a locked credential store never consumes a pairing code.
      const encrypted = await this.lock(target.token);
      const result = await request(target, this.fetcher, 'pair', {
        code: form.code, name, platform: this.platform, providers, share: form.allowResults ? 'result' : 'status',
      });
      this.save({ origin, encrypted, name, localProjectId: form.localProjectId, providers, knowledgeIds,
        project: result.project, share: result.share, verify: result.verify, expiresAt: result.expiresAt, paused: false });
    } finally {
      this.pairing = false;
    }
    this.state('pending', '请在网页核对设备和数字后确认。');
    this.start();
  }

  start() {
    if (!this.connection || this.loopPromise) return;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.loopPromise = this.listen(signal).catch(error => {
      if (!signal.aborted) this.state('error', clean(error.message, 200) || '设备连接失败。');
    }).finally(() => { this.loopPromise = null; });
  }

  stop() {
    this.controller?.abort();
  }

  async pause(paused) {
    if (!this.connection?.id) throw new Error('先在网页确认设备。');
    this.save({ ...this.connection, paused });
    this.notify();
    try {
      await request(await this.target(), this.fetcher, 'heartbeat', { paused }, this.controller?.signal, 4000);
      this.state(paused ? 'paused' : 'online');
    } catch {
      this.state('offline', '接单设置已保存。设备正在重连。');
    }
    if (!this.loopPromise) this.start();
  }

  async disconnect() {
    if (!this.connection || this.pairing) return;
    this.stop();
    await this.loopPromise;
    try { await request(await this.target(), this.fetcher, 'leave', {}, undefined, 3500); } catch {}
    this.save(null);
    this.state('idle', '设备已在本机断开。');
  }

  persist(record) {
    record.updatedAt = Date.now();
    writeAtomic(path.join(this.runs, record.job.runId + '.json'), JSON.stringify(record, null, 2));
    this.history.set(record.job.runId, record);
  }

  async listen(signal) {
    const target = await this.target();
    let initialized = false;
    while (!signal.aborted) {
      try {
        if (!initialized) {
          const info = await request(target, this.fetcher, 'status', {}, signal);
          if (info.status === 'pending') {
            this.state('pending', '请在网页核对设备和数字后确认。');
            await delay(this.statusDelay, undefined, { signal });
            continue;
          }
          if (this.connection.id !== info.id) this.save({ ...this.connection, id: info.id, verify: '', expiresAt: null });
          await request(target, this.fetcher, 'heartbeat', { paused: this.connection.paused }, signal);
          await this.recover(target, signal);
          initialized = true;
        }
        const { paused } = this.connection;
        this.state(paused ? 'paused' : 'online');
        if (paused) {
          await delay(this.tickerMs, undefined, { signal });
          await request(target, this.fetcher, 'heartbeat', { paused: this.connection.paused }, signal);
          continue;
        }
        const { job } = await request(target, this.fetcher, 'next', {}, signal);
        if (job) await this.runJob(target, job, signal);
        else await delay(this.pollDelay, undefined, { signal });
      } catch (error) {
        if (signal.aborted) return;
        if (stopStatus.has(error.status)) return this.state('revoked', error.message);
        initialized = false;
        this.state('offline', '与看板的连接中断。正在重连。');
        await delay(2200, undefined, { signal }).catch(() => {});
      }
    }
  }

  add(record, kind, label, extra = {}) {
    record.events.push({ eventId: 'client-' + (record.events.length + 1), kind, label, ...extra });
    this.persist(record);
    this.notify();
  }

  async flush(target, record, signal) {
    while (record.sent < record.events.length) {
      const event = record.events[record.sent];
      try {
        await request(target, this.fetcher, 'runs/' + record.job.runId + '/events', { ...event, lease: record.job.lease }, signal, 6000);
      } catch (error) {
        if (error.status === 409 || stopStatus.has(error.status)) {
          record.expired = true;
          this.persist(record);
        }
        throw error;
      }
      record.sent += 1;
      this.persist(record);
    }
    this.notify();
  }

  async recover(target, signal) {
    for (const r of this.history.values()) {
      if (r.deviceId !== this.connection.id || r.origin !== target.origin || r.expired) continue;
      if (r.status === 'running') {
        r.status = 'interrupted';
        this.add(r, 'interrupted', '桌面应用已重启。可在网页重新派发。');
      }
      try { await this.flush(target, r, signal); }
      catch (error) { if (!r.expired) throw error; }
    }
  }

  async runJob(target, job, signal) {
    if (!safeId.test(job?.runId) || job.projectId !== this.connection.project.id ||
      !['check', 'research'].includes(job.kind) || typeof job.input?.title !== 'string') {
      throw new Error('收到无法识别的任务。');
    }
    const record = { job, deviceId: this.connection.id, origin: target.origin, status: 'running', events: [], sent: 0 };
    this.current = record;
    const work = new AbortController();
    const leaseCheck = new AbortController();
    const execution = AbortSignal.any([signal, work.signal]);
    const monitor = AbortSignal.any([signal, leaseCheck.signal]);
    const renew = this.watchLease(target, record, monitor, work);
    let transmit = Promise.resolve();
    const scheduleFlush = () => {
      transmit = transmit.then(async () => {
        if (record.expired || signal.aborted) return;
        try { await this.flush(target, record, signal); }
        catch (error) { if (record.expired) work.abort(error); }
      });
    };
    try {
      this.add(record, 'running', '本机已开始执行。');
      scheduleFlush();
      if (job.kind === 'research') {
        if (this.connection.paused) throw new Error('本机暂停了新任务。可继续接单后重派。');
        await this.execute(record, execution, scheduleFlush);
      } else {
        execution.throwIfAborted();
        record.status = 'completed';
        this.add(record, 'completed', '设备已完成领单与回执测试。');
      }
    } catch (error) {
      record.status = execution.aborted ? 'interrupted' : 'failed';
      const message = execution.aborted ? '本机已停止此尝试。' : clean(error.message, 140) || '设备执行失败。';
      this.add(record, record.status, message);
    } finally {
      scheduleFlush();
      try {
        await transmit;
        if (!record.expired && !signal.aborted && record.sent < record.events.length) await this.flush(target, record, signal);
      } finally {
        leaseCheck.abort();
        await renew;
        this.current = null;
        this.notify();
      }
    }
  }

  async watchLease(target, record, signal, work) {
    let until = Date.now() + record.job.leaseMs;
    while (!signal.aborted) {
      try {
        await delay(this.tickerMs, undefined, { signal });
        await request(target, this.fetcher, 'runs/' + record.job.runId + '/renew',
          { lease: record.job.lease }, signal, 5000);
        until = Date.now() + record.job.leaseMs;
      } catch (error) {
        if (signal.aborted) break;
        if (error.status === 409 || stopStatus.has(error.status) || Date.now() >= until) {
          work.abort(error);
          break;
        }
      }
    }
  }

  async execute(record, signal, onSnapshot) {
    const job = record.job;
    const info = this.research(this.connection.localProjectId);
    if (!info) throw new Error('本机绑定的科研项目已不存在。');
    const { proposition, scope, max, provider, share, allowModel } = job.input;
    if (!this.connection.providers.includes(provider) || (provider !== 'local' && allowModel !== true) ||
      !['status', 'result'].includes(share) || (share === 'result' && this.connection.share !== 'result')) {
      throw new Error('当前任务超出本机已允许的模型或回传范围。');
    }
    const plan = createClaimPlan(info.project, info.state, { proposition, scope, max,
      knowledgeIds: provider === 'local' ? this.connection.knowledgeIds : [] });
    let previous = '';
    const snapshot = await runClaimPlan(plan, {
      provider, config: info.state.settings, fetch: this.modelFetch,
      key: provider === 'deepseek' ? await this.key?.() : '', signal,
      commit: snap => {
        const progress = eventData(snap);
        const current = progress.roles.find(role => role.status === 'working');
        const done = progress.roles.filter(role => role.status === 'done').length;
        record.snapshot = snap;
        const label = current ? current.title + ' 正在处理' : done + ' / ' + progress.roles.length + ' 个角色已完成';
        if (previous === label) return;
        previous = label;
        this.add(record, 'progress', label, { progress });
        onSnapshot();
      },
    });
    signal.throwIfAborted();
    const output = resultData(snapshot);
    record.snapshot = snapshot;
    record.status = 'completed';
    record.outputHash = hash(JSON.stringify(output));
    this.add(record, 'completed', '角色交付完成，等待研究者复核。',
      share === 'result' ? { result: { ...output, sha256: record.outputHash } } : {});
  }
}

