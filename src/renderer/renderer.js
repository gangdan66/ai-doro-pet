const stage = document.getElementById('pet-stage');
const wrap = document.getElementById('pet-wrap');
const img = document.getElementById('pet-img');
const canvas = document.getElementById('pet-canvas');
const bubble = document.getElementById('bubble');
const modeLabel = document.getElementById('mode-label');
const ctx = canvas.getContext('2d');

let scale = 1;
let leanDeg = 0;
let clickThrough = true;
let behaviorMode = 'normal';
let idleTimer = null;
let blinkTimer = null;
let lowPower = false;
let rafLean = 0;
let hotkeyHint = 'Ctrl+Shift+D · 托盘';

function formatHotkeyLabel(accel) {
  if (!accel || accel === 'none') {
    return '托盘菜单';
  }
  return accel
    .replace(/CommandOrControl\+/gi, 'Ctrl+')
    .replace(/Command\+/gi, 'Cmd+')
    .replace(/Control\+/gi, 'Ctrl+');
}

function setBubble(text, ms = 2200) {
  bubble.textContent = text;
  bubble.classList.remove('hidden');
  clearTimeout(setBubble._t);
  setBubble._t = setTimeout(() => bubble.classList.add('hidden'), ms);
}

function applyStageTransform() {
  stage.style.transform = `scale(${scale}) rotate(${leanDeg}deg)`;
}

function applyScale(s) {
  scale = Math.min(2, Math.max(0.2, s));
  applyStageTransform();
}

