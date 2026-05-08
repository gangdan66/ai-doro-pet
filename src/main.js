const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  shell,
  dialog,
  nativeImage,
  Notification,
  globalShortcut,
  screen,
  powerMonitor,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const {
  setupUserDataPath,
  defaultConfigPath,
  hasNonAsciiPath,
  ensureDirSafe,
} = require('./paths');
const reminders = require('./reminders');
const { chatWithConfig } = require('./ai/providers');

setupUserDataPath();

if (process.platform === 'win32') {
  app.setAppUserModelId('com.aidoro.pet');
}

const defaultConfig = () => ({
  scale: 1,
  opacity: 0.95,
  clickThrough: true,
  alwaysOnTop: true,
  zLevel: 'always-on-top',
  assetPath: '',
  interactionHotkey: 'CommandOrControl+Shift+D',
  behaviorMode: 'normal',
  quickLaunch: [],
  windowBounds: null,
  rememberWindowPosition: true,
  nightModeAuto: true,
  idleBubbleMinutes: 8,
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',
  aiMirrorBubbleMaxChars: 72,
});

function sanitizeImportedConfig(target) {
  if (!Array.isArray(target.quickLaunch)) {
    target.quickLaunch = [];
  }
  if (typeof target.rememberWindowPosition !== 'boolean') {
    target.rememberWindowPosition = true;
  }
  if (typeof target.nightModeAuto !== 'boolean') {
    target.nightModeAuto = true;
  }
  if (typeof target.idleBubbleMinutes !== 'number' || Number.isNaN(target.idleBubbleMinutes)) {
    target.idleBubbleMinutes = 8;
  }
  if (
    target.windowBounds &&
    (typeof target.windowBounds.x !== 'number' || typeof target.windowBounds.y !== 'number')
  ) {
    target.windowBounds = null;
  }
  delete target.aiProvider;
  delete target.geminiApiKey;
  delete target.geminiModel;
  delete target.openaiCompatibleBaseUrl;
  delete target.openaiCompatibleApiKey;
  delete target.openaiCompatibleModel;
  const mc = Number(target.aiMirrorBubbleMaxChars);
  target.aiMirrorBubbleMaxChars =
    Number.isFinite(mc) && mc >= 0 ? Math.min(500, Math.floor(mc)) : 72;
}

function loadConfig() {
  const p = defaultConfigPath();
  try {
    if (fs.existsSync(p)) {
      const raw = fs.readFileSync(p, 'utf8');
      const merged = { ...defaultConfig(), ...JSON.parse(raw) };
      sanitizeImportedConfig(merged);
      return merged;
    }
  } catch {
    /* ignore */
  }
  return defaultConfig();
}

function saveConfig(cfg) {
  const dir = path.dirname(defaultConfigPath());
  const ensured = ensureDirSafe(dir);
  if (!ensured.ok) {
    dialog.showErrorBox('写入配置失败', ensured.error?.message || String(ensured.error));
    return;
  }
  try {
    fs.writeFileSync(defaultConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
  } catch (err) {
    dialog.showErrorBox('写入配置失败', err.message || String(err));
  }
}

let mainWindow = null;
let tray = null;
let config = loadConfig();
let shortcutWarned = false;
let trayClockTimer = null;
let nightTickTimer = null;
let idleBubbleLatch = false;
let saveBoundsTimer = null;
let chatWindow = null;

function resolveAssetPath() {
  if (config.assetPath && fs.existsSync(config.assetPath)) {
    return config.assetPath;
  }
  const bundled = path.join(__dirname, '..', 'resources', 'doro.png');
  if (fs.existsSync(bundled)) {
    return bundled;
  }
  return '';
}

function sendBubble(text, ms = 4200) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:bubble', { text, ms });
  }
}

function sanitizeChatMessages(messages) {
  if (!Array.isArray(messages)) {
    return [];
  }
  const out = [];
  for (const m of messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) {
      continue;
    }
    const c = String(m.content ?? '').slice(0, 12000);
    out.push({ role: m.role, content: c });
  }
  return out.slice(-32);
}

