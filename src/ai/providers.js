const { DORO_SYSTEM_PROMPT } = require('./persona');

function trimMessages(messages, maxPairs = 14) {
  const sys = messages.filter((m) => m.role === 'system');
  const rest = messages.filter((m) => m.role !== 'system');
  const keep = rest.slice(Math.max(0, rest.length - maxPairs * 2));
  return [...sys, ...keep];
}

async function chatOllama(cfg, messages) {
  const base = (cfg.ollamaBaseUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const model = cfg.ollamaModel || 'llama3.2';
  const url = `${base}/api/chat`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
      }),
    });
  } catch (err) {
    throw new Error(
      `无法连接 Ollama（${base}）。请先安装并启动 Ollama，并执行 ollama pull ${model}。详情：${err.message || err}`
    );
  }
  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(raw.slice(0, 400) || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    throw new Error(data.error || raw.slice(0, 400) || `HTTP ${res.status}`);
  }
  const text = data.message?.content;
  if (!text) {
    throw new Error('模型返回为空，请检查模型是否已下载：ollama pull ' + model);
  }
  return String(text).trim();
}

async function chatWithConfig(cfg, userMessages) {
  const systemMsg = { role: 'system', content: DORO_SYSTEM_PROMPT };
  const merged = trimMessages([systemMsg, ...userMessages]);
  return chatOllama(cfg, merged);
}

module.exports = {
  chatWithConfig,
  trimMessages,
};
