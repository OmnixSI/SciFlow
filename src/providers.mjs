import { localCompletion } from './local-model.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { clean } from './domain.mjs';

export function localCliDirectories(platform = process.platform, env = process.env, home = os.homedir()) {
  const filesystem = platform === 'win32' ? path.win32 : path.posix;
  const inherited = (env.PATH ?? env.Path ?? '').split(filesystem.delimiter).filter(dir => filesystem.isAbsolute(dir));
  const extras = platform === 'darwin' ? [
    filesystem.join(home, '.local', 'bin'), filesystem.join(home, '.npm-global', 'bin'),
    '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin',
  ] : platform === 'win32' ? [filesystem.join(home, '.local', 'bin')] : [
    filesystem.join(home, '.local', 'bin'), '/usr/local/bin', '/usr/bin',
  ];
  return [...new Set([...inherited, ...extras])];
}

function firstExecutable(candidates) {
  return candidates.find(candidate => {
    if (!candidate || !path.isAbsolute(candidate)) return false;
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return fs.statSync(candidate).isFile();
    } catch { return false; }
  });
}

const npmWindows = () => path.join(process.env.APPDATA ?? '', 'npm', 'node_modules');

export function findCodex(override = '') {
  const executable = process.platform === 'win32' ? 'codex.exe' : 'codex';
  const architecture = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const npmBinary = path.join(npmWindows(), '@openai', 'codex', 'node_modules', '@openai',
    'codex-win32-' + process.arch, 'vendor', architecture + '-pc-windows-msvc', 'bin', executable);
  return firstExecutable([override, ...(process.platform === 'win32' ? [npmBinary] : []),
    ...localCliDirectories().map(dir => path.join(dir, executable))]);
}

function findClaude() {
  const windows = process.platform === 'win32';
  const executable = windows ? 'claude.exe' : 'claude';
  const directories = localCliDirectories();
  const packagePath = path.join(npmWindows(), '@anthropic-ai', 'claude-code');
  const native = firstExecutable([...directories.map(dir => path.join(dir, executable)),
    ...(windows ? [path.join(packagePath, 'bin', executable)] : [])]);
  if (native) return { file: native, args: [] };
  if (!windows) return null;
  const node = firstExecutable(directories.map(dir => path.join(dir, 'node.exe')));
  const script = path.join(packagePath, 'cli.js');
  return node && fs.existsSync(script) ? { file: node, args: [script] } : null;
}