function openChatWindow() {
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.show();
    chatWindow.focus();
    return;
  }
  chatWindow = new BrowserWindow({
    width: 440,
    height: 620,
    minWidth: 360,
    minHeight: 480,
    title: 'Doro 对话',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'chat-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  chatWindow.loadFile(path.join(__dirname, 'chat', 'index.html'));
  chatWindow.on('closed', () => {
    chatWindow = null;
  });
}

function mergeAiSettings(partial) {
  if (!partial || typeof partial !== 'object') {
    return;
  }
  const keys = ['ollamaBaseUrl', 'ollamaModel', 'aiMirrorBubbleMaxChars'];
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(partial, k)) {
      continue;
    }
    let v = partial[k];
    if (typeof v === 'string') {
      v = v.trim();
    }
    if (k === 'aiMirrorBubbleMaxChars') {
      v = Number(v);
    }
    config[k] = v;
  }
  sanitizeImportedConfig(config);
}

function pushDesktopNotice(title, body) {
  try {
    if (Notification.isSupported()) {
      const n = new Notification({ title, body });
      n.show();
    }
  } catch {
    /* ignore */
  }
}

function notifyReminder(title, body) {
  sendBubble(body || title, 5500);
  pushDesktopNotice(title, body || '');
  if (mainWindow && config.behaviorMode !== 'game') {
    mainWindow.show();
  }
}

function applyBehaviorMode() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (config.behaviorMode === 'game') {
    mainWindow.hide();
  } else {
    mainWindow.show();
  }
}

function isNightHours() {
  const h = new Date().getHours();
  return h >= 22 || h < 7;
}

function computeEffectiveOpacity() {
  let op = Math.min(1, Math.max(0.2, Number(config.opacity) || 0.95));
  if (config.nightModeAuto && isNightHours()) {
    op = Math.max(0.42, op - 0.14);
  }
  return op;
}

function computeNightDimActive() {
  return !!(config.nightModeAuto && isNightHours());
}

function clampWindowToDisplay(win) {
  if (!win || win.isDestroyed()) {
    return;
  }
  const bounds = win.getBounds();
  const cx = bounds.x + Math.floor(bounds.width / 2);
  const cy = bounds.y + Math.floor(bounds.height / 2);
  const display = screen.getDisplayNearestPoint({ x: cx, y: cy });
  const wa = display.workArea;
  let nx = bounds.x;
  let ny = bounds.y;
  const margin = 28;
  if (nx + bounds.width < wa.x + margin) {
    nx = wa.x + wa.width - bounds.width - margin;
  }
  if (nx > wa.x + wa.width - margin) {
    nx = wa.x + Math.min(margin, Math.max(0, wa.width - bounds.width - margin));
  }
  if (ny + bounds.height < wa.y + margin) {
    ny = wa.y + wa.height - bounds.height - margin;
  }
  if (ny > wa.y + wa.height - margin) {
    ny = wa.y + Math.min(margin, Math.max(0, wa.height - bounds.height - margin));
  }
  if (nx !== bounds.x || ny !== bounds.y) {
    win.setPosition(Math.round(nx), Math.round(ny));
  }
}

function applyInitialWindowBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  const { width, height } = mainWindow.getBounds();
  if (
    config.rememberWindowPosition &&
    config.windowBounds &&
    typeof config.windowBounds.x === 'number' &&
    typeof config.windowBounds.y === 'number'
  ) {
    mainWindow.setPosition(Math.round(config.windowBounds.x), Math.round(config.windowBounds.y));
    clampWindowToDisplay(mainWindow);
    return;
  }
  const { workArea } = screen.getPrimaryDisplay();
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = Math.round(workArea.y + (workArea.height - height) / 2);
  mainWindow.setPosition(x, y);
}

function queueSaveWindowBounds() {
  if (!config.rememberWindowPosition || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    const b = mainWindow.getBounds();
    config.windowBounds = { x: b.x, y: b.y };
    saveConfig(config);
  }, 450);
}

