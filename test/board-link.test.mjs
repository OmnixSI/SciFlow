import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { newProject } from '../src/domain.mjs';
import { BoardConnector, boardOrigin } from '../src/board-connector.mjs';
import { BoardStore } from '../web/database.mjs';
import { startBoard } from '../web/server.mjs';

const input = {
  title: '核对风速分组与振动差异', proposition: '同测点的风速分组会影响竖向加速度 RMS 吗？',
  scope: '合成窗口，同测点与频带', share: 'result', provider: 'local', max: 4,
};

async function until(get, predicate, ms = 6000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const data = await get();
    if (predicate(data)) return data;
    await delay(35);
  }
  assert.fail('没有在规定时间内回读到预期的状态');
}

test('真实看板配对到本机 S2，回执去重，最小分享权限，服务器重开后继续核验', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-board-test-'));
  const file = path.join(tmp, 'board.sqlite');
  const password = 'Test-Only-Board!97335';
  let board = await startBoard({ port: 0, file, password, pollMs: 120 });
  const researchProject = newProject({ name: '风振教学样例', actor: '研究者', route: 'A', provider: 'local' });
  const research = {
    settings: {},
    knowledge: [{ id: 'ref-window', title: '测试窗口', citation: '示例观察行 12–20',
      text: '只允许同测点的比较。用于验证回执交接。', boundary: '合成数据' }],
  };
  let lostReceipt = false;
  const connector = new BoardConnector({
    directory: path.join(tmp, 'connector'), lock: v => Buffer.from(v).toString('base64'),
    unlock: v => Buffer.from(v, 'base64').toString(), platform: 'win32',
    research: id => id === researchProject.id ? { project: researchProject, state: research } : null,
    tickerMs: 80, pollDelay: 20, statusDelay: 25,
    fetcher: async (url, options) => {
      // The device and the web client share Node's fetch pool in this test.
      // Don't let the web client reuse a device socket across a same-port restart.
      const reply = await fetch(url, { ...options, headers: { ...options.headers, Connection: 'close' } });
      if (url.endsWith('/events') && JSON.parse(options.body).kind === 'completed' && !lostReceipt) {
        lostReceipt = true;
        await reply.text();
        throw new Error('模拟网络丢失确认');
      }
      return reply;
    },
  });
  t.after(async () => {
    connector.stop();
    await connector.loopPromise;
    await board.close();
    const target = path.resolve(tmp);
    if (path.dirname(target) === path.resolve(os.tmpdir()) && path.basename(target).startsWith('sciflow-board-test-')) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  });

  let cookie = '';
  async function api(route, data, options = {}) {
    const response = await fetch(board.origin + route, {
      method: data ? 'POST' : 'GET',
      headers: { Connection: 'close', Cookie: cookie, ...(data ? { 'Content-Type': 'application/json', Origin: board.origin } : {}), ...options.headers },
      body: data ? JSON.stringify(data) : undefined,
    });
    const json = await response.json();
    return { status: response.status, json, header: response.headers.get('set-cookie') };
  }
  const read = async id => (await api('/api/tasks/' + id)).json;
  assert.equal((await api('/api/state')).status, 401);
  assert.equal((await api('/api/login', { password }, { headers: { Origin: 'https://outside.example' } })).status, 403);
  const login = await api('/api/login', { password });
  assert.equal(login.status, 200);
  assert.match(login.header, /HttpOnly; SameSite=Strict/);
  cookie = login.header.split(';')[0];
  const project = (await api('/api/state')).json.project;
  const prefix = '/api/projects/' + project.id;
  assert.equal((await api(prefix + '/tasks', { ...input, provider: 'codex' })).status, 400);
  const created = (await api(prefix + '/tasks', input)).json.id;
  const requestId = randomUUID();
  const dispatch = (await api('/api/tasks/' + created + '/dispatch', { requestId })).json;
  assert.equal(dispatch.status, 'queued');
  assert.equal((await api('/api/tasks/' + created + '/dispatch', { requestId })).json.id, dispatch.id);
  const pairing = (await api(prefix + '/pairings', { share: 'result' })).json;
  assert.equal((await api('/api/pairings/' + pairing.id + '/confirm', {})).status, 409);
  await connector.pair({
    origin: board.origin, name: '本机测试设备', code: pairing.code, localProjectId: researchProject.id,
    providers: ['local'], knowledgeIds: ['ref-window'], allowResults: true,
  });
  const shown = (await api('/api/state')).json.pairings[0];
  assert.match(shown.verify, /^[0-9]{6}$/);
  assert.equal(connector.view().connection.verify, shown.verify);
  assert.equal((await read(created)).status, 'queued');
  assert.equal((await api('/api/pairings/' + pairing.id + '/confirm', {})).status, 200);
  const completed = await until(() => read(created), task => task.status === 'review');
  const attempt = completed.attempts[0];
  assert.equal(attempt.result.status, 'proposed');
  assert.equal(attempt.progress.roles.length, 4);
  assert.equal(attempt.progress.deliveries.length, 6);
  assert(attempt.progress.deliveries.every(rec => rec.receivedAt &&
    attempt.progress.roles.find(role => role.id === rec.to).inputIds.includes(rec.id)));
  const { sha256, ...result } = attempt.result;
  assert.equal(sha256, createHash('sha256').update(JSON.stringify(result)).digest('hex'));
  assert.equal(attempt.result.entries.length, 1);
  assert(!('excerpt' in attempt.result.entries[0]));
  assert.equal(attempt.events.filter(event => event.kind === 'completed').length, 1);
  assert(lostReceipt);
  await until(() => connector.view().runs.find(r => r.id === dispatch.id), r => r?.delivered === true);
  const localResult = connector.readRun(dispatch.id);
  assert.equal(localResult.hash, sha256);
  assert.equal((await api('/api/tasks/' + created + '/archive', { review: '已核对输入来源与反证判据。' })).status, 200);

  const paired = (await api('/api/state')).json.devices[0];
  assert.equal(paired.name, '本机测试设备');
  assert.equal((await api('/api/devices/' + paired.id + '/test', {})).status, 200);
  await until(async () => (await api('/api/state')).json.devices[0], device => device.check === 'review');

  await connector.pause(true);
  const hidden = (await api(prefix + '/tasks', { ...input, title: '仅回传状态', share: 'status' })).json.id;
  await api('/api/tasks/' + hidden + '/dispatch', { requestId: randomUUID() });
  assert.equal((await read(hidden)).status, 'queued');
  await connector.pause(false);
  const privateTask = await until(() => read(hidden), task => task.status === 'review');
  assert.equal(privateTask.attempts[0].result, null);
  assert(privateTask.attempts[0].progress.deliveries.length > 0);

  connector.stop();
  await connector.loopPromise;
  const port = board.server.address().port;
  await board.close();
  board = await startBoard({ port, file, pollMs: 120 });
  const history = await read(created);
  assert.equal(history.status, 'archived');
  assert.equal(history.attempts[0].result.sha256, sha256);
  assert.equal((await api('/api/devices/' + paired.id + '/revoke', {})).status, 200);
  connector.start();
  await until(() => connector.view(), c => c.status === 'revoked');
});

