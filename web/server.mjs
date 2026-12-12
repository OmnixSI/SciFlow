import { createServer } from 'node:http';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BoardError, BoardStore } from './database.mjs';

const publicDir = fileURLToPath(new URL('public/', import.meta.url));
const files = new Map([
  ['/', [path.join(publicDir, 'index.html'), 'text/html; charset=utf-8']],
  ['/board.css', [path.join(publicDir, 'board.css'), 'text/css; charset=utf-8']],
  ['/board.mjs', [path.join(publicDir, 'board.mjs'), 'text/javascript; charset=utf-8']],
  ['/favicon.svg', [path.join(publicDir, 'favicon.svg'), 'image/svg+xml']],
  ['/sciflow-pigeon.png', [path.join(publicDir, 'sciflow-pigeon.png'), 'image/png']],
  ['/fonts/HarmonyOS_Sans_SC_Black.ttf', [fileURLToPath(new URL('../ui/fonts/HarmonyOS_Sans_SC_Black.ttf', import.meta.url)), 'font/ttf']],
]);
const loopback = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const maxBody = 768 * 1024;
const cookieName = 'sciflow_session';
const policy = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
  "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'";

function json(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(data));
}

async function body(req) {
  if (!/\bapplication\/json\b/i.test(req.headers['content-type'] || '')) {
    throw new BoardError(415, '请求必须使用 JSON。');
  }
  if (Number(req.headers['content-length']) > maxBody) throw new BoardError(413, '请求内容太长。');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > maxBody) throw new BoardError(413, '请求内容太长。');
    chunks.push(c);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
    return data;
  } catch {
    throw new BoardError(400, '请求格式有误。');
  }
}

function browserToken(req) {
  const component = (req.headers.cookie ?? '').split(';').map(v => v.trim()).find(v => v.startsWith(cookieName + '='));
  return component?.slice(cookieName.length + 1) ?? '';
}

function deviceToken(req) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '');
  if (!match) throw new BoardError(401, '设备缺少有效凭证。');
  return match[1];
}

function leaseToken(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new BoardError(400, '租约格式无效。');
  return value;
}

function originOf(value) {
  const u = new URL(value);
  if (u.pathname !== '/' || u.search || u.hash || u.username || u.password ||
    !(u.protocol === 'https:' || u.protocol === 'http:' && loopback.has(u.hostname))) {
    throw new Error('SCIFLOW_PUBLIC_URL 必须是无路径的 HTTPS 域名，或用于本机的 HTTP 地址。');
  }
  return u.origin;
}

function throttle() {
  const windows = new Map();
  return (key, limit) => {
    const now = Date.now();
    if (windows.size > 256) {
      for (const [k, v] of windows) if (v.until <= now) windows.delete(k);
    }
    const entry = windows.get(key);
    const state = entry?.until > now ? entry : { count: 0, until: now + 60_000 };
    if (state.count >= limit || windows.size >= 4096 && !entry) throw new BoardError(429, '操作过于频繁。请稍后再试。');
    state.count += 1;
    windows.set(key, state);
  };
}