function centerWindowOnPrimary() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  const { width, height } = mainWindow.getBounds();
  const { workArea } = screen.getPrimaryDisplay();
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = Math.round(workArea.y + (workArea.height - height) / 2);
  mainWindow.setPosition(x, y);
  clampWindowToDisplay(mainWindow);
  config.windowBounds = { x: mainWindow.getBounds().x, y: mainWindow.getBounds().y };
  saveConfig(config);
}

function updateTrayToolTip() {
  if (!tray) {
    return;
  }
  try {
    const line = reminders.getStatusLine();
    const base = 'AI Doro 桌宠';
    tray.setToolTip(line ? `${base}\n${line}` : base);
  } catch {
    /* ignore */
  }
}

function startTrayClock() {
  if (trayClockTimer) {
    return;
  }
  trayClockTimer = setInterval(updateTrayToolTip, 1000);
}

function registerInteractionShortcut() {
  globalShortcut.unregisterAll();
  const accel = config.interactionHotkey || 'CommandOrControl+Shift+D';
  if (!accel || accel === 'none') {
    return;
  }
  const ok = globalShortcut.register(accel, () => {
    config.clickThrough = !config.clickThrough;
    saveConfig(config);
    applyWindowSettings();
    refreshTrayMenu();
    sendBubble(config.clickThrough ? '已切换：桌面穿透' : '已切换：可交互', 2500);
  });
  if (!ok && !shortcutWarned) {
    shortcutWarned = true;
    dialog.showMessageBox({
      type: 'warning',
      title: '快捷键未注册',
      message: `无法注册快捷键：${accel}`,
      detail: '可能被其他软件占用。可在配置 JSON 中修改 interactionHotkey，或设为字符串 "none" 关闭。',
    });
  }
}

