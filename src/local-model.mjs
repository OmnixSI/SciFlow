// The research model is chosen per project. Only the user's installed service
// can supply it. SciFlow never starts a server or downloads weights on startup.
import http from 'node:http';

const ports = new Set([1234, 8080, 9931, 11434]);
const limit = 1024 * 1024;
const invalid = '请选用本机模型服务并填写本机已加载的模型 ID。';

export function localTarget(form) {
  const model = typeof form?.model === 'string' ? form.model.trim() : '';
  if (!['string','number'].includes(typeof form?.port) || !ports.has(Number(form.port)) ||
      String(Number(form.port))!==String(form.port) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,139}$/.test(model) || /:cloud(?:$|-)|-cloud(?:$|:)|\.\.|\/\//i.test(model)) {
    throw new Error(invalid);
  }
  return { port: Number(form.port), model };
}

export function modelLabel(project, settings) {
  if (project.provider === 'loopback') {
    const {port, model} = localTarget(project.inference);
    return model + ' · 127.0.0.1:' + port;
  }
  return project.provider === 'deepseek' ? settings.model :
    project.provider === 'codex' ? 'Codex CLI' : '本机规则';
}

export function projectConfig(project, settings) {
  return project.provider === 'loopback' ? {inference: localTarget(project.inference)} : settings;
}

// Do not inherit Chromium/system proxies, authentication, cookies or redirects.
// Only talk to IPv4 loopback via a fresh direct socket, even on managed networks.
function direct(port, path, body, signal) {
  return new Promise((resolve,reject) => {
    const bytes = body && Buffer.from(JSON.stringify(body));
    const request = http.request({ hostname:'127.0.0.1', family:4, port, path,
      agent:new http.Agent({keepAlive:false, proxyEnv:{}}), signal,
      method:bytes ? 'POST' : 'GET',
      headers:bytes ? { 'Content-Type':'application/json', 'Content-Length':bytes.length } : {},
    }, res => {
      const chunks = [];
      let size = 0;
      if (res.statusCode !== 200) {
        reject(new Error('本机模型返回 HTTP ' + res.statusCode + '。请核对服务和模型上下文长度。'));
        res.destroy();
        return;
      }
      res.on('error', () => reject(new Error('本机模型响应中断。')));
      res.on('data', chunk => {
        size += chunk.length;
        if (size > limit) {
          reject(new Error('本机模型响应超过 1 MiB。'));
          res.destroy();
        } else chunks.push(chunk);
      });
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new Error('本机模型未返回 JSON 响应。')); }
      });
    });
    request.once('error', () => reject(signal.aborted ? signal.reason :
      new Error('无法连接本机模型。请检查服务、端口和已加载的模型 ID。')));
    request.end(bytes || undefined);
  });
}

export async function localCompletion(config, prompt, signal, send = direct, maxTokens = 4096) {
  const {port,model} = localTarget(config);
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(360000)]);
  timeout.throwIfAborted();
  // Verify the selected ID before each request, not only during pairing.
  const available = await send(port,'/v1/models',null,AbortSignal.any([timeout,AbortSignal.timeout(7000)]));
  if (!Array.isArray(available?.data) || !available.data.some(item => item?.id === model)) {
    throw new Error('本机未列出所选模型，本次未发送研究内容。请先加载模型并核对完整 ID。');
  }
  timeout.throwIfAborted();
  const answer = await send(port,'/v1/chat/completions',{
    model, messages:[{role:'user',content:prompt}], temperature:0.2,
    response_format:{type:'json_object'}, max_tokens:maxTokens, stream:false,
  },timeout);
  timeout.throwIfAborted();
  const choice = answer?.choices?.[0];
  if (!choice || typeof choice.message?.content !== 'string' || !choice.message.content.trim() ||
      choice.finish_reason === 'length' || choice.message.tool_calls?.length) {
    throw new Error('本机模型没有返回完整的文本回答。请使用支持 JSON 的对话模型。');
  }
  return choice.message.content;
}