function drawPlaceholderDoro() {
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#1a1020';
  ctx.fillStyle = '#ffffff';

  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.62, w * 0.22, h * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.38, w * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ff6eb6';
  ctx.beginPath();
  ctx.arc(w * 0.32, h * 0.28, w * 0.11, 0, Math.PI * 2);
  ctx.arc(w * 0.68, h * 0.28, w * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.36, w * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#7b4dff';
  ctx.beginPath();
  ctx.arc(w * 0.42, h * 0.34, w * 0.05, 0, Math.PI * 2);
  ctx.arc(w * 0.58, h * 0.34, w * 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1a1020';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(w * 0.43, h * 0.33, w * 0.018, 0, Math.PI * 2);
  ctx.arc(w * 0.59, h * 0.33, w * 0.018, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1a1020';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.38, h * 0.3);
  ctx.lineTo(w * 0.44, h * 0.28);
  ctx.moveTo(w * 0.62, h * 0.28);
  ctx.lineTo(w * 0.68, h * 0.3);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(w * 0.46, h * 0.42);
  ctx.lineTo(w * 0.5, h * 0.45);
  ctx.lineTo(w * 0.54, h * 0.42);
  ctx.stroke();

  ctx.fillStyle = '#ff6eb6';
  ctx.beginPath();
  ctx.arc(w * 0.72, h * 0.22, w * 0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1a1020';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#b088ff';
  ctx.beginPath();
  ctx.moveTo(w * 0.76, h * 0.3);
  ctx.lineTo(w * 0.82, h * 0.34);
  ctx.lineTo(w * 0.76, h * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function randomIdleClass() {
  wrap.classList.remove('idle-sway', 'idle-tilt');
  void wrap.offsetWidth;
  wrap.classList.add(Math.random() > 0.5 ? 'idle-sway' : 'idle-tilt');
}

function idleBaseMs() {
  if (lowPower) {
    return 14000;
  }
  if (behaviorMode === 'work') {
    return 22000;
  }
  if (behaviorMode === 'chill') {
    return 5200;
  }
  return 9000;
}

function idleBubbleChance() {
  if (behaviorMode === 'work') {
    return 0.2;
  }
  if (behaviorMode === 'chill') {
    return 0.85;
  }
  return 0.62;
}

function scheduleIdleMotion() {
  clearInterval(idleTimer);
  const tick = () => {
    randomIdleClass();
    if (Math.random() < idleBubbleChance()) {
      const lines =
        behaviorMode === 'chill'
          ? ['摸一会儿不算摸鱼吧？', '嘿嘿～', '我超会躺平的', '今天也很清醒（大概）']
          : ['喵…我是 Doro～', '陪陪你好了', '要不要喝水？', '我在这儿哦'];
      setBubble(lines[(Math.random() * lines.length) | 0], 2000);
    }
  };
  idleTimer = setInterval(tick, idleBaseMs() + Math.random() * 4000);
}

function blinkLoop() {
  clearInterval(blinkTimer);
  const interval = lowPower ? 7000 : 3200;
  blinkTimer = setInterval(() => {
    if (!img.classList.contains('hidden')) {
      return;
    }
    canvas.style.opacity = '0.35';
    setTimeout(() => {
      canvas.style.opacity = '1';
    }, 120);
  }, interval + Math.random() * 2400);
}

function playTapSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ac = new AudioCtx();
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.value = 0.05;
    o.connect(g);
    g.connect(ac.destination);
    o.start();
    setTimeout(() => {
      o.stop();
      ac.close();
    }, 60);
  } catch {
    /* ignore */
  }
}

function setBehaviorMode(mode) {
  behaviorMode = mode || 'normal';
  document.body.classList.toggle('mode-work', behaviorMode === 'work');
  scheduleIdleMotion();
  blinkLoop();
}

function setInteractionMode(interactive) {
  clickThrough = !interactive;
  modeLabel.textContent = interactive
    ? `交互模式 · 可拖拽/点击 · ${hotkeyHint} 切换穿透`
    : `穿透模式 · ${hotkeyHint} 切换交互`;
  wrap.classList.toggle('drag-region', interactive);
  wrap.classList.toggle('interactive', interactive);
  window.doro.setIgnoreMouse(!interactive);
}

function bindLeanPointer() {
  window.addEventListener('mousemove', (e) => {
    if (clickThrough || behaviorMode === 'work') {
      leanDeg = 0;
      applyStageTransform();
      return;
    }
    if (behaviorMode !== 'chill') {
      leanDeg = 0;
      applyStageTransform();
      return;
    }
    cancelAnimationFrame(rafLean);
    rafLean = requestAnimationFrame(() => {
      const cx = window.innerWidth / 2;
      const dx = (e.clientX - cx) / Math.max(cx, 1);
      leanDeg = Math.max(-10, Math.min(10, dx * 9));
      applyStageTransform();
    });
  });
}

async function detectLowPower() {
  try {
    if (navigator.getBattery) {
      const b = await navigator.getBattery();
      const update = () => {
        lowPower = !b.charging && b.level <= 0.2;
        scheduleIdleMotion();
        blinkLoop();
      };
      update();
      b.addEventListener('chargingchange', update);
      b.addEventListener('levelchange', update);
    }
  } catch {
    /* ignore */
  }
}

function applyNightDim(active) {
  document.body.classList.toggle('night-dim', !!active);
}

function bindAsset(cfg) {
  if (cfg.assetUrl) {
    img.onload = () => {
      img.classList.remove('hidden');
      canvas.classList.add('hidden');
    };
    img.onerror = () => {
      img.classList.add('hidden');
      canvas.classList.remove('hidden');
      drawPlaceholderDoro();
      setBubble('图片加载失败，使用占位 Doro');
    };
    img.src = cfg.assetUrl;
  } else {
    img.classList.add('hidden');
    canvas.classList.remove('hidden');
    drawPlaceholderDoro();
  }
}

async function hydrate() {
  const cfg = await window.doro.getConfig();
  hotkeyHint = formatHotkeyLabel(cfg.interactionHotkey);
  applyScale(cfg.scale ?? 1);
  applyNightDim(cfg.nightDimActive);
  setBehaviorMode(cfg.behaviorMode);
  setInteractionMode(!cfg.clickThrough);
  bindAsset(cfg);

  window.doro.onConfig((next) => {
    hotkeyHint = formatHotkeyLabel(next.interactionHotkey);
    applyScale(next.scale ?? scale);
    applyNightDim(next.nightDimActive);
    setBehaviorMode(next.behaviorMode);
    setInteractionMode(!next.clickThrough);
    if (next.assetUrl) {
      img.src = next.assetUrl;
      img.classList.remove('hidden');
      canvas.classList.add('hidden');
    }
  });

  window.doro.onScale((s) => applyScale(s));

  window.doro.onBubble((payload) => {
    if (!payload || !payload.text) {
      return;
    }
    setBubble(payload.text, payload.ms || 4200);
  });

  scheduleIdleMotion();
  randomIdleClass();
  blinkLoop();
  bindLeanPointer();
  detectLowPower();
}

wrap.addEventListener('click', () => {
  if (clickThrough) {
    return;
  }
  wrap.classList.remove('poked');
  void wrap.offsetWidth;
  wrap.classList.add('poked');
  playTapSound();
  const lines = ['嘿嘿～', '戳我干嘛', '我清楚我的局势', '再戳咬你哦（假的）'];
  setBubble(lines[(Math.random() * lines.length) | 0]);
});

window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (clickThrough) {
    return;
  }
  window.doro.pickImage().then((p) => {
    if (p) {
      setBubble('已更换立绘');
    }
  });
});

hydrate();