function showPathWarningIfNeeded() {
  const installDir = path.dirname(app.getPath('exe'));
  const badInstall = hasNonAsciiPath(installDir);
  const badCwd = hasNonAsciiPath(process.cwd());
  if (!badInstall && !badCwd) {
    return;
  }
  dialog.showMessageBox({
    type: 'warning',
    title: '路径提示',
    message: '检测到安装或运行目录包含非英文字符',
    detail:
      '为避免权限或打包异常，建议将程序放到纯英文路径（例如 C:\\\\Users\\\\Public\\\\AI_Pet）。\n' +
      `当前配置与数据已强制使用：${app.getPath('userData')}`,
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 280,
    height: 320,
    transparent: true,
    frame: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    alwaysOnTop: config.alwaysOnTop,
    skipTaskbar: true,
    resizable: false,
    focusable: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('moved', () => {
    queueSaveWindowBounds();
  });

  mainWindow.once('ready-to-show', () => {
    applyInitialWindowBounds();
    applyWindowSettings();
    applyBehaviorMode();
    if (config.behaviorMode !== 'game') {
      mainWindow.show();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function applyWindowSettings() {
  if (!mainWindow) {
    return;
  }
  mainWindow.setOpacity(computeEffectiveOpacity());

  if (config.zLevel === 'always-on-bottom') {
    mainWindow.setAlwaysOnTop(false);
    try {
      mainWindow.setAlwaysOnTop(false, 'normal');
    } catch {
      /* older Electron */
    }
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else if (config.zLevel === 'normal') {
    mainWindow.setAlwaysOnTop(false);
  } else {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  mainWindow.webContents.send('pet:config', {
    ...config,
    assetUrl: resolveAssetPath() ? `file://${resolveAssetPath().replace(/\\/g, '/')}` : '',
    effectiveOpacity: computeEffectiveOpacity(),
    nightDimActive: computeNightDimActive(),
  });

  if (config.clickThrough) {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(false);
  }
}

function setOpacityValue(value) {
  config.opacity = value;
  saveConfig(config);
  applyWindowSettings();
  refreshTrayMenu();
}

function setBehaviorMode(mode) {
  config.behaviorMode = mode;
  saveConfig(config);
  applyWindowSettings();
  applyBehaviorMode();
  refreshTrayMenu();
  const labels = {
    normal: '模式：日常',
    work: '模式：工作（安静）',
    game: '模式：游戏（已隐藏，托盘切回）',
    chill: '模式：摸鱼（多互动）',
  };
  sendBubble(labels[mode] || '模式已更新', 3200);
}

function buildQuickLaunchSubmenu() {
  const items = (config.quickLaunch || []).map((item) => ({
    label: item.name || path.basename(item.target),
    click: () => {
      shell.openPath(item.target).then((err) => {
        if (err) {
          dialog.showErrorBox('无法打开', err);
        }
      });
    },
  }));

  items.push(
    {
      label: '添加文件或程序…',
      click: async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
          title: '选择要快捷打开的目标',
          properties: ['openFile'],
        });
        if (canceled || !filePaths[0]) {
          return;
        }
        const target = filePaths[0];
        const name = path.basename(target);
        const list = [...(config.quickLaunch || [])];
        list.push({ name, target });
        config.quickLaunch = list.slice(-10);
        saveConfig(config);
        refreshTrayMenu();
      },
    },
    {
      label: '添加文件夹…',
      click: async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
          title: '选择文件夹',
          properties: ['openDirectory'],
        });
        if (canceled || !filePaths[0]) {
          return;
        }
        const target = filePaths[0];
        const name = path.basename(target) || target;
        const list = [...(config.quickLaunch || [])];
        list.push({ name, target });
        config.quickLaunch = list.slice(-10);
        saveConfig(config);
        refreshTrayMenu();
      },
    },
    {
      label: '移除上一项',
      enabled: (config.quickLaunch || []).length > 0,
      click: () => {
        const list = [...(config.quickLaunch || [])];
        list.pop();
        config.quickLaunch = list;
        saveConfig(config);
        refreshTrayMenu();
      },
    },
    {
      label: '清空快捷方式',
      enabled: (config.quickLaunch || []).length > 0,
      click: () => {
        config.quickLaunch = [];
        saveConfig(config);
        refreshTrayMenu();
      },
    }
  );

  return items;
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: config.clickThrough ? '开启交互（可拖拽/点击）' : '关闭交互（桌面穿透）',
      click: () => {
        config.clickThrough = !config.clickThrough;
        saveConfig(config);
        applyWindowSettings();
        refreshTrayMenu();
      },
    },
    {
      label: `全局快捷键：${config.interactionHotkey || '未设置'}`,
      sublabel: '切换穿透 / 交互（可在 config.json 修改）',
      enabled: false,
    },
    {
      label: 'AI 对话（Ollama）',
      submenu: [
        {
          label: '打开对话窗口',
          click: () => openChatWindow(),
        },
        {
          label: '模型：' + (config.ollamaModel || 'llama3.2'),
          enabled: false,
        },
        { type: 'separator' },
        {
          label: 'Ollama 官网',
          click: () => shell.openExternal('https://ollama.com'),
        },
      ],
    },
    { type: 'separator' },
    {
      label: '模式',
      submenu: [
        {
          label: '日常',
          type: 'radio',
          checked: config.behaviorMode === 'normal',
          click: () => setBehaviorMode('normal'),
        },
        {
          label: '工作（安静气泡）',
          type: 'radio',
          checked: config.behaviorMode === 'work',
          click: () => setBehaviorMode('work'),
        },
        {
          label: '游戏（隐藏桌宠）',
          type: 'radio',
          checked: config.behaviorMode === 'game',
          click: () => setBehaviorMode('game'),
        },
        {
          label: '摸鱼（多互动）',
          type: 'radio',
          checked: config.behaviorMode === 'chill',
          click: () => setBehaviorMode('chill'),
        },
      ],
    },
    {
      label: '窗口层级',
      submenu: [
        {
          label: '置顶',
          type: 'radio',
          checked: config.zLevel === 'always-on-top',
          click: () => {
            config.zLevel = 'always-on-top';
            config.alwaysOnTop = true;
            saveConfig(config);
            applyWindowSettings();
            refreshTrayMenu();
          },
        },
        {
          label: '普通',
          type: 'radio',
          checked: config.zLevel === 'normal',
          click: () => {
            config.zLevel = 'normal';
            config.alwaysOnTop = false;
            saveConfig(config);
            applyWindowSettings();
            refreshTrayMenu();
          },
        },
        {
          label: '置底（尽力）',
          type: 'radio',
          checked: config.zLevel === 'always-on-bottom',
          click: () => {
            config.zLevel = 'always-on-bottom';
            config.alwaysOnTop = false;
            saveConfig(config);
            applyWindowSettings();
            refreshTrayMenu();
          },
        },
      ],
    },
    {
      label: '窗口位置',
      submenu: [
        {
          label: '记住上次位置',
          type: 'checkbox',
          checked: config.rememberWindowPosition !== false,
          click: (menuItem) => {
            config.rememberWindowPosition = menuItem.checked;
            saveConfig(config);
            refreshTrayMenu();
          },
        },
        {
          label: '移到主显示器中央',
          click: () => {
            centerWindowOnPrimary();
            sendBubble('已移到屏幕中央', 2200);
          },
        },
      ],
    },
    {
      label: '外观',
      submenu: [
        {
          label: '透明度 60%',
          type: 'radio',
          checked: Math.abs(Number(config.opacity) - 0.6) < 0.01,
          click: () => setOpacityValue(0.6),
        },
        {
          label: '透明度 80%',
          type: 'radio',
          checked: Math.abs(Number(config.opacity) - 0.8) < 0.01,
          click: () => setOpacityValue(0.8),
        },
        {
          label: '透明度 95%',
          type: 'radio',
          checked: Math.abs(Number(config.opacity) - 0.95) < 0.01,
          click: () => setOpacityValue(0.95),
        },
        {
          label: '不透明',
          type: 'radio',
          checked: Math.abs(Number(config.opacity) - 1) < 0.01,
          click: () => setOpacityValue(1),
        },
        { type: 'separator' },
        {
          label: '夜间自动略暗（22:00–7:00）',
          type: 'checkbox',
          checked: config.nightModeAuto !== false,
          click: (menuItem) => {
            config.nightModeAuto = menuItem.checked;
            saveConfig(config);
            applyWindowSettings();
            refreshTrayMenu();
          },
        },
        { type: 'separator' },
        {
          label: '缩放 20%',
          type: 'radio',
          checked: Math.abs(Number(config.scale) - 0.2) < 0.01,
          click: () => {
            config.scale = 0.2;
            saveConfig(config);
            applyWindowSettings();
            mainWindow?.webContents.send('pet:scale', config.scale);
            refreshTrayMenu();
          },
        },
        {
          label: '缩放 50%',
          type: 'radio',
          checked: Math.abs(Number(config.scale) - 0.5) < 0.01,
          click: () => {
            config.scale = 0.5;
            saveConfig(config);
            applyWindowSettings();
            mainWindow?.webContents.send('pet:scale', config.scale);
            refreshTrayMenu();
          },
        },
        {
          label: '缩放 100%',
          type: 'radio',
          checked: Math.abs(Number(config.scale) - 1) < 0.01,
          click: () => {
            config.scale = 1;
            saveConfig(config);
            applyWindowSettings();
            mainWindow?.webContents.send('pet:scale', config.scale);
            refreshTrayMenu();
          },
        },
        {
          label: '缩放 150%',
          type: 'radio',
          checked: Math.abs(Number(config.scale) - 1.5) < 0.01,
          click: () => {
            config.scale = 1.5;
            saveConfig(config);
            applyWindowSettings();
            mainWindow?.webContents.send('pet:scale', config.scale);
            refreshTrayMenu();
          },
        },
        {
          label: '缩放 200%',
          type: 'radio',
          checked: Math.abs(Number(config.scale) - 2) < 0.01,
          click: () => {
            config.scale = 2;
            saveConfig(config);
            applyWindowSettings();
            mainWindow?.webContents.send('pet:scale', config.scale);
            refreshTrayMenu();
          },
        },
      ],
    },
    {
      label: '定时提醒',
      submenu: [
        {
          label: '每 30 分钟喝水',
          click: () => {
            reminders.startInterval(
              30 * 60 * 1000,
              () => {
                notifyReminder('喝水提醒', 'Doro：该喝水啦～');
              },
              '喝水'
            );
            notifyReminder('定时提醒', '已开启：每 30 分钟喝水');
            refreshTrayMenu();
          },
        },
        {
          label: '每 60 分钟休息',
          click: () => {
            reminders.startInterval(
              60 * 60 * 1000,
              () => {
                notifyReminder('休息提醒', '起来走走，看看远处～');
              },
              '休息'
            );
            notifyReminder('定时提醒', '已开启：每 60 分钟休息');
            refreshTrayMenu();
          },
        },
        {
          label: '番茄钟 25 分钟',
          click: () => {
            reminders.startTimeout(
              25 * 60 * 1000,
              () => {
                notifyReminder('番茄钟', '专注结束，休息一下吧');
              },
              '番茄'
            );
            notifyReminder('番茄钟', '25 分钟倒计时已开始');
            refreshTrayMenu();
          },
        },
        {
          label: '番茄钟 45 分钟',
          click: () => {
            reminders.startTimeout(
              45 * 60 * 1000,
              () => {
                notifyReminder('番茄钟', '专注结束，休息一下吧');
              },
              '番茄'
            );
            notifyReminder('番茄钟', '45 分钟倒计时已开始');
            refreshTrayMenu();
          },
        },
        {
          label: '取消全部定时',
          enabled: reminders.hasActive(),
          click: () => {
            reminders.cancelAll();
            sendBubble('已取消定时提醒', 2200);
            updateTrayToolTip();
            refreshTrayMenu();
          },
        },
      ],
    },
    {
      label: '快捷打开',
      submenu: buildQuickLaunchSubmenu(),
    },
    { type: 'separator' },
    {
      label: '打开配置目录',
      click: () => {
        shell.openPath(app.getPath('userData'));
      },
    },
    {
      label: '导出配置…',
      click: async () => {
        const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
          title: '导出配置',
          defaultPath: 'ai-doro-config.json',
          filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (canceled || !filePath) {
          return;
        }
        try {
          fs.writeFileSync(filePath, JSON.stringify(config, null, 2), 'utf8');
          sendBubble('配置已导出', 2200);
        } catch (err) {
          dialog.showErrorBox('导出失败', err.message || String(err));
        }
      },
    },
    {
      label: '导入配置…',
      click: async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
          title: '导入配置',
          filters: [{ name: 'JSON', extensions: ['json'] }],
          properties: ['openFile'],
        });
        if (canceled || !filePaths[0]) {
          return;
        }
        try {
          const parsed = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
          config = { ...defaultConfig(), ...parsed };
          sanitizeImportedConfig(config);
          saveConfig(config);
          reminders.cancelAll();
          applyWindowSettings();
          applyBehaviorMode();
          refreshTrayMenu();
          registerInteractionShortcut();
          sendBubble('配置已导入', 2200);
        } catch (err) {
          dialog.showErrorBox('导入失败', err.message || String(err));
        }
      },
    },
    {
      label: '恢复默认设置',
      click: () => {
        reminders.cancelAll();
        config = defaultConfig();
        saveConfig(config);
        applyWindowSettings();
        applyBehaviorMode();
        refreshTrayMenu();
        registerInteractionShortcut();
        sendBubble('已恢复默认', 2200);
      },
    },
    {
      label: '以管理员身份重启（Windows）',
      visible: process.platform === 'win32',
      click: () => {
        const exe = process.execPath;
        spawn('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Start-Process -FilePath '${exe.replace(/'/g, "''")}' -Verb RunAs`,
        ]);
        app.quit();
      },
    },
    { type: 'separator' },
    {
      label: '隐藏窗口',
      click: () => mainWindow?.hide(),
    },
    {
      label: '显示窗口',
      click: () => {
        mainWindow?.show();
        if (config.behaviorMode === 'game') {
          sendBubble('当前为游戏模式：可在托盘「模式」切回日常', 3500);
        }
      },
    },
    {
      label: '退出',
      click: () => app.quit(),
    },
  ]);
}

function refreshTrayMenu() {
  if (tray) {
    tray.setContextMenu(buildTrayMenu());
    updateTrayToolTip();
  }
}

function ensureTray() {
  if (tray) {
    refreshTrayMenu();
    return;
  }
  const iconPath = path.join(__dirname, '..', 'resources', 'tray.png');
  let image = nativeImage.createEmpty();
  if (fs.existsSync(iconPath)) {
    image = nativeImage.createFromPath(iconPath);
  } else {
    image = nativeImage.createFromDataURL(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    );
  }

  tray = new Tray(image);
  tray.setToolTip('AI Doro 桌宠');
  tray.setContextMenu(buildTrayMenu());
  updateTrayToolTip();
  startTrayClock();
  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.hide();
      } else {
        mainWindow.show();
      }
    }
  });
}

ipcMain.handle('pet:get-config', () => ({
  ...config,
  assetUrl: resolveAssetPath() ? `file://${resolveAssetPath().replace(/\\/g, '/')}` : '',
  effectiveOpacity: computeEffectiveOpacity(),
  nightDimActive: computeNightDimActive(),
}));

ipcMain.on('pet:set-ignore-mouse', (_e, ignore) => {
  if (!mainWindow) {
    return;
  }
  if (ignore) {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(false);
  }
});

ipcMain.on('pet:save-config-partial', (_e, partial) => {
  config = { ...config, ...partial };
  saveConfig(config);
  if (Object.prototype.hasOwnProperty.call(partial, 'interactionHotkey')) {
    shortcutWarned = false;
    registerInteractionShortcut();
  }
  applyWindowSettings();
  refreshTrayMenu();
});

ipcMain.handle('pet:pick-image', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: '选择 Doro 立绘',
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) {
    return null;
  }
  config.assetPath = filePaths[0];
  saveConfig(config);
  applyWindowSettings();
  return config.assetPath;
});