test('单租约、配对范围与过期尝试保持一致', () => {
  let time = 1_000_000;
  const db = new BoardStore({ file: ':memory:', password: 'Temp-Test-Ui-32765', now: () => time, leaseMs: 500 });
  try {
    const id = db.state().project.id;
    const code = db.issuePair(id, 'result');
    const token = randomBytes(32).toString('base64url');
    db.pair(token, { code: code.code, name: '规则机', platform: 'darwin', providers: ['local'], share: 'status' });
    db.decidePair(code.id, true);
    assert.equal(db.deviceInfo(token).share, 'status');
    const full = db.createTask(id, input);
    db.dispatch(full, randomUUID());
    assert.equal(db.claim(token), null);

    const limited = db.createTask(id, { ...input, share: 'status' });
    const run = db.dispatch(limited, randomUUID());
    const leased = db.claim(token);
    assert.equal(leased.runId, run.id);
    assert.equal(db.claim(token), null);

    time += 501;
    assert(db.expire());
    assert.throws(() => db.report(token, run.id, { lease: leased.lease, eventId: 'client-1', kind: 'completed', label: '失效的结果' }), { status: 409 });
    assert.equal(db.task(limited).status, 'interrupted');
    const retried = db.dispatch(limited, randomUUID());
    assert.equal(retried.attempt, 2);
    assert.notEqual(retried.id, run.id);
  } finally { db.db.close(); }
  assert.equal(boardOrigin('http://127.0.0.1:8787/'), 'http://127.0.0.1:8787');
  assert.throws(() => boardOrigin('http://research.example.com/'));
});