function cli(file, args, cwd, stdin, signal) {
  const visibleEnvironment = ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'USERPROFILE', 'HOME',
    'APPDATA', 'LOCALAPPDATA', 'ProgramFiles', 'ProgramData', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR',
    'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY'];
  const env = Object.fromEntries(visibleEnvironment.filter(name => process.env[name] !== undefined)
    .map(name => [name, process.env[name]]));
  const directories = localCliDirectories();
  if (process.platform !== 'win32') directories.unshift(path.dirname(file));
  env.PATH = directories.join(path.delimiter);
  return new Promise((resolve, reject) => {
    const process = spawn(file, args, { cwd, env, windowsHide: true, signal, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    process.stdout.setEncoding('utf8');
    process.stderr.setEncoding('utf8');
    process.stdout.on('data', text => {
      stdout += text;
      if (stdout.length > 1024 * 1024) process.kill();
    });
    process.stderr.on('data', text => { stderr = (stderr + text).slice(-8000); });
    process.stdin.on('error', () => {});
    process.on('error', reject);
    process.on('close', code => resolve({ code, stdout, stderr }));
    process.stdin.end(stdin);
  });
}

function codexFailure(output) {
  if (/429|rate.limit|usage limit/i.test(output)) return 'Codex 暂时达到使用限制。';
  if (/401|not logged in|unauthorized/i.test(output)) return 'Codex 登录不可用，请先在本机完成 codex login。';
  if (/sandbox|configuration|invalid value/i.test(output)) return '本机 Codex CLI 无法使用所需的只读配置。请更新 CLI 后再试。';
  return 'Codex 未返回有效内容。请检查网络或本机 CLI 状态。';
}

export async function codexStatus(config, signal) {
  const file = findCodex(config.codex);
  if (!file) return { ok: false, message: '未发现本机 Codex CLI。请安装官方 CLI，或选择它的可执行文件。' };
  const result = await cli(file, ['-c', 'cli_auth_credentials_store="auto"', 'login', 'status'],
    os.tmpdir(), '', AbortSignal.any([signal, AbortSignal.timeout(12000)]));
  const ok = result.code === 0 && /using ChatGPT/i.test(result.stdout + result.stderr);
  return { ok, message: ok ? '本机 Codex CLI 已通过 ChatGPT 登录。' : '请用 ChatGPT 账号完成本机 Codex CLI 登录。' };
}

export async function claudeStatus(signal) {
  const command = findClaude();
  if (!command) return '未发现 Claude Code。请在终端安装官方客户端后再检查。';
  const result = await cli(command.file, [...command.args, 'auth', 'status', '--json'],
    os.tmpdir(), '', AbortSignal.any([signal, AbortSignal.timeout(12000)]));
  let status;
  try { status = JSON.parse(result.stdout); }
  catch { return 'Claude Code 未返回登录状态，请在终端运行 claude auth status。'; }
  if (!status.loggedIn) return '请在官方 Claude Code 客户端完成登录。';
  if (status.authMethod === 'claude.ai') return '本机 Claude Code 已通过 Claude 账号登录，可交接任务。';
  return '已检测到 Claude Code 登录。若要使用订阅，请在官方客户端确认登录方式。';
}

async function codex(config, prompt, signal) {
  const status = await codexStatus(config, signal);
  if (!status.ok) throw new Error(status.message);
  const file = findCodex(config.codex);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-turn-'));
  try {
    const output = await cli(file, ['exec', '--ephemeral', '--ignore-user-config', '--ignore-rules',
      '--skip-git-repo-check', '--sandbox', 'read-only', '--disable', 'shell_tool',
      '--disable', 'hooks', '--disable', 'unified_exec', '--disable', 'apps', '--disable', 'plugins',
      '--disable', 'memories', '--disable', 'multi_agent', '--disable', 'multi_agent_v2',
      '-c', 'approval_policy="never"',
      '-c', 'web_search="disabled"', '-c', 'model_provider="openai"',
      '-c', 'cli_auth_credentials_store="auto"', '--json', '--color', 'never', '-'],
    scratch, prompt, AbortSignal.any([signal, AbortSignal.timeout(150000)]));
    if (output.code !== 0) throw new Error(codexFailure(output.stderr + output.stdout));
    const events = output.stdout.split('\n').flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
    const message = events.findLast(event => event.type === 'item.completed' && event.item?.type === 'agent_message')?.item.text;
    if (!message) throw new Error(codexFailure(output.stderr));
    return message;
  } finally {
    // The CLI cwd contains only a private, empty scratch directory.
    try { fs.rmdirSync(scratch); } catch {}
  }
}

async function deepseek(fetcher, config, key, prompt, signal) {
  if (!key) throw new Error('请先在模型连接中配置 DeepSeek API Key。');
  const response = await fetcher('https://api.deepseek.com/chat/completions', {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({ model: config.model || 'deepseek-flash', messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' }, max_tokens: config.maxOutputTokens ?? 5500, thinking: { type: 'disabled' }, stream: false }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
  });
  if (!response.ok) throw new Error('DeepSeek 连接失败（HTTP ' + response.status + '）。');
  const decoded = await response.json();
  const text = decoded.choices?.[0]?.message?.content;
  if (!text) throw new Error('DeepSeek 未返回有效内容。');
  return text;
}

export function asJson(text) {
  const source = clean(text, 80000).replace(/^```(?:json)?\s*|\s*```$/gi, '');
  let result;
  try { result = JSON.parse(source); } catch { throw new Error('模型没有返回可恢复的 JSON。可再次运行该会话。'); }
  if (!result || Array.isArray(result) || typeof result !== 'object') throw new Error('模型响应格式有误。');
  return result;
}

export async function askProvider(provider, fetcher, config, key, prompt, signal) {
  if (provider === 'loopback') return asJson(await localCompletion(config.inference, prompt, signal, undefined, config.maxOutputTokens));
  if (provider === 'codex') return asJson(await codex(config, prompt, signal));
  if (provider === 'deepseek') return asJson(await deepseek(fetcher, config, key, prompt, signal));
  throw new Error('请先选择模型连接。');
}

export async function checkProvider(provider, fetcher, config, key, signal) {
  if (provider === 'local') return '本地流程可用。';
  const result = await askProvider(provider, fetcher, config, key,
    '这是 SciFlow 连接测试，无研究资料。你只需输出有效 JSON 对象 {"sciflow":"ready"}。', signal);
  if (result.sciflow !== 'ready') throw new Error('已连接，响应未通过格式检查。');
  if (provider === 'loopback') return '本机模型连接与结构化响应已验证。';
  return provider === 'codex' ? 'ChatGPT 连接与结构化响应已验证。' : 'DeepSeek 连接与结构化响应已验证。';
}