ipcMain.handle('ai:get-settings', () => ({
  ollamaBaseUrl: config.ollamaBaseUrl,
  ollamaModel: config.ollamaModel,
  aiMirrorBubbleMaxChars: config.aiMirrorBubbleMaxChars,
}));

ipcMain.handle('ai:chat', async (_e, payload) => {
  const messages = sanitizeChatMessages(payload?.messages);
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    throw new Error('请先输入有效内容');
  }
  try {
    const reply = await chatWithConfig(config, messages);
    const max = Number(config.aiMirrorBubbleMaxChars);
    if (mainWindow && !mainWindow.isDestroyed() && Number.isFinite(max) && max > 0) {
      const snippet = reply.slice(0, max);
      sendBubble(
        snippet + (reply.length > max ? '…' : ''),
        Math.min(9000, 2800 + snippet.length * 45)
      );
    }
    return reply;
  } catch (err) {
    throw new Error(err.message || String(err));
  }
});

ipcMain.on('ai:save-settings', (_e, partial) => {
  mergeAiSettings(partial);
  saveConfig(config);
  refreshTrayMenu();
});

app.whenReady().then(() => {
  const { ok, userData, error } = setupUserDataPath();
  if (!ok) {
    dialog.showErrorBox(
      '无法写入配置目录',
      `目录：${userData}\n错误：${error?.message || error}\n请将程序移动到你有写权限的英文路径，或使用「以管理员身份重启」。`
    );
  }

  showPathWarningIfNeeded();
  createWindow();
  ensureTray();
  registerInteractionShortcut();

  nightTickTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || !config.nightModeAuto) {
      return;
    }
    applyWindowSettings();
  }, 60000);

  setInterval(() => {
    try {
      const min = Number(config.idleBubbleMinutes);
      if (!min || min <= 0 || !mainWindow || mainWindow.isDestroyed()) {
        idleBubbleLatch = false;
        return;
      }
      if (config.behaviorMode === 'work' || config.behaviorMode === 'game') {
        return;
      }
      const sec = powerMonitor.getSystemIdleTime();
      if (sec >= min * 60 && !idleBubbleLatch) {
        idleBubbleLatch = true;
        sendBubble('很久没操作电脑啦…要不要起来动动？', 4500);
      }
      if (sec < 60) {
        idleBubbleLatch = false;
      }
    } catch {
      /* ignore */
    }
  }, 45000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (trayClockTimer) {
    clearInterval(trayClockTimer);
    trayClockTimer = null;
  }
  if (nightTickTimer) {
    clearInterval(nightTickTimer);
    nightTickTimer = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
