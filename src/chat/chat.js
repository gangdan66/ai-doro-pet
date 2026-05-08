const logEl = document.getElementById('log');
const inputEl = document.getElementById('input');

let history = [];

function appendMsg(role, text, isError = false) {
  const wrap = document.createElement('div');
  wrap.className = `msg ${isError ? 'err' : role}`;
  const who = document.createElement('div');
  who.className = 'who';
  who.textContent = role === 'user' ? '你' : isError ? '错误' : 'Doro';
  const body = document.createElement('div');
  body.textContent = text;
  wrap.appendChild(who);
  wrap.appendChild(body);
  logEl.appendChild(wrap);
  logEl.scrollTop = logEl.scrollHeight;
}

function readFormIntoPartial() {
  const mirror = parseInt(document.getElementById('mirrorChars').value, 10);
  return {
    ollamaBaseUrl: document.getElementById('ollamaBase').value.trim(),
    ollamaModel: document.getElementById('ollamaModel').value.trim(),
    aiMirrorBubbleMaxChars: Number.isFinite(mirror) ? mirror : 0,
  };
}

function applySettings(s) {
  document.getElementById('ollamaBase').value = s.ollamaBaseUrl || 'http://127.0.0.1:11434';
  document.getElementById('ollamaModel').value = s.ollamaModel || 'llama3.2';
  document.getElementById('mirrorChars').value = String(s.aiMirrorBubbleMaxChars ?? 72);
}

async function send() {
  const text = inputEl.value.trim();
  if (!text) {
    return;
  }
  inputEl.value = '';
  appendMsg('user', text);
  history.push({ role: 'user', content: text });

  const btnSend = document.getElementById('btn-send');
  btnSend.disabled = true;
  try {
    const reply = await window.doroChat.sendChat(history);
    appendMsg('assistant', reply);
    history.push({ role: 'assistant', content: reply });
  } catch (e) {
    appendMsg('assistant', e.message || String(e), true);
    history.pop();
  } finally {
    btnSend.disabled = false;
    inputEl.focus();
  }
}

document.getElementById('btn-send').addEventListener('click', send);
inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});

document.getElementById('btn-clear').addEventListener('click', () => {
  history = [];
  logEl.innerHTML = '';
});

document.getElementById('btn-save-cfg').addEventListener('click', () => {
  window.doroChat.saveSettings(readFormIntoPartial());
  appendMsg('assistant', '设置已保存（写入 config.json）');
});

document.getElementById('link-ollama').addEventListener('click', () => {
  window.doroChat.openExternal('https://ollama.com');
});

(async function init() {
  const s = await window.doroChat.getSettings();
  applySettings(s);
  appendMsg(
    'assistant',
    '你好～当前只支持本地 Ollama。请先安装并启动 Ollama，终端执行：ollama pull llama3.2（或改用上面填写的模型名）。'
  );
})();
