const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const APP_FOLDER = 'AI_Doro';

function hasNonAsciiPath(p) {
  return /[^\x00-\x7F]/.test(p);
}

function ensureDirSafe(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
    const probe = path.join(dir, '.write_probe');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err };
  }
}

function setupUserDataPath() {
  const fallbackRoot = process.platform === 'win32'
    ? path.join(process.env.APPDATA || process.env.USERPROFILE || '', APP_FOLDER)
    : path.join(app.getPath('home'), `.${APP_FOLDER}`);

  try {
    app.setPath('userData', fallbackRoot);
  } catch {
    /* Electron may reject setPath after ready; main calls before ready */
  }

  const userData = app.getPath('userData');
  const result = ensureDirSafe(userData);
  return { userData, ...result };
}

function defaultConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

module.exports = {
  APP_FOLDER,
  hasNonAsciiPath,
  ensureDirSafe,
  setupUserDataPath,
  defaultConfigPath,
};