function waitForQueue(pulse, res, ms) {
  return new Promise(resolve => {
    const end = () => {
      clearTimeout(timer);
      pulse.off('change', end);
      res.off('close', end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    pulse.once('change', end);
    res.once('close', end);
    if (res.destroyed) end();
  });
}

export async function startBoard(options = {}) {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 8787;
  const isLoopback = loopback.has(host);
  const explicitOrigin = options.publicUrl ? originOf(options.publicUrl) : null;
  if (!isLoopback && !explicitOrigin?.startsWith('https://')) {
    throw new Error('对外监听需设置 HTTPS 的 SCIFLOW_PUBLIC_URL，由反向代理终结 TLS。');
  }
  const db = new BoardStore({
    file: options.file ?? path.resolve('data', 'sciflow.sqlite'), password: options.password,
    name: options.projectName, now: options.now, leaseMs: options.leaseMs, onlineMs: options.onlineMs,
  });
  const clients = new Set();
  const polling = new Set();
  const pulse = new EventEmitter().setMaxListeners(0);
  const rate = throttle();
  let origin, closing = false;
  const changed = () => {
    pulse.emit('change');
    for (const client of clients) {
      if (!db.member(client.token) || client.res.writableLength > 100_000) client.res.end();
      else client.res.write('event: refresh\ndata: changed\n\n');
    }
  };

  async function deviceApi(req, res, route) {
    const token = deviceToken(req);
    if (route === '/api/device/pair') {
      rate('pair:all', 90);
      rate('pair:' + req.socket.remoteAddress, 30);
      const info = db.pair(token, await body(req));
      changed();
      return json(res, 201, info);
    }
    if (route === '/api/device/leave') {
      db.leave(token);
      changed();
      return json(res, 200, { ok: true });
    }
    if (route === '/api/device/status') return json(res, 200, db.deviceInfo(token));
    if (route === '/api/device/heartbeat') {
      const data = await body(req);
      const before = db.device(token);
      const after = db.touch(token, data.paused);
      if (!before.last_seen || before.paused !== after.paused || db.now() - before.last_seen >= db.onlineMs) changed();
      return json(res, 200, { ok: true });
    }
    if (route === '/api/device/next') {
      if (polling.has(token)) throw new BoardError(409, '这台设备已有正在等待的领单请求。');
      if (polling.size >= 200) throw new BoardError(503, '当前等待连接较多。请稍后重试。');
      polling.add(token);
      try {
        if (db.expire()) changed();
        let job = db.claim(token);
        if (!job) {
          await waitForQueue(pulse, res, options.pollMs ?? 22_000);
          if (res.destroyed || closing) return;
          if (db.expire()) changed();
          job = db.claim(token);
        }
        if (job) changed();
        return json(res, 200, { job });
      } finally {
        polling.delete(token);
      }
    }
    const run = /^\/api\/device\/runs\/([a-z0-9-]+)\/(renew|events)$/.exec(route);
    if (run) {
      const data = await body(req);
      data.lease = leaseToken(data.lease);
      if (run[2] === 'renew') {
        db.renew(token, run[1], data.lease);
        return json(res, 200, { ok: true });
      }
      const result = db.report(token, run[1], data);
      changed();
      return json(res, 200, result);
    }
    throw new BoardError(404, '设备接口不存在。');
  }

  async function browserApi(req, res, url) {
    const route = url.pathname;
    const write = req.method === 'POST';
    const token = browserToken(req);
    if (write && req.headers.origin !== origin) throw new BoardError(403, '请求来源与配置的看板地址不一致。');
    const secure = origin.startsWith('https:') ? '; Secure' : '';
    const cookie = value => cookieName + '=' + value + '; Path=/; HttpOnly; SameSite=Strict' + secure;
    if (write && route === '/api/login') {
      rate('login:all', 30);
      rate('login:' + req.socket.remoteAddress, 12);
      const login = db.login((await body(req)).password);
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie(login) + '; Max-Age=43200' });
    }
    if (!db.member(token)) throw new BoardError(401, '请先登录工作区。');
    if (write && route === '/api/logout') {
      db.logout(token);
      changed();
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie('') + '; Max-Age=0' });
    }
    if (!write && route === '/api/state') return json(res, 200, db.state(url.searchParams.get('project')));
    if (!write && route === '/api/stream') {
      if (clients.size >= 100) throw new BoardError(503, '同时打开的看板较多。');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-cache' });
      const client = { res, token };
      clients.add(client);
      res.once('close', () => clients.delete(client));
      return res.write('event: refresh\ndata: connected\n\n');
    }
    if (write && route === '/api/projects') {
      const row = db.createProject((await body(req)).name);
      changed();
      return json(res, 201, row);
    }
    const project = /^\/api\/projects\/([a-z0-9-]+)\/(tasks|pairings)$/.exec(route);
    if (write && project) {
      const data = await body(req);
      const result = project[2] === 'pairings' ? db.issuePair(project[1], data.share) : { id: db.createTask(project[1], data) };
      changed();
      return json(res, 201, result);
    }
    const pair = /^\/api\/pairings\/([a-z0-9-]+)\/(confirm|reject)$/.exec(route);
    if (write && pair) {
      db.decidePair(pair[1], pair[2] === 'confirm');
      changed();
      return json(res, 200, { ok: true });
    }
    const device = /^\/api\/devices\/([a-z0-9-]+)\/(revoke|test)$/.exec(route);
    if (write && device) {
      const result = device[2] === 'revoke' ? db.revoke(device[1]) : db.testDevice(device[1]);
      changed();
      return json(res, 200, { ok: true, runId: result });
    }
    const access = /^\/api\/tasks\/([a-z0-9-]+)\/(grant|revoke-grant|proposal)$/.exec(route);
    if (access && write) {
      const data = await body(req);
      let result;
      if (access[2] === 'grant') result = db.grantAgent(access[1],data.mode);
      else if (access[2] === 'revoke-grant') db.revokeAgent(access[1]);
      else db.decideProposal(access[1],data.id,data.accept);
      changed();
      return json(res,200,result ?? { ok:true });
    }
    const task = /^\/api\/tasks\/([a-z0-9-]+)(?:\/(dispatch|cancel|archive))?$/.exec(route);
    if (task && !write && !task[2]) return json(res, 200, db.task(task[1]));
    if (task && write && task[2]) {
      const data = await body(req);
      let result = { ok: true };
      if (task[2] === 'dispatch') result = db.dispatch(task[1], data.requestId);
      else if (task[2] === 'cancel') db.cancel(task[1]);
      else db.archive(task[1], data.review);
      changed();
      return json(res, 200, result);
    }
    throw new BoardError(404, '看板接口不存在。');
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', policy);
    try {
      const url = new URL(req.url, origin);
      const route = url.pathname;
      if (req.method === 'GET' && route === '/healthz') {
        db.get('SELECT 1');
        return json(res, 200, { ok: true });
      }
      if (route === '/api/task-tool') {
        if (req.method !== 'POST') throw new BoardError(405,'工具接口仅支持 POST。');
        rate('agent:'+req.socket.remoteAddress,120);
        const token = deviceToken(req);
        const { name, args } = await body(req);
        const result = db.agentTool(token,name,args);
        if (name === 'task_suggest') changed();
        return json(res,200,result);
      }
      if (route.startsWith('/api/device/')) {
        if (req.method !== 'POST') throw new BoardError(405, '设备接口仅支持 POST。');
        return await deviceApi(req, res, route);
      }
      if (route.startsWith('/api/')) {
        if (!['GET', 'POST'].includes(req.method)) throw new BoardError(405, '请求方法无效。');
        return await browserApi(req, res, url);
      }
      const file = files.get(route);
      if (!file || !['GET', 'HEAD'].includes(req.method)) return json(res, 404, { error: '页面不存在。' });
      const stat = fs.statSync(file[0]);
      res.writeHead(200, { 'Content-Type': file[1], 'Content-Length': stat.size,
        'Cache-Control': route.startsWith('/fonts/') ? 'public, max-age=86400' : 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(file[0]);
      stream.on('error', () => res.destroy());
      res.once('close', () => stream.destroy());
      return stream.pipe(res);
    } catch (error) {
      if (res.destroyed || res.headersSent) return res.end();
      if (!(error instanceof BoardError)) console.error('SciFlow board:', String(error.message).slice(0, 180));
      return json(res, error.status ?? 500, { error: error.status ? error.message : '服务器无法完成这项操作。' });
    }
  }

  const server = createServer({ requestTimeout: 35_000, headersTimeout: 12_000 }, handle);
  try {
    server.listen(port, host);
    await once(server, 'listening');
  } catch (error) {
    db.db.close();
    throw error;
  }
  origin = explicitOrigin ?? 'http://' + (host === '::1' ? '[::1]' : host) + ':' + server.address().port;
  const timer = setInterval(() => { if (db.expire()) changed(); }, 3000);
  const heartbeats = setInterval(() => {
    for (const client of clients) {
      if (!db.member(client.token) || client.res.writableLength > 100_000) client.res.end();
      else client.res.write(': alive\n\n');
    }
  }, 15_000);
  const close = async () => {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    clearInterval(heartbeats);
    pulse.emit('change');
    for (const client of clients) client.res.end();
    const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeIdleConnections();
    await closed;
    db.db.close();
  };
  return { close, server, origin };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const board = await startBoard({
    host: process.env.SCIFLOW_HOST, port: process.env.SCIFLOW_PORT ? Number(process.env.SCIFLOW_PORT) : undefined,
    publicUrl: process.env.SCIFLOW_PUBLIC_URL,
    password: process.env.SCIFLOW_ADMIN_PASSWORD, projectName: process.env.SCIFLOW_PROJECT_NAME,
    file: path.resolve(process.env.SCIFLOW_DATA_DIR ?? 'data', 'sciflow.sqlite'),
  });
  delete process.env.SCIFLOW_ADMIN_PASSWORD;
  console.log('SciFlow 看板：' + board.origin);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => board.close().catch(console.error));
}

