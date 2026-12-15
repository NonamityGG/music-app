'use strict';
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');
const fs = require('node:fs');

const smoke = process.env.REZONANS_LAUNCHER_SMOKE || '';
const profile = smoke ? path.join(smoke, 'profile') : path.join(app.getPath('appData'), 'RezonansLauncher');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setAppUserModelId('app.rezonans.launcher');

let win, helper, closing;
let media = { status: 'none' };
let entries = new Map();
let ready = false;
let helperError = false;
let pins = [];
const pinFile = path.join(profile, 'favorites.json');
try {
  const saved = JSON.parse(fs.readFileSync(pinFile, 'utf8'));
  if (Array.isArray(saved)) pins = saved.filter((v) => typeof v === 'string').slice(0, 40);
} catch {}

function snapshot() {
  return {
    entries: [...entries].map(([id, a]) => ({ id, name: a.name, icon: a.icon })),
    media, pins, ready, helperError,
  };
}
function emit(ch, data) {
  if (win && !win.isDestroyed()) win.webContents.send(ch, data);
}
function command(value) {
  if (!helper || !helper.stdin.writable) return false;
  helper.stdin.write(JSON.stringify(value) + '\n');
  return true;
}
function startHelper() {
  const exe = path.join(app.isPackaged ? process.resourcesPath : __dirname,
    ...(app.isPackaged ? ['host'] : ['host', 'bin']), 'RezonansHost.exe');
  helper = spawn(exe, ['--launcher'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const failed = () => {
    if (closing) return;
    helperError = true;
    emit('launcher:catalog', snapshot());
  };
  helper.on('error', failed);
  helper.on('exit', failed);
  helper.stdin.on('error', failed);
  createInterface({ input: helper.stdout }).on('line', (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'apps' && Array.isArray(m.list)) {
      entries = new Map();
      for (const a of m.list) {
        if (!a || typeof a.path !== 'string' || typeof a.name !== 'string' || !path.win32.isAbsolute(a.path) || !/\.lnk$/i.test(a.path)) continue;
        entries.set(a.path.toLowerCase(), { path: a.path, name: a.name, icon: typeof a.icon === 'string' && a.icon.startsWith('data:image/png;base64,') ? a.icon : '' });
      }
      ready = true;
      emit('launcher:catalog', snapshot());
    } else if (m.type === 'media') {
      media = m.status === 'none' ? m : { ...m, thumb: m.thumb ?? media.thumb ?? '' };
      if (!smoke) emit('launcher:media', media);
    }
  });
  command({ cmd: 'apps' });
}
function register() {
  function handle(name, f) {
    ipcMain.handle('launcher:' + name, (event, arg) => {
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return null;
      return f(arg);
    });
  }
  handle('snapshot', snapshot);
  handle('refresh', () => command({ cmd: 'apps' }));
  handle('open', async (id) => {
    const item = entries.get(id);
    if (!item) return 'Ярлык больше не найден.';
    const error = await shell.openPath(item.path);
    if (!error && win && !win.isDestroyed()) {
      if (win.isFullScreen()) win.setFullScreen(false);
      if (!smoke) win.minimize();
    }
    return error ? 'Не удалось открыть «' + item.name + '».' : '';
  });
  handle('pin', (id) => {
    if (!entries.has(id)) return pins;
    const updated = pins.includes(id) ? pins.filter((v) => v !== id) : [id, ...pins].slice(0, 40);
    try {
      fs.writeFileSync(pinFile, JSON.stringify(updated));
      pins = updated;
      return pins;
    } catch { return null; }
  });
  handle('media', (action) => {
    if (!['prev', 'toggle', 'next'].includes(action)) return false;
    return command({ cmd: 'media', action, pos: -1 });
  });
  handle('fullscreen', () => { win.setFullScreen(!win.isFullScreen()); });
  handle('desktop', () => {
    if (win.isFullScreen()) win.setFullScreen(false);
    win.minimize();
  });
  handle('close', () => win.close());
}
async function selftest() {
  try {
    const until = Date.now() + 20000;
    let count = 0;
    while (Date.now() < until) {
      count = await win.webContents.executeJavaScript("document.querySelectorAll('.app-tile').length");
      if (count > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (!count) throw Error('Empty application catalog');
    emit('launcher:media', { status: 'playing', title: 'Фиолетовая ночь', artist: 'Резонанс', app: 'Telegram', pos: 46000, dur: 188000, canPrev: true, canNext: true });
    const good = await win.webContents.executeJavaScript(`(() => {
      const field = document.querySelector('#search');
      field.value = 'ResonanceLauncherFixture';
      field.dispatchEvent(new Event('input'));
      const tile = document.querySelector('.app-tile');
      if (!tile || document.querySelectorAll('.app-tile').length !== 1) return false;
      tile.querySelector('.favorite').click();
      return true;
    })()`);
    if (!good) throw Error('Fixture did not appear in search');
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!pins.some((id) => id.includes('resonancelauncherfixture'))) throw Error('Favorite was not saved');
    await win.webContents.executeJavaScript("document.querySelector('.app-open').click()");
    const marker = path.join(smoke, 'app-launched.txt');
    while (!fs.existsSync(marker) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100));
    if (!fs.existsSync(marker)) throw Error('Opening the shortcut did not launch the fixture');
    const capture = await win.webContents.capturePage();
    fs.writeFileSync(path.join(smoke, 'launcher.png'), capture.toPNG());
    fs.writeFileSync(path.join(smoke, 'launcher-result.txt'), 'Catalog, search, favorite and real shortcut launch passed.');
    win.close();
  } catch (e) {
    fs.writeFileSync(path.join(smoke, 'launcher-result.txt'), 'FAILED: ' + e.message);
    app.exit(1);
  }
}
function createWindow() {
  win = new BrowserWindow({
    title: 'Резонанс · Лаунчер', width: 1240, height: 790, minWidth: 720, minHeight: 520,
    backgroundColor: '#110a1b', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'launcher-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.once('ready-to-show', () => {
    if (!smoke) win.maximize();
    win.show();
    if (smoke) selftest();
  });
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'app', 'launcher.html'));
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { register(); createWindow(); startHelper(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (closing || !helper || helper.exitCode !== null || !helper.pid) return;
    closing = true;
    event.preventDefault();
    let done = false;
    const finish = () => { if (!done) { done = true; app.quit(); } };
    helper.once('close', finish);
    if (helper.stdin.writable) helper.stdin.end();
    setTimeout(() => { if (!done) { helper.kill(); finish(); } }, 1200).unref();
  });
}
