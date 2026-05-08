let intervalId = null;
let timeoutId = null;
let mode = null;
let intervalMs = 0;
let statusLabel = '';
let timeoutDeadline = 0;
let intervalNextFire = 0;

function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return `${h}:${mm.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

function cancelAll() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  if (timeoutId) {
    clearTimeout(timeoutId);
    timeoutId = null;
  }
  mode = null;
  intervalMs = 0;
  statusLabel = '';
  timeoutDeadline = 0;
  intervalNextFire = 0;
}

function hasActive() {
  return mode !== null;
}

function startInterval(ms, fn, label = '定时') {
  cancelAll();
  mode = 'interval';
  intervalMs = ms;
  statusLabel = label;
  intervalNextFire = Date.now() + ms;
  fn();
  intervalId = setInterval(() => {
    fn();
    intervalNextFire = Date.now() + ms;
  }, ms);
}

function startTimeout(ms, fn, label = '倒计时') {
  cancelAll();
  mode = 'timeout';
  statusLabel = label;
  timeoutDeadline = Date.now() + ms;
  timeoutId = setTimeout(() => {
    timeoutId = null;
    mode = null;
    timeoutDeadline = 0;
    statusLabel = '';
    fn();
  }, ms);
}

function getStatusLine() {
  if (mode === 'timeout') {
    const left = timeoutDeadline - Date.now();
    if (left <= 0) {
      return '';
    }
    return `${statusLabel} 剩余 ${fmt(left)}`;
  }
  if (mode === 'interval') {
    const left = intervalNextFire - Date.now();
    return `${statusLabel} 下次 ${fmt(Math.max(0, left))}`;
  }
  return '';
}

module.exports = {
  cancelAll,
  hasActive,
  startInterval,
  startTimeout,
  getStatusLine,
};
