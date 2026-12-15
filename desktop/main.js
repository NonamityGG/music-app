// Резонанс для ПК — the main process.
//
// Windows of the app:
//   * wallpaper: one per screen, put behind the desktop icons by the Windows
//     helper (host/RezonansHost.exe); the waves listen to whatever the PC plays,
//     with the words of the song (or a clock, or any text) glowing behind them;
//   * bar: a thin acrylic strip along the top of the main screen (logo, clock);
//   * island: the player — a black pill in the middle of the bar that drops down
//     into a card with the cover, progress and buttons when the mouse comes;
//   * panel: Резонанс's own menu with every setting (instead of a plain Windows
//     menu), opened from the logo on the bar or from the tray icon.
// The helper also paints Windows itself in the colours of the chosen palette.

'use strict';

const { app, BrowserWindow, Menu, Tray, screen, ipcMain, session, desktopCapturer, shell, powerMonitor, protocol, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const readline = require('readline');
const lyrics = require('./lib/lyrics');
const colors = require('./lib/colors');
const castLib = require('./lib/cast');
const { stopHost } = require('./lib/shutdown');
const AESTHETIC_PREVIEW = /-aesthetic\./.test(app.getVersion());
if (AESTHETIC_PREVIEW) {
  const previewData = path.join(app.getPath('appData'), 'RezonansAesthetic');
  fs.mkdirSync(previewData, { recursive: true });
  app.setPath('userData', previewData);
}

// The wallpaper sits under other windows: Chromium must not decide it is hidden
// and stop drawing it.
// (and «На телевизор» talks WebRTC on the home network with real addresses, not
// random .local names an old TV box can't look up)
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,WebRtcHideLocalIpsWithMdns');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

protocol.registerSchemesAsPrivileged([{ scheme: 'rez', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

const BAR_H = 36; // DIP
const ISL_W = 560;
const ISL_H = 300;
const PANEL_W = 420;
const PANEL_H = 680;
const START_W = 660;
const START_H = 720;
// the Start and Quick windows are see-through: a margin round the panel holds its shadow
const SHELL_PAD = 12;
const QUICK_W = 400;
const QUICK_H = 640; // at most: the panel is as tall as what's in it
// DIP — the Резонанс taskbar along the bottom (a setting: normal or small)
const tbH = () => (settings.taskbarSize === 'small' ? 44 : 52);
const SELFTEST = process.env.REZONANS_SELFTEST === '1';

// ---------- settings and log ----------

const DEFAULTS = {
  wallpaper: true,
  bar: true,
  island: true, // the player as the island (otherwise a capsule inside the bar)
  islandPeek: true, // drop down for a moment when the song changes
  islandGlow: true, // the island glows in the colour of the cover
  appearance: AESTHETIC_PREVIEW ? 'aesthetic' : 'classic',
  style: 'neon',
  palette: 'violet',
  lastPalette: 'violet', // the last fixed palette (Windows colours when "from the cover")
  bg: 'glass-violet',
  aestheticBg: 'botanical',
  bgImage: '',
  bgDim: 0.35,
  bgBlur: 0,
  clouds: true,
  vignette: true,
  waveSize: 1,
  waveBright: 0.92,
  wavePos: 0.5,
  fps: AESTHETIC_PREVIEW ? 30 : 60,
  text: 'lyrics', // off | lyrics | track | clock | custom
  textCustom: 'Резонанс',
  textSize: 1,
  textStyle: 'soft', // soft | outline | glass
  textFont: 'display', // display | body | thin
  textOpacity: 0.55,
  textShift: 0,
  textPos: 'center', // center | top
  barTint: 0.42,
  barSeconds: false,
  barDate: true,
  barMark: true,
  winAccent: !AESTHETIC_PREVIEW,
  winDark: false,
  winPrevalence: false,
  winFont: !AESTHETIC_PREVIEW, // Onest for the whole of Windows
  winCursors: !AESTHETIC_PREVIEW, // enable explicitly in a preview build
  cursorStyle: 'auto',
  shellKeys: true, // the Win key, the Start button and the tray open Резонанс
  guardGames: true, // sleep the shell (the Win-key hook; windows step aside) while CS2 runs
  taskbar: true, // Резонанс's own taskbar at the bottom (Windows' one auto-hides)
  shellWaves: 'music', // the wave in Start and Quick settings: music (hears the PC) | simple (drifts) | off
  shellOsd: true, // the volume keys show Резонанс's volume pill instead of Windows'
  shellAltTab: !AESTHETIC_PREVIEW, // keep Windows Alt+Tab on by default in preview builds
  taskbarClear: false, // a see-through taskbar (frosted again under Start or a maximised window)
  taskbarAlign: 'center', // the Start button and the apps: center | left
  taskbarSize: 'normal', // normal | small
  taskbarDate: true, // the date under the clock
  taskbarSeconds: false, // seconds on the clock
  taskbarDesk: true, // the sliver at the right edge that shows the desktop
  taskbarTray: true, // the arrow with the programs' tray icons
  // the taskbar, as the user arranged it (Windows' own pins are never touched):
  pinsAdd: [], // apps pinned in Резонанс: [{ path, name }]
  pinsHide: [], // Windows-pinned shortcuts unpinned in Резонанс: [lowercased .lnk path]
  taskOrder: [], // the order of the buttons, by their key
  autostart: true,
  attachMode: 'auto',
  firstRun: true,
  seen: '',
};

const CHOICES = {
  appearance: ['classic', 'aesthetic'],
  cursorStyle: ['auto', 'original', 'authentic'],
  style: ['neon', 'ribbons', 'capsules', 'dots', 'rings', 'scope', 'horizon', 'orb', 'cube', 'crystal', 'terrain', 'silk', 'orbit', 'cube-orbit', 'particles', 'freq-rings', 'pulse'],
  palette: ['violet', 'plum', 'rose', 'azure', 'emerald', 'amber', 'neon', 'sunset', 'mint', 'ice', 'aurora', 'fire', 'sakura', 'gold', 'mono', 'cover'],
  bg: ['glass-violet', 'glass-black', 'glass-palette', 'aurora', 'ember', 'dark', 'amoled', 'windows', 'image', 'botanical', 'himalayan'],
  aestheticBg: ['glass-violet', 'glass-black', 'glass-palette', 'aurora', 'ember', 'dark', 'amoled', 'windows', 'image', 'botanical', 'himalayan'],
  text: ['off', 'lyrics', 'track', 'clock', 'custom'],
  textStyle: ['soft', 'outline', 'glass'],
  textFont: ['display', 'body', 'thin'],
  textPos: ['center', 'top'],
  attachMode: ['auto', 'child', 'layered', 'worker'],
  shellWaves: ['music', 'simple', 'off'],
  taskbarAlign: ['center', 'left'],
  taskbarSize: ['normal', 'small'],
  fps: [30, 60, 144],
};
const RANGES = {
  bgDim: [0, 0.85],
  bgBlur: [0, 40],
  waveSize: [0.4, 1.8],
  waveBright: [0.2, 1],
  wavePos: [0.2, 0.8],
  textSize: [0.5, 1.8],
  textOpacity: [0.1, 1],
  textShift: [-5, 5],
  barTint: [0, 0.95],
};

let settings = { ...DEFAULTS };
let settingsFile = '';
let logFile = '';

function sanitize(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in DEFAULTS)) continue;
    if (CHOICES[k]) {
      if (CHOICES[k].includes(v)) out[k] = v;
    } else if (RANGES[k]) {
      const n = Number(v);
      if (Number.isFinite(n)) out[k] = Math.max(RANGES[k][0], Math.min(RANGES[k][1], n));
    } else if (Array.isArray(DEFAULTS[k])) {
      // lists of short strings, or of { path, name } (the pins)
      if (!Array.isArray(v)) continue;
      out[k] = v
        .slice(0, 100)
        .map((x) => (x && typeof x === 'object' ? { path: String(x.path || '').slice(0, 400), name: String(x.name || '').slice(0, 120) } : String(x).slice(0, 400)))
        .filter((x) => (typeof x === 'string' ? x : x.path));
    } else if (typeof DEFAULTS[k] === 'boolean') out[k] = !!v;
    else if (typeof DEFAULTS[k] === 'string') out[k] = String(v).slice(0, 400);
  }
  return out;
}

function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    settings = { ...DEFAULTS, ...sanitize(raw), firstRun: raw.firstRun !== false, seen: String(raw.seen || '') };
  } catch {
    settings = { ...DEFAULTS };
  }
}

function writeSettings() {
  try {
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  } catch (e) {
    log('settings: ' + e.message);
  }
}

// what the pages get: the settings and a few derived things
function view() {
  return {
    ...settings,
    bg: currentBackground(),
    preview: AESTHETIC_PREVIEW,
    version: app.getVersion(),
    bgUrl: bgUrl(),
    windowsUrl: windowsUrl(),
    imageUrl: imageUrl(),
    paletteColors: colors.PALETTES[settings.palette === 'cover' ? settings.lastPalette : settings.palette] || colors.PALETTES.violet,
    colorsSaved: !!winBackup,
    selftest: SELFTEST,
  };
}

function broadcastSettings() {
  const v = view();
  for (const w of allWindows()) w.webContents.send('settings', v);
}

function log(msg) {
  const line = `${new Date().toISOString()} ${msg}\n`;
  try {
    if (!logFile) logFile = path.join(app.getPath('userData'), 'rezonans.log');
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1e6) fs.renameSync(logFile, logFile + '.old');
    fs.appendFileSync(logFile, line);
  } catch {}
  if (!app.isPackaged) process.stdout.write(line);
}

// ---------- the Windows helper ----------

let host = null;
let hostInfo = null; // reply to "hello"
let quitting = false;
let lastColors = null; // the last answer about Windows colours

function hostPath() {
  return app.isPackaged ? path.join(process.resourcesPath, 'host', 'RezonansHost.exe') : path.join(__dirname, 'host', 'bin', 'RezonansHost.exe');
}

function startHost() {
  if (quitting) return;
  const exe = hostPath();
  if (!fs.existsSync(exe)) {
    log('помощник не найден: ' + exe);
    return;
  }
  host = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  readline.createInterface({ input: host.stdout }).on('line', (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return log('помощник: ' + line);
    }
    onHost(m);
  });
  host.stderr.on('data', (d) => log('помощник (ошибка): ' + String(d).trim()));
  host.stdin.on('error', (err) => {
    if (!quitting) log('канал помощника: ' + err.message);
  });
  host.on('exit', (code) => {
    log('помощник закрылся, код ' + code);
    host = null;
    hostInfo = null;
    cursorsSent = '';
    if (!quitting) setTimeout(startHost, 2000);
  });
  hostSend({ cmd: 'hello' });
}

function hostSend(o) {
  if (!quitting && host && host.stdin.writable) host.stdin.write(JSON.stringify(o) + '\n');
}

function onHost(m) {
  if (quitting && m.type !== 'log') return;
  switch (m.type) {
    case 'hello':
      hostInfo = m;
      log(`помощник готов: ${m.os}, рабочий стол ${m.raised ? 'нового типа (24H2+)' : 'классический'}, акцент: ${m.immersive}`);
      hookBar();
      hookTaskbar();
      for (const id of walls.keys()) attachWall(id);
      if (bar && barShown) registerAppBar();
      styleWindows();
      sendOwn();
      applyWinColors();
      applyShell();
      hostSend({ cmd: 'wallpaperPath' });
      hostSend({ cmd: 'status' });
      hostSend({ cmd: 'taskwins', force: true });
      break;
    case 'attached': {
      const w = walls.get(Number(m.id));
      log(`обои на экране ${m.id}: ${m.ok ? 'встали' : 'НЕ встали'} (${m.how || m.mode || ''}${m.error ? ', ' + m.error : ''}, ${m.at || ''}${m.border ? ', рамка ' + m.border : ''})`);
      if (!w) break;
      w.attached = !!m.ok;
      if (m.ok) w.win.showInactive();
      else if (!w.warned) {
        w.warned = true;
        notify('Обои не встали под значки', 'Попробуй другой способ: панель Резонанса → Система → «Способ встраивания».');
      }
      break;
    }
    case 'appbar':
      if (m.same) break;
      log(`${m.edge === 'bottom' ? 'панель задач' : 'строка'} заняла место: ${m.x},${m.y} ${m.w}×${m.h}`);
      fixTopSoon();
      break;
    case 'media':
      onMedia(m);
      break;
    case 'fg':
      onForeground(m);
      break;
    case 'audio':
      log('звук: ' + (m.event === 'default' ? 'выбрано другое устройство вывода' : 'устройства изменились (' + m.event + ')'));
      for (const w of allWindows()) w.webContents.send('audio', m);
      hostSend({ cmd: 'outputs' });
      break;
    case 'outputs':
      if (quickWin && !quickWin.isDestroyed()) quickWin.webContents.send('outputs', Array.isArray(m.list) ? m.list : []);
      break;
    case 'winColorsBackup':
      winBackup = { values: m.values, applied: { accent: false, dark: false, prev: false }, at: new Date().toISOString() };
      saveBackup();
      log('цвета Windows сохранены, чтобы их можно было вернуть');
      if (pendingColors) applyWinColors();
      break;
    case 'winColors':
      lastColors = m;
      log(`цвета Windows: ${m.restored ? 'возвращены' : m.done || '—'}${m.accentNow ? ', акцент ' + m.accentNow : ''}${m.highlightNow ? ', выделение ' + m.highlightNow : ''}${m.immersive ? ', сразу: ' + m.immersive : ''}`);
      if (panel && !panel.isDestroyed()) panel.webContents.send('info', info());
      break;
    case 'wallpaperPath':
      winWallpaper = m.path || '';
      log('обои Windows: ' + (winWallpaper || 'не нашлись'));
      broadcastSettings();
      break;
    case 'hotkey':
      if (/^switch/.test(m.key)) {
        onSwitch(m.key, Number(m.dir) || 0);
        break;
      }
      log('горячая: ' + m.key);
      if (m.key === 'start') toggleStart();
      else if (m.key === 'quick') toggleQuick();
      break;
    case 'apps':
      appList = Array.isArray(m.list) ? m.list : [];
      if (startWin && !startWin.isDestroyed()) startWin.webContents.send('apps', appList);
      break;
    case 'recent':
      recentList = Array.isArray(m.list) ? m.list : [];
      if (startWin && !startWin.isDestroyed()) startWin.webContents.send('recent', recentList);
      break;
    case 'status':
      lastStatus = m;
      if (quickWin && !quickWin.isDestroyed()) quickWin.webContents.send('status', m);
      if (bar && !bar.isDestroyed()) bar.webContents.send('status', m);
      if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.webContents.send('status', m);
      break;
    case 'taskpins':
      pinList = Array.isArray(m.list) ? m.list : [];
      sendPins();
      break;
    case 'icons':
      Object.assign(pinIcons, m.map || {});
      sendPins();
      break;
    case 'windows':
      winList = Array.isArray(m.list) ? m.list : [];
      if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.webContents.send('windows', winList);
      break;
    case 'fonts':
      log('шрифт системы: ' + (m.applied ? 'Onest' : 'как было'));
      break;
    case 'osd':
      showOsd(m);
      break;
    case 'tray':
      // Explorer's own volume icon: the Quick settings button does that
      trayList = (Array.isArray(m.list) ? m.list : []).filter((t) => !(/^explorer\.exe$/i.test(t.exe || '') && /\d\s*%/.test(t.tip || '')));
      if (trayList.length !== traySaid) {
        traySaid = trayList.length;
        log('трей: значков ' + trayList.length + (trayList.length ? ' (' + trayList.map((t) => t.exe || '?').join(', ') + ')' : ''));
      }
      if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.webContents.send('tray', trayList);
      if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible()) {
        trayWin.webContents.send('tray', trayList);
        placeTray();
      }
      break;
    case 'guard':
      onGuard(!!m.on);
      break;
    case 'probe':
      onProbe(m);
      break;
    case 'log':
      log('помощник: ' + m.msg);
      break;
    default:
      break;
  }
}

function hwndOf(win) {
  const b = win.getNativeWindowHandle();
  return (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString();
}

function sendOwn() {
  hostSend({ cmd: 'own', hwnds: allWindows().map(hwndOf) });
}

function allWindows() {
  const list = [...walls.values()].map((w) => w.win);
  list.push(bar, island, panel, startWin, quickWin, taskbarWin, osdWin, trayWin, menuWin, switchWin);
  return list.filter((w) => w && !w.isDestroyed());
}

function toggleStart() {
  if (startWin && !startWin.isDestroyed() && startWin.isVisible()) return hideStart();
  showStart();
}
function toggleQuick() {
  if (quickWin && !quickWin.isDestroyed() && quickWin.isVisible()) return hideQuick();
  showQuick();
}

// rounded corners and a quiet border for the panel (Windows 11)
// the panel is see-through now and draws its own corners and border: Windows'
// rounding would cut its shadow off
function styleWindows() {}

function fontsDir() {
  return app.isPackaged ? path.join(process.resourcesPath, 'fonts') : path.join(__dirname, 'build', 'fonts');
}

// the system font and the Win-key / Start / tray takeover; sent on every start
// because installed fonts and hooks last only for the session
function applyShell() {
  if (!hostInfo) return;
  if (settings.winFont) hostSend({ cmd: 'fontsInstall', dir: fontsDir() });
  else hostSend({ cmd: 'fontsRestore' });
  applyCursors();
  sendHooks();
}

// the pointers, drawn by the helper in the palette's colours ("from the cover":
// the colours of what's playing, as the bar works them out from the cover;
// the last fixed palette until it has)
let cursorsSent = '';
let coverNow = null;
function applyCursors(force) {
  if (!hostInfo) return;
  if (!settings.winCursors) {
    if (cursorsSent !== 'off') hostSend({ cmd: 'cursorsRestore' });
    cursorsSent = 'off';
    return;
  }
  const pal = settings.palette === 'cover' ? settings.lastPalette : settings.palette;
  const style = settings.cursorStyle === 'auto' ? (settings.appearance === 'aesthetic' ? 'authentic' : 'original') : settings.cursorStyle;
  const [c1, c2, c3] = style === 'authentic'
    ? ['#7670a8', '#e3e3f2', '#b6a9dc']
    : settings.palette === 'cover' && coverNow ? coverNow : colors.PALETTES[pal] || colors.PALETTES.violet;
  const sig = [style, c1, c2, c3].join();
  if (!force && sig === cursorsSent) return;
  cursorsSent = sig;
  hostSend({ cmd: 'cursorsSet', c1, c2, c3, style });
}

// ---------- anti-cheat: the shell sleeps while CS2 runs ----------
// The helper watches for those processes and says so; Резонанс then drops the
// Win-key/Start hooks (what an anti-cheat might take for a cheat) and hides its
// own windows, so nothing of ours is in the way during a match. It all comes
// back the moment the game is closed. Chosen in the settings (guardGames).
let acGuard = false;

function shellKeysWanted() {
  return !!settings.shellKeys && !(acGuard && settings.guardGames);
}

// the volume keys show Резонанс's pill instead of Windows' flyout
function osdWanted() {
  return !!settings.shellOsd && !(acGuard && settings.guardGames);
}

function sendHooks() {
  const alttab = !!settings.shellAltTab && !(acGuard && settings.guardGames);
  if (!alttab && sw) hideSwitcher();
  hostSend({ cmd: 'shellHooks', on: shellKeysWanted(), osd: osdWanted(), alttab });
}

function onGuard(on) {
  if (on === acGuard) return;
  acGuard = on;
  if (!settings.guardGames) return; // the user keeps the shell on in games
  log(on ? 'запущена CS2 — оболочка засыпает (безопасно для анти-чита)' : 'CS2 закрыта — оболочка снова включена');
  sendHooks();
  setTopHidden(on, 'guard');
  for (const w of walls.values()) {
    if (w.win.isDestroyed()) continue;
    w.paused = on;
    w.win.webContents.send('pause', on);
  }
  if (on) {
    hideStart();
    hideQuick();
    hidePanel();
  } else fixTopSoon();
}

// ---------- what's playing ----------

let lastMedia = null;
let lyricKey = '';
let lyricTimer = 0;
let lyricData = null;

function trackKey(m) {
  return m && m.status && m.status !== 'none' ? `${m.app}|${m.title}|${m.artist}` : '';
}

function onMedia(m) {
  lastMedia = m.thumb !== undefined || !lastMedia ? m : { ...m, thumb: lastMedia.thumb };
  if (m.status === 'none') lastMedia = { status: 'none' };
  for (const w of mediaWindows()) w.webContents.send('media', m);
  const key = trackKey(lastMedia);
  if (key !== lyricKey) {
    lyricKey = key;
    lyricData = null;
    sendLyrics();
    clearTimeout(lyricTimer);
    // titles settle in a moment (some players send the title before the artist)
    if (key && settings.text === 'lyrics') lyricTimer = setTimeout(() => loadLyrics(key), 700);
  }
}

function mediaWindows() {
  const list = [...walls.values()].map((w) => w.win);
  list.push(bar, island, panel, quickWin, startWin, taskbarWin, trayWin);
  return list.filter((w) => w && !w.isDestroyed());
}

async function loadLyrics(key, fresh = false) {
  if (!lastMedia || key !== trackKey(lastMedia)) return;
  const m = lastMedia;
  try {
    const r = await lyrics.find(m, fresh);
    if (key !== lyricKey) return;
    lyricData = r ? { key, ...r } : { key, none: true };
    log(`текст песни «${m.title}»: ${r ? (r.synced ? 'синхронный, строк ' + r.lines.length : r.instrumental ? 'без слов' : 'обычный') : 'не нашёлся'}`);
  } catch (e) {
    if (key !== lyricKey) return;
    lyricData = { key, none: true, error: true };
    log('текст песни: ' + e.message);
  }
  sendLyrics();
}

function sendLyrics() {
  for (const w of walls.values()) if (!w.win.isDestroyed()) w.win.webContents.send('lyrics', lyricData);
}

// ---------- backgrounds from files ----------

let winWallpaper = '';
let bgStamp = Date.now();

function currentBackground() {
  return settings.appearance === 'aesthetic' ? settings.aestheticBg : settings.bg;
}

function bgUrl() {
  if (currentBackground() === 'windows') return windowsUrl();
  if (currentBackground() === 'image') return imageUrl();
  return '';
}

const windowsUrl = () => (winWallpaper ? `rez://bg/windows?v=${stamp(winWallpaper)}` : '');
const imageUrl = () => (settings.bgImage ? `rez://bg/image?v=${stamp(settings.bgImage)}` : '');

function stamp(file) {
  try {
    return Math.round(fs.statSync(file).mtimeMs) + '-' + bgStamp;
  } catch {
    return String(bgStamp);
  }
}

function mimeOf(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.slice(0, 3).toString() === 'GIF') return 'image/gif';
  if (buf[0] === 0x42 && buf[1] === 0x4d) return 'image/bmp';
  return 'application/octet-stream';
}

function serveImages() {
  protocol.handle('rez', async (req) => {
    try {
      const u = new URL(req.url);
      if (u.host !== 'bg') return new Response('', { status: 404 });
      const file = u.pathname === '/windows' ? winWallpaper : u.pathname === '/image' ? settings.bgImage : '';
      if (!file) return new Response('', { status: 404 });
      const buf = await fs.promises.readFile(file);
      return new Response(buf, { headers: { 'content-type': mimeOf(buf), 'cache-control': 'no-cache' } });
    } catch {
      return new Response('', { status: 404 });
    }
  });
}

// ---------- wallpaper ----------

const walls = new Map(); // display id -> { win, display, attached, paused }
const preload = path.join(__dirname, 'preload.js');
const webPrefs = { preload, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, spellcheck: false };

// ---------- a window's page crashed, or the drawing process went down ----------
// Seen on some PCs (a graphics-driver hiccup, two live wallpapers fighting over
// the desktop): the window stays, but its page is gone — an empty frosted box,
// the waves vanish. Log it and bring the page back instead of leaving it blank.
function guardPage(win, name, recover) {
  win.webContents.on('render-process-gone', (e, d) => {
    log(`окно «${name}» потеряло страницу: ${d && d.reason} (код ${d && d.exitCode})`);
    setTimeout(() => {
      try {
        recover();
      } catch (er) {
        log('восстановление: ' + er.message);
      }
    }, 300);
  });
  win.webContents.on('unresponsive', () => log(`окно «${name}» не отвечает`));
  // the page's own errors go to the log: an empty window then says why
  let said = 0;
  win.webContents.on('console-message', (e, lvl, msg, line, src) => {
    const level = typeof e.level === 'string' ? e.level : lvl === 3 ? 'error' : '';
    if (level !== 'error' || said >= 20) return;
    said++;
    const text = typeof e.message === 'string' ? e.message : msg;
    const where = String(e.sourceId || src || '').split('/').pop() + ':' + (e.lineNumber || line || '');
    log(`окно «${name}»: ошибка страницы: ${text} (${where})`);
  });
}

// A window that is up but shows nothing (seen after an update: the bar and the
// taskbar came up as empty strips until Резонанс was restarted): a few seconds
// after it appears, its picture is checked; an empty one is made again — at
// most twice in five minutes, so a driver that keeps failing doesn't loop.
const blankRedo = {};
function watchBlank(win, name, recover) {
  for (const ms of [3500, 9000]) {
    setTimeout(async () => {
      if (!win || win.isDestroyed() || !win.isVisible() || topHide.size > 0) return;
      let img;
      try {
        img = await win.webContents.capturePage();
      } catch {
        return;
      }
      if (win.isDestroyed() || !win.isVisible()) return;
      const bmp = img.isEmpty() ? null : img.toBitmap();
      let drawn = 0;
      if (bmp) for (let i = 3; i < bmp.length; i += 64) if (bmp[i] > 40) drawn++;
      if (drawn > 4) return;
      const now = Date.now();
      const list = (blankRedo[name] || []).filter((t) => now - t < 5 * 60 * 1000);
      if (list.length >= 2) return log(`окно «${name}» пустое — уже пересоздавал дважды, жду`);
      list.push(now);
      blankRedo[name] = list;
      log(`окно «${name}» показано, но пустое — создаю заново`);
      try {
        recover();
      } catch (er) {
        log('восстановление: ' + er.message);
      }
    }, ms);
  }
}

// a menu may open while its page is still loading (just created, or brought
// back after a crash): its "open" goes out only when the page can hear it
function whenLoaded(win, fn) {
  if (!win || win.isDestroyed()) return;
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', fn);
  else fn();
}

// the drawing process itself went down: every page needs a fresh start
let recoveredAt = 0;
function recoverAll(why) {
  // a driver that keeps falling over must not turn this into a rebuild loop
  if (Date.now() - recoveredAt < 20000) return log('восстановление пропущено (было только что): ' + why);
  recoveredAt = Date.now();
  log('восстанавливаю окна: ' + why);
  for (const w of [panel, startWin, quickWin]) if (w && !w.isDestroyed()) w.destroy();
  scheduleRebuild(why);
}

function createWallpapers() {
  for (const d of screen.getAllDisplays()) createWall(d);
}

function createWall(d) {
  const win = new BrowserWindow({
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: d.bounds.height,
    frame: false,
    show: false,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    thickFrame: false, // no resize border: the picture must reach every edge
    backgroundColor: '#0f0b16',
    title: 'Rezonans wallpaper',
    webPreferences: webPrefs,
  });
  win.setIgnoreMouseEvents(true);
  win.loadFile(path.join(__dirname, 'app', 'wallpaper.html'), { query: { screen: String(d.id), primary: d.id === screen.getPrimaryDisplay().id ? '1' : '0' } });
  guardPage(win, 'обои', () => scheduleRebuild('страница обоев упала'));
  win.once('ready-to-show', () => {
    attachWall(d.id);
    if (lastMedia) win.webContents.send('media', lastMedia);
    if (lyricData) win.webContents.send('lyrics', lyricData);
  });
  win.on('closed', () => {
    const w = walls.get(d.id);
    if (w && w.win === win) walls.delete(d.id);
    // Explorer restarted (its desktop took our window down with it): build again
    if (!quitting && settings.wallpaper && w && !w.closing) scheduleRebuild('обои закрылись');
  });
  walls.set(d.id, { win, display: d, attached: false, paused: false, closing: false });
}

function attachWall(id) {
  const w = walls.get(id);
  if (!w || !hostInfo || w.win.isDestroyed()) return;
  const r = screen.dipToScreenRect(null, w.display.bounds);
  hostSend({ cmd: 'attach', id: String(id), hwnd: hwndOf(w.win), x: r.x, y: r.y, w: r.width, h: r.height, mode: settings.attachMode });
  sendOwn();
}

function closeWallpapers() {
  for (const w of walls.values()) {
    w.closing = true;
    if (!w.win.isDestroyed()) w.win.destroy();
  }
  walls.clear();
  hostSend({ cmd: 'refreshWallpaper' });
}

// rest while a window covers the whole screen (saves the graphics card)
function onForeground(m) {
  // the open windows: for the taskbar, and for Alt+Tab even without it
  if ((taskbarWin && !taskbarWin.isDestroyed()) || settings.shellAltTab) hostSend({ cmd: 'taskwins' });
  // a maximised window in front: the see-through taskbar turns frosted under it
  const own = m.hwnd && allWindows().some((w) => hwndOf(w) === m.hwnd);
  if (!own) {
    fgMax = !!(m.max || m.full) && !m.desktop;
    updateTaskbarClear();
  }
  // the card of tray icons stays while a program's menu is up (its hidden window
  // in front); it goes when a real window or the desktop comes to the front
  if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible() && m.hwnd !== hwndOf(trayWin) && (m.visible || m.desktop) && Date.now() - trayClickAt > 400) {
    const own = allWindows().some((w) => w !== taskbarWin && hwndOf(w) === m.hwnd);
    if (!own) hideTray();
  }
  // another window came to the front: the panel steps away (in case Windows
  // didn't give it the focus, so it never heard the click elsewhere)
  if (panel && !panel.isDestroyed() && panel.isVisible() && m.hwnd && m.hwnd !== hwndOf(panel) && Date.now() - panelShownAt > 700 && !dialogOpen && !SELFTEST_PANEL) {
    const own = allWindows().some((w) => hwndOf(w) === m.hwnd);
    if (!own) hidePanel();
  }
  for (const w of walls.values()) {
    if (w.win.isDestroyed()) continue;
    const r = screen.dipToScreenRect(null, w.display.bounds);
    const same = Math.abs(r.x - m.mx) < 4 && Math.abs(r.y - m.my) < 4 && Math.abs(r.width - m.mw) < 6 && Math.abs(r.height - m.mh) < 6;
    const covered = !m.desktop && same && (m.full || m.max);
    if (covered !== w.paused) {
      w.paused = covered;
      w.win.webContents.send('pause', covered);
    }
  }
  // a full-screen game or video on the main screen: the bar and the island step aside
  const p = screen.dipToScreenRect(null, screen.getPrimaryDisplay().bounds);
  const onMain = Math.abs(p.x - m.mx) < 4 && Math.abs(p.y - m.my) < 4;
  setCaptionClearance(!own && !m.desktop && !!m.captionCovered);
  setTopHidden(!m.desktop && m.full && onMain, 'fg');
  // another window just came to the front: make sure the bar and the island are
  // still above it, or the logo stops taking clicks (after a snip, after a reboot)
  assertTop();
  // a capture overlay closing can take a beat to really leave the top
  setTimeout(() => assertTop(true), 300);
  setTimeout(() => assertTop(true), 900);
}

// keep the bar and the island clickable: back on top when something else took it.
// A screen-capture overlay (Win+Shift+S) or Explorer drawing over them after a
// reboot leaves them below, where clicks never reach them. Re-asserting their
// topmost standing — on each foreground change and on a short timer — brings
// them back. setAlwaysOnTop re-applies the topmost flag without any flicker, so
// they climb back above a capture overlay that was itself topmost a moment ago.
function liftTop() {
  if (topHide.size !== 0) return;
  if (!captionClearance) {
    for (const w of [bar, island]) if (w && !w.isDestroyed() && w.isVisible()) w.moveTop();
  }
  if (taskbarWin && !taskbarWin.isDestroyed() && taskbarWin.isVisible()) taskbarWin.setAlwaysOnTop(true, 'floating');
  probeBar();
}

let lastAssert = 0;
function assertTop(force) {
  if (topHide.size !== 0) return;
  const now = Date.now();
  if (!force && now - lastAssert < 300) return;
  lastAssert = now;
  for (const w of captionClearance ? [] : [bar, island]) {
    if (!w || w.isDestroyed()) continue;
    if (!w.isVisible()) w.showInactive();
    try {
      w.setAlwaysOnTop(true, 'screen-saver');
      w.moveTop();
    } catch {}
  }
  placeTop(taskbarWin);
}

// ---------- the bar ----------

let bar = null;
let barShown = false;
const topHide = new Set();
let captionClearance = false;

function setCaptionClearance(on) {
  if (captionClearance === on) return;
  captionClearance = on;
  log('строка и остров: ' + (on ? 'пропускаю заголовок активного окна' : 'заголовок больше не перекрыт'));
  placeTop(bar);
  placeTop(island);
  if (!on) probeSoon();
}

function createBar() {
  const d = screen.getPrimaryDisplay();
  bar = new BrowserWindow({
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: BAR_H,
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: false,
    thickFrame: false,
    backgroundColor: '#00000000',
    backgroundMaterial: 'acrylic',
    title: 'Rezonans bar',
    webPreferences: webPrefs,
  });
  bar.loadFile(path.join(__dirname, 'app', 'bar.html'));
  guardPage(bar, 'строка', () => scheduleRebuild('страница строки упала'));
  bar.once('ready-to-show', () => {
    bar._ready = true;
    placeTop(bar);
    watchBlank(bar, 'строка', () => scheduleRebuild('строка пустая'));
    barShown = true;
    registerAppBar();
    sendOwn();
    if (lastMedia) bar.webContents.send('media', lastMedia);
    // the island stays above the bar
    if (island && !island.isDestroyed() && topHide.size === 0 && !captionClearance) island.moveTop();
  });
  bar.on('closed', () => {
    bar = null;
    barShown = false;
  });
  hookBar();
}

function registerAppBar(fresh) {
  if (!bar || bar.isDestroyed()) return;
  const d = screen.getPrimaryDisplay();
  const r = screen.dipToScreenRect(null, d.bounds);
  hostSend({ cmd: 'appbar', fresh: !!fresh, hwnd: hwndOf(bar), x: r.x, y: r.y, w: r.width, h: r.height, height: Math.round(BAR_H * d.scaleFactor) });
}

let hooked = null;
function hookBar() {
  if (!bar || !hostInfo || hooked === bar) return;
  hooked = bar;
  const num = (b) => (b && b.length >= 8 ? Number(b.readBigInt64LE(0)) : b && b.length >= 4 ? b.readInt32LE(0) : 0);
  bar.hookWindowMessage(hostInfo.appbarMsg, (wParam, lParam) => {
    const code = num(wParam);
    if (code === 1) registerAppBar(); // ABN_POSCHANGED: the taskbar moved or changed size
    if (code === 2) setTopHidden(num(lParam) !== 0, 'fullscreen'); // ABN_FULLSCREENAPP
  });
  // Explorer restarted: the app bar has to be registered again
  bar.hookWindowMessage(hostInfo.taskbarCreated, () => setTimeout(() => registerAppBar(true), 1500));
}

// Why the bar and the island step aside: an anti-cheat game ('guard'), a
// full-screen window ('fg', 'fullscreen': a game, a video, the overlay a
// screenshot tool puts up for a moment). They go to the very back, below the
// desktop, and come back on top after — but are never hidden: the bar never
// takes the focus, and such a window hidden and shown again comes back deaf to
// clicks (the logo after a snip or a game; reproduced on the build machine).
function setTopHidden(hide, why) {
  const before = [...topHide].join(', ');
  if (hide) topHide.add(why);
  else topHide.delete(why);
  const now = [...topHide].join(', ');
  if (now !== before) log('строка и остров: ' + (now ? 'в стороне (' + now + ')' : 'снова сверху'));
  placeTop(bar);
  placeTop(island);
  placeTop(taskbarWin);
  if (topHide.size === 0 && !captionClearance) {
    if (island && !island.isDestroyed()) island.moveTop();
    probeSoon();
  }
}

function placeTop(w) {
  if (!w || w.isDestroyed() || !w._ready) return;
  if (topHide.size !== 0 || (captionClearance && w !== taskbarWin)) {
    // a window not shown yet just waits: its first showing is a normal one
    if (w.isVisible()) hostSend({ cmd: 'toBack', hwnd: hwndOf(w) });
    return;
  }
  if (!w.isVisible()) w.showInactive();
  try {
    if (w === taskbarWin) w.setAlwaysOnTop(true, 'floating');
    else {
      w.setAlwaysOnTop(true, 'screen-saver');
      w.moveTop();
    }
  } catch {}
}

// ---------- is the logo really reachable? ----------
// Now and then the helper says which window sits under the logo. When it isn't
// the bar (a capture overlay left behind, a window in a higher layer), or the bar
// lost its "always on top", lets clicks through or was hidden by the system, the
// bar is put back on top — and the log says what was there.
let probeSaid = '';
function probeBar() {
  if (!bar || bar.isDestroyed() || !bar._ready || captionClearance || topHide.size !== 0 || !bar.isVisible()) return;
  const b = bar.getBounds();
  const p = screen.dipToScreenPoint({ x: b.x + 44, y: b.y + Math.round(BAR_H / 2) });
  hostSend({ cmd: 'probe', hwnd: hwndOf(bar), x: Math.round(p.x), y: Math.round(p.y) });
}

let probeTimers = [];
function probeSoon() {
  for (const t of probeTimers) clearTimeout(t);
  probeTimers = [400, 1500].map((ms) => setTimeout(probeBar, ms));
}

function onProbe(m) {
  if (!bar || bar.isDestroyed() || captionClearance || topHide.size !== 0) return;
  // another app's menu or tooltip over the logo goes away by itself
  const passing = /^(#32768|tooltips_class32|SysShadow)$/.test(m.cls || '');
  const ok = (m.mine || passing) && m.topmost && !m.transparent && !m.cloaked;
  const said = ok
    ? 'логотип доступен'
    : 'логотип недоступен:' +
      (m.mine || passing ? '' : ` сверху «${m.cls || 'ничего'}» (${m.exe || '?'}${m.own ? ', наше окно' : ''})`) +
      (m.topmost ? '' : ', строка не поверх всех') +
      (m.transparent ? ', строка пропускает клики' : '') +
      (m.cloaked ? ', строка спрятана системой' : '') +
      (m.visible ? '' : ', строка не видна');
  if (said !== probeSaid) {
    log('проверка строки: ' + said);
    probeSaid = said;
  }
  if (ok) return;
  if (m.transparent) bar.setIgnoreMouseEvents(false);
  try {
    bar.setAlwaysOnTop(false);
    bar.setAlwaysOnTop(true, 'screen-saver');
    bar.moveTop();
  } catch {}
  if (island && !island.isDestroyed() && island.isVisible()) island.moveTop();
}

// When the bar takes its strip, the work area shrinks and Chromium "helpfully"
// moves every window of ours that sticks out of the new work area into it — the
// bar and the island would end up 36 px lower, with a gap above. Put them back.
function fixTop() {
  const d = screen.getPrimaryDisplay();
  if (bar && !bar.isDestroyed()) {
    const b = bar.getBounds();
    const off = (p, q, tol) => Math.abs(p - q) > tol;
    if (off(b.x, d.bounds.x, 2) || off(b.y, d.bounds.y, 2) || off(b.width, d.bounds.width, 4) || off(b.height, BAR_H, 3)) {
      log(`строка съехала: ${b.x},${b.y} ${b.width}×${b.height} — возвращаю наверх`);
      bar.setBounds({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: BAR_H });
    }
  }
  if (island && !island.isDestroyed()) {
    const want = islandBounds();
    const b = island.getBounds();
    if (Math.abs(b.x - want.x) > 2 || Math.abs(b.y - want.y) > 2) island.setBounds(want);
  }
  if (taskbarWin && !taskbarWin.isDestroyed()) {
    const want = taskbarBounds();
    const b = taskbarWin.getBounds();
    if (Math.abs(b.x - want.x) > 2 || Math.abs(b.y - want.y) > 2 || Math.abs(b.width - want.width) > 4 || Math.abs(b.height - want.height) > 3) {
      log(`панель задач съехала: ${b.x},${b.y} ${b.width}×${b.height} — возвращаю вниз`);
      taskbarWin.setBounds(want);
    }
  }
  // keep the bar and the island above Explorer, which can draw over them after a
  // reboot — otherwise the logo stops taking clicks
  if (topHide.size === 0 && !captionClearance) {
    for (const w of [bar, island]) {
      if (!w || w.isDestroyed()) continue;
      if (!w.isVisible()) w.showInactive();
      w.moveTop();
    }
  }
}

let fixTimers = [];
function fixTopSoon() {
  for (const t of fixTimers) clearTimeout(t);
  fixTimers = [150, 600, 1800].map((ms) => setTimeout(fixTop, ms));
}

function closeBar() {
  if (bar && !bar.isDestroyed()) {
    hostSend({ cmd: 'appbarRemove', hwnd: hwndOf(bar) });
    bar.destroy();
  }
  bar = null;
  barShown = false;
  hooked = null;
}

// ---------- the island ----------

let island = null;

function islandBounds() {
  const d = screen.getPrimaryDisplay();
  return { x: Math.round(d.bounds.x + (d.bounds.width - ISL_W) / 2), y: d.bounds.y, width: ISL_W, height: ISL_H };
}

function createIsland() {
  island = new BrowserWindow({
    ...islandBounds(),
    frame: false,
    transparent: true,
    show: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: false,
    thickFrame: false,
    backgroundColor: '#00000000',
    title: 'Rezonans island',
    webPreferences: webPrefs,
  });
  island.setAlwaysOnTop(true, 'screen-saver');
  island.setIgnoreMouseEvents(true, { forward: true });
  island.loadFile(path.join(__dirname, 'app', 'island.html'));
  guardPage(island, 'остров', () => scheduleRebuild('страница острова упала'));
  const isl = island;
  island.once('ready-to-show', () => {
    island._ready = true;
    placeTop(island);
    nudgePaint(isl);
    fixTopSoon();
    sendOwn();
    if (lastMedia) island.webContents.send('media', lastMedia);
  });
  island.on('closed', () => {
    island = null;
  });
}

// A see-through window shown at start can stay blank (nothing on screen at all)
// until it is resized: nudge it by a pixel and back, and ask for a fresh
// picture, a few times while everything else is still starting.
function nudgePaint(win) {
  for (const ms of [200, 900, 2500, 6000]) {
    setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      const b = win.getBounds();
      win.setBounds({ ...b, height: b.height - 1 });
      win.setBounds(b);
      if (!win.isVisible() && topHide.size === 0) win.showInactive();
      win.webContents.invalidate();
    }, ms);
  }
}

function closeIsland() {
  if (island && !island.isDestroyed()) island.destroy();
  island = null;
}

// ---------- the panel (Резонанс's own menu) ----------

let panel = null;
let panelHiddenAt = 0;
let panelShownAt = 0;
let dialogOpen = false;

function createPanel() {
  // see-through like Start and Quick settings: on some PCs an ordinary (or
  // acrylic) window of ours stays an empty box although its page has drawn —
  // the see-through ones always show. The page draws the panel and its shadow.
  panel = new BrowserWindow({
    width: PANEL_W + 2 * SHELL_PAD,
    height: PANEL_H + 2 * SHELL_PAD,
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    hasShadow: false,
    roundedCorners: false,
    transparent: true,
    thickFrame: false,
    backgroundColor: '#00000000',
    title: 'Резонанс',
    webPreferences: webPrefs,
  });
  panel.loadFile(path.join(__dirname, 'app', 'panel.html'));
  guardPage(panel, 'панель', () => {
    const was = panel && !panel.isDestroyed() && panel.isVisible();
    if (panel && !panel.isDestroyed()) panel.destroy();
    panel = null;
    if (was) showPanel('bar');
  });
  panel.on('blur', () => {
    if (dialogOpen || SELFTEST_PANEL) return;
    // the click that opened it can arrive just after show and steal focus back
    if (Date.now() - panelShownAt < 400) return;
    hidePanel();
  });
  panel.on('closed', () => {
    panel = null;
  });
  panel.once('ready-to-show', () => {
    sendOwn();
    if (lastMedia) panel.webContents.send('media', lastMedia);
  });
}

let SELFTEST_PANEL = false;

function hidePanel() {
  if (!panel || panel.isDestroyed() || !panel.isVisible()) return;
  panelHiddenAt = Date.now();
  panel.webContents.send('panel', { open: false });
  panel.hide();
}

// from: 'bar' (drops from the logo) | 'tray' (rises above the tray icon) | 'center'
function showPanel(from = 'bar', tab) {
  if (!panel || panel.isDestroyed()) createPanel();
  const target = from === 'tray' && tray ? tray.getBounds() : null;
  const d = target ? screen.getDisplayNearestPoint({ x: target.x + 1, y: target.y + 1 }) : screen.getPrimaryDisplay();
  const wa = d.id === screen.getPrimaryDisplay().id ? shellArea() : d.workArea;
  const h = Math.min(PANEL_H, wa.height - 20);
  let x;
  let y;
  if (from === 'tray' && target) {
    x = Math.round(Math.max(wa.x + 10, Math.min(wa.x + wa.width - PANEL_W - 10, target.x + target.width / 2 - PANEL_W / 2)));
    y = target.y > d.bounds.y + d.bounds.height / 2 ? wa.y + wa.height - h - 10 : wa.y + 10;
  } else if (from === 'center') {
    x = Math.round(wa.x + (wa.width - PANEL_W) / 2);
    y = Math.round(wa.y + (wa.height - h) / 2);
  } else {
    x = wa.x + 8;
    y = wa.y + 8;
  }
  panel.setBounds({ x: x - SHELL_PAD, y: y - SHELL_PAD, width: PANEL_W + 2 * SHELL_PAD, height: h + 2 * SHELL_PAD });
  const openMsg = { open: true, from: from === 'tray' && y > wa.y + 20 ? 'bottom' : 'top', tab: tab || null };
  const p = panel;
  const send = () => {
    p.webContents.send('panel', openMsg);
    p.webContents.send('info', info());
    if (lastMedia) p.webContents.send('media', lastMedia);
  };
  // the window comes up once the page has drawn the open panel (it says so),
  // or after a moment anyway; a page that never answers is loaded again
  panelPainted = false;
  panelTimers.forEach(clearTimeout);
  panelReveal = () => {
    if (p.isDestroyed() || p.isVisible()) return;
    p.show();
    p.focus();
    panelShownAt = Date.now();
    if (island && !island.isDestroyed() && topHide.size === 0 && !captionClearance) island.moveTop();
  };
  whenLoaded(p, () => {
    if (p.isDestroyed()) return;
    send();
    panelTimers = [
      setTimeout(() => panelReveal && panelReveal(), 90),
      setTimeout(() => {
        if (panelPainted || p.isDestroyed() || !p.isVisible()) return;
        log('панель: страница не нарисовалась — загружаю заново');
        p.webContents.once('did-finish-load', () => !p.isDestroyed() && send());
        p.webContents.reload();
      }, 1800),
    ];
  });
}

let panelPainted = false;
let panelReveal = null;
let panelTimers = [];
function panelDrawn() {
  panelPainted = true;
  clearTimeout(panelTimers[0]);
  if (panelReveal) panelReveal();
}

function togglePanel(from, tab) {
  if (panel && !panel.isDestroyed() && panel.isVisible()) {
    log('панель: закрываю (' + from + ')');
    return hidePanel();
  }
  // the click that took the focus away from the panel has just closed it
  if (Date.now() - panelHiddenAt < 350) return log('панель: только что закрылась — не открываю снова');
  log('панель: открываю (' + from + ')');
  showPanel(from, tab);
}

// ---------- the Start menu and the Quick settings (instead of Windows') ----------

let startWin = null;
let quickWin = null;
let appList = []; // the apps, cached between opens
let recentList = [];
let lastStatus = {};

function shellPrefs() {
  return { preload, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, spellcheck: false };
}

function createShellWindow(w, h) {
  return new BrowserWindow({
    width: w,
    height: h,
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    hasShadow: false,
    roundedCorners: false,
    transparent: true,
    thickFrame: false,
    backgroundColor: '#00000000',
    title: 'Резонанс',
    webPreferences: shellPrefs(),
  });
}

function styleShell(win) {
  if (win && !win.isDestroyed()) hostSend({ cmd: 'style', hwnd: hwndOf(win), corner: 2, border: '#3a2d58', dark: true });
}

function createStart() {
  startWin = createShellWindow(START_W + 2 * SHELL_PAD, START_H + 2 * SHELL_PAD);
  startWin.loadFile(path.join(__dirname, 'app', 'start.html'));
  guardPage(startWin, 'Пуск', () => {
    const was = startWin && !startWin.isDestroyed() && startWin.isVisible();
    if (startWin && !startWin.isDestroyed()) startWin.destroy();
    startWin = null;
    if (was) showStart();
  });
  startWin.on('blur', () => {
    if (SELFTEST_PANEL) return;
    hideStart();
  });
  startWin.on('closed', () => {
    startWin = null;
  });
  startWin.once('ready-to-show', () => sendOwn());
}

function createQuick() {
  quickWin = createShellWindow(QUICK_W + 2 * SHELL_PAD, QUICK_H + 2 * SHELL_PAD);
  quickWin.loadFile(path.join(__dirname, 'app', 'quick.html'));
  guardPage(quickWin, 'быстрые настройки', () => {
    const was = quickWin && !quickWin.isDestroyed() && quickWin.isVisible();
    if (quickWin && !quickWin.isDestroyed()) quickWin.destroy();
    quickWin = null;
    if (was) showQuick();
  });
  quickWin.on('blur', () => {
    if (SELFTEST_PANEL) return;
    hideQuick();
  });
  quickWin.on('closed', () => {
    quickWin = null;
  });
  quickWin.once('ready-to-show', () => sendOwn());
}

let startHiddenAt = 0;
let quickHiddenAt = 0;

// the taskbar's Start and Quick buttons stay lit while their menu is open
const menusOpen = { start: false, quick: false };
function tbMenus(m) {
  if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.webContents.send('shell', m);
  if ('start' in m) menusOpen.start = !!m.start;
  if ('quick' in m) menusOpen.quick = !!m.quick;
  updateTaskbarClear();
}

// The see-through taskbar (a setting): clear over the wallpaper, frosted again
// while Start or Quick settings is open or a maximised window is in front.
let fgMax = false;
let tbClear = null;
function updateTaskbarClear() {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  const clear = !!settings.taskbarClear && !fgMax && !menusOpen.start && !menusOpen.quick;
  if (clear === tbClear) return;
  tbClear = clear;
  taskbarWin.webContents.send('shell', { clear });
}

// ---------- the window switcher (Alt+Tab, instead of Windows') ----------
// The helper takes Alt+Tab and says each step; the list is the open windows as
// the taskbar knows them, front one first (the order windows were last used).
// Alt let go: the chosen window comes to the front. It never takes the focus.

let switchWin = null;
let sw = null; // { list, i } while the switcher is up
const SW_COLS = 5; // at most this many cards in a row

function createSwitcher() {
  switchWin = new BrowserWindow({
    width: 400,
    height: 200,
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: true,
    roundedCorners: true,
    backgroundColor: '#00000000',
    backgroundMaterial: 'acrylic',
    title: 'Резонанс — окна',
    webPreferences: webPrefs,
  });
  const w = switchWin;
  w.setAlwaysOnTop(true, 'screen-saver');
  w.loadFile(path.join(__dirname, 'app', 'switcher.html'));
  guardPage(w, 'переключатель окон', () => {
    if (switchWin === w) switchWin = null;
    if (!w.isDestroyed()) w.destroy();
  });
  w.once('ready-to-show', () => {
    styleShell(w);
    sendOwn();
  });
  w.on('closed', () => {
    if (switchWin === w) switchWin = null;
  });
}

function onSwitch(key, dir) {
  if (key === 'switchStart') {
    const list = winList.slice(0, 24);
    if (!list.length) return;
    // the one in front is first: Alt+Tab goes to the one before it
    const front = list.findIndex((w) => w.active);
    const base = front === -1 ? -1 : front;
    const i = ((dir < 0 ? base - 1 : base + 1) + list.length) % list.length;
    sw = { list, i, cols: 1, token: Date.now() };
    showSwitcher();
    hostSend({ cmd: 'taskwins', force: true });
    captureThumbs(sw.token);
  } else if (key === 'switchStep' && sw) {
    sw.i = (sw.i + (dir < 0 ? -1 : 1) + sw.list.length) % sw.list.length;
    sendSwitch();
  } else if (key === 'switchRow' && sw) {
    const n = sw.list.length;
    sw.i = (((sw.i + dir * sw.cols) % n) + n) % n;
    sendSwitch();
  } else if (key === 'switchDone' && sw) {
    const w = sw.list[sw.i];
    hideSwitcher();
    if (w) hostSend({ cmd: 'front', hwnd: w.hwnd });
  } else if (key === 'switchCancel') hideSwitcher();
}

// Task View's look: the whole screen, dimmed, with a live picture of each window
// (a capture of the window itself, taken as the switcher opens) in a grid.
function showSwitcher() {
  if (!switchWin || switchWin.isDestroyed()) createSwitcher();
  const full = screen.getPrimaryDisplay().bounds;
  // as many columns as fit, at most SW_COLS: up/down move by a row of these
  const fit = Math.max(1, Math.floor((full.width - 120) / 284));
  sw.cols = Math.max(1, Math.min(SW_COLS, fit, sw.list.length));
  switchWin.setBounds(full);
  const w = switchWin;
  whenLoaded(w, () => {
    if (w.isDestroyed() || !sw) return;
    // on screen first, then the cards come in (so their animation is seen)
    w.showInactive();
    w.moveTop();
    setTimeout(sendSwitch, 16);
  });
}

// The window pictures: Electron's own capture of each window, matched to the
// window by its handle. Arrives a moment after the cards; minimised windows (and
// any that can't be captured) keep their app icon.
async function captureThumbs(token) {
  let srcs = [];
  try {
    srcs = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 512, height: 320 }, fetchWindowIcons: false });
  } catch (e) {
    log('переключатель: снимки окон не получились: ' + e.message);
    return;
  }
  if (!sw || sw.token !== token) return;
  const byHwnd = new Map();
  for (const s of srcs) {
    const hw = String(s.id).split(':')[1];
    if (hw && !s.thumbnail.isEmpty()) byHwnd.set(hw, s.thumbnail);
  }
  let any = false;
  for (const w of sw.list) {
    const img = byHwnd.get(w.hwnd);
    if (!img) continue;
    w.thumb = 'data:image/jpeg;base64,' + img.toJPEG(80).toString('base64');
    any = true;
  }
  if (any) sendSwitch();
}

function sendSwitch() {
  if (!switchWin || switchWin.isDestroyed() || !sw) return;
  switchWin.webContents.send('shell', { open: true, list: sw.list, i: sw.i, cols: sw.cols });
}

function hideSwitcher() {
  sw = null;
  if (!switchWin || switchWin.isDestroyed()) return;
  switchWin.webContents.send('shell', { open: false });
  const w = switchWin;
  setTimeout(() => !w.isDestroyed() && !sw && w.hide(), 90);
}

function hideStart() {
  if (!startWin || startWin.isDestroyed() || !startWin.isVisible()) return;
  startHiddenAt = Date.now();
  startWin.webContents.send('shell', { open: false });
  tbMenus({ start: false });
  setTimeout(() => startWin && !startWin.isDestroyed() && !startWin._reopen && !menusOpen.start && startWin.hide(), 130);
}
function hideQuick() {
  if (!quickWin || quickWin.isDestroyed() || !quickWin.isVisible()) return;
  quickHiddenAt = Date.now();
  quickWin.webContents.send('shell', { open: false });
  tbMenus({ quick: false });
  setTimeout(() => quickWin && !quickWin.isDestroyed() && !quickWin._reopen && !menusOpen.quick && quickWin.hide(), 130);
}

// where Start, Quick and the panel sit: the work area, but never over our own taskbar —
// in the first seconds after launch Windows has not reserved its room yet,
// so the work area still runs to the bottom of the screen
function shellArea() {
  const d = screen.getPrimaryDisplay();
  const wa = { ...d.workArea };
  if (settings.taskbar) {
    const bottom = Math.min(wa.y + wa.height, d.bounds.y + d.bounds.height - tbH());
    wa.height = bottom - wa.y;
  }
  // and never under our bar at the top, for the same reason
  if (settings.bar) {
    const top = Math.max(wa.y, d.bounds.y + BAR_H);
    wa.height -= top - wa.y;
    wa.y = top;
  }
  return wa;
}

function showStart() {
  if (Date.now() - startHiddenAt < 250) return hideStart();
  if (!startWin || startWin.isDestroyed()) createStart();
  const wa = shellArea();
  const h = Math.min(START_H, wa.height - 24);
  // above the taskbar: centred like Windows 11, or at the left with a left taskbar
  const left = settings.taskbar && settings.taskbarAlign === 'left';
  const x = left ? wa.x + 12 : Math.round(Math.max(wa.x + 12, Math.min(wa.x + wa.width - START_W - 12, wa.x + (wa.width - START_W) / 2)));
  const y = wa.y + wa.height - h - 12;
  const P = SHELL_PAD;
  startWin.setBounds({ x: x - P, y: y - P, width: START_W + 2 * P, height: h + 2 * P });
  tbMenus({ start: true });
  const sw = startWin;
  whenLoaded(sw, () => {
    if (sw.isDestroyed()) return;
    sw.webContents.send('shell', { open: true, apps: appList, settings: view(), user: process.env.USERNAME || '', media: lastMedia });
    sw.show();
    sw.focus();
  });
  refreshApps();
  if (island && !island.isDestroyed() && topHide.size === 0 && !captionClearance) island.moveTop();
}

// Quick settings is as tall as what's in it (the page says): the window keeps
// its bottom edge above the tray and grows or shrinks upwards
let quickFit = 0;
function fitQuick(want) {
  if (!quickWin || quickWin.isDestroyed()) return;
  const n = Math.round(Number(want));
  if (!Number.isFinite(n) || n < 120) return;
  quickFit = Math.min(n, QUICK_H);
  const wa = shellArea();
  const h = Math.min(n, QUICK_H, wa.height - 24) + 2 * SHELL_PAD;
  const b = quickWin.getBounds();
  if (Math.abs(b.height - h) < 2) return;
  const bottom = b.y + b.height;
  quickWin.setBounds({ x: b.x, y: bottom - h, width: b.width, height: h });
}

function showQuick() {
  if (Date.now() - quickHiddenAt < 250) return hideQuick();
  if (!quickWin || quickWin.isDestroyed()) createQuick();
  const wa = shellArea();
  const h = Math.min(quickFit || QUICK_H, wa.height - 24);
  const x = wa.x + wa.width - QUICK_W - 12; // above the tray, bottom-right
  const y = wa.y + wa.height - h - 12;
  const P = SHELL_PAD;
  quickWin.setBounds({ x: x - P, y: y - P, width: QUICK_W + 2 * P, height: h + 2 * P });
  tbMenus({ quick: true });
  const qw = quickWin;
  whenLoaded(qw, () => {
    if (qw.isDestroyed()) return;
    qw.webContents.send('shell', { open: true, status: lastStatus, settings: view(), media: lastMedia });
    qw.show();
    qw.focus();
  });
  hostSend({ cmd: 'status' });
  hostSend({ cmd: 'outputs' });
  if (island && !island.isDestroyed() && topHide.size === 0 && !captionClearance) island.moveTop();
}

// ---------- the volume pill (instead of Windows' volume flyout) ----------
// The helper takes the volume keys, changes the volume itself and says what it
// is now; the pill shows above the taskbar for a moment. It never takes the
// mouse or the focus, so typing and games go on underneath.

const OSD_W = 340;
const OSD_H = 76;
let osdWin = null;
let osdTimer = 0;
let osdHideTimer = 0;

function createOsd() {
  osdWin = new BrowserWindow({
    width: OSD_W,
    height: OSD_H,
    frame: false,
    show: false,
    transparent: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: false,
    thickFrame: false,
    backgroundColor: '#00000000',
    title: 'Резонанс — громкость',
    webPreferences: webPrefs,
  });
  const w = osdWin;
  w.setIgnoreMouseEvents(true);
  w.setAlwaysOnTop(true, 'screen-saver');
  w.loadFile(path.join(__dirname, 'app', 'osd.html'));
  guardPage(w, 'громкость', () => {
    if (osdWin === w) osdWin = null;
    if (!w.isDestroyed()) w.destroy();
  });
  w.once('ready-to-show', () => sendOwn());
  w.on('closed', () => {
    if (osdWin === w) osdWin = null;
  });
}

function showOsd(m) {
  if (!osdWin || osdWin.isDestroyed()) createOsd();
  const w = osdWin;
  const wa = screen.getPrimaryDisplay().workArea;
  w.setBounds({ x: Math.round(wa.x + (wa.width - OSD_W) / 2), y: wa.y + wa.height - OSD_H - 14, width: OSD_W, height: OSD_H });
  clearTimeout(osdTimer);
  clearTimeout(osdHideTimer);
  whenLoaded(w, () => {
    if (w.isDestroyed()) return;
    if (!w.isVisible()) w.showInactive();
    w.moveTop();
    w.webContents.send('osd', { vol: m.vol, muted: m.muted });
  });
  osdTimer = setTimeout(() => {
    if (w.isDestroyed()) return;
    w.webContents.send('osd', { open: false });
    osdHideTimer = setTimeout(() => !w.isDestroyed() && w.hide(), 220);
  }, 1600);
}

// ---------- the card of tray icons above the arrow on the taskbar ----------

const TRAY_COLS = 5;
const TRAY_CELL = 40;
let trayWin = null;
let trayX = 0;
let trayHiddenAt = 0;
let trayClickAt = 0;

function createTray() {
  trayWin = createShellWindow(TRAY_CELL * TRAY_COLS + 20, TRAY_CELL + 20);
  const w = trayWin;
  w.loadFile(path.join(__dirname, 'app', 'tray.html'));
  guardPage(w, 'значки', () => {
    if (trayWin === w) trayWin = null;
    if (!w.isDestroyed()) w.destroy();
  });
  // a click elsewhere closes it — but not the program taking the front for the
  // menu just asked for (onForeground decides then)
  w.on('blur', () => {
    if (Date.now() - trayClickAt > 1500) hideTray();
  });
  w.on('closed', () => {
    if (trayWin === w) trayWin = null;
  });
  w.once('ready-to-show', () => {
    styleShell(w);
    sendOwn();
  });
}

// the card's size follows the number of icons; it sits above the arrow
function placeTray() {
  if (!trayWin || trayWin.isDestroyed()) return;
  const n = Math.max(1, trayList.length);
  const cols = Math.min(TRAY_COLS, n);
  const width = Math.max(140, cols * TRAY_CELL + 20);
  const height = (trayList.length ? Math.ceil(n / TRAY_COLS) * TRAY_CELL : 32) + 20;
  const wa = screen.getPrimaryDisplay().workArea;
  const x = Math.round(Math.max(wa.x + 8, Math.min(wa.x + wa.width - width - 8, trayX - width / 2)));
  trayWin.setBounds({ x, y: wa.y + wa.height - height - 10, width, height });
}

function toggleTray(x) {
  if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible()) return hideTray();
  if (Date.now() - trayHiddenAt < 250) return; // the click on the arrow that just closed it
  if (!trayWin || trayWin.isDestroyed()) createTray();
  trayX = Number(x) || screen.getPrimaryDisplay().workArea.width - 200;
  placeTray();
  trayWin.show();
  trayWin.focus();
  tbMenus({ tray: true });
  const w = trayWin;
  whenLoaded(w, () => {
    if (w.isDestroyed()) return;
    if (lastMedia) w.webContents.send('media', lastMedia);
    w.webContents.send('shell', { open: true, list: trayList });
  });
  hostSend({ cmd: 'tray' });
}

function hideTray() {
  if (!trayWin || trayWin.isDestroyed() || !trayWin.isVisible()) return;
  trayHiddenAt = Date.now();
  tbMenus({ tray: false });
  trayWin.webContents.send('shell', { open: false });
  const w = trayWin;
  setTimeout(() => !w.isDestroyed() && w.hide(), 140);
}

// ---------- the Резонанс taskbar (at the bottom, instead of Windows') ----------
// Start, the apps pinned to the Windows taskbar and the open windows (grouped by
// app), the Quick settings and the clock. The Windows taskbar goes into auto-hide
// and sits just above ours: a hover at the very bottom slides it up, tray and all.

let taskbarWin = null;
let taskbarPoll = 0;
let taskbarStatus = 0;
let hookedTB = null;
let winList = [];
let pinList = [];
const pinIcons = {}; // exe -> icon, for the apps pinned in Резонанс
let trayList = []; // the programs' tray icons (the helper keeps them now)
let traySaid = -1;

function taskbarBounds() {
  const d = screen.getPrimaryDisplay();
  return { x: d.bounds.x, y: d.bounds.y + d.bounds.height - tbH(), width: d.bounds.width, height: tbH() };
}

function createTaskbar() {
  taskbarWin = new BrowserWindow({
    ...taskbarBounds(),
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    focusable: false,
    hasShadow: false,
    thickFrame: false,
    // see-through underneath. With the see-through taskbar on, Windows' acrylic is
    // left out altogether (taking it away at run time leaves the window white, and
    // it can't fade): the page draws its own frosted tint and fades it.
    transparent: true,
    backgroundColor: '#00000000',
    title: 'Rezonans taskbar',
    webPreferences: webPrefs,
  });
  const tb = taskbarWin;
  tb.loadFile(path.join(__dirname, 'app', 'taskbar.html'));
  guardPage(tb, 'панель задач', () => {
    closeTaskbar();
    if (settings.taskbar) enableTaskbar(true);
  });
  tb.once('ready-to-show', () => {
    tb._ready = true;
    placeTop(tb);
    nudgePaint(tb);
    watchBlank(tb, 'панель задач', () => {
      closeTaskbar();
      if (settings.taskbar) enableTaskbar(true);
    });
    registerTaskbar();
    sendOwn();
    styleWindows();
    tb.webContents.send('settings', view());
    if (lastStatus) tb.webContents.send('status', lastStatus);
    sendPins();
    tbClear = null;
    updateTaskbarClear();
    if (trayList.length) tb.webContents.send('tray', trayList);
    if (lastMedia) tb.webContents.send('media', lastMedia);
    hostSend({ cmd: 'taskpins' });
    hostSend({ cmd: 'tray' });
    hostSend({ cmd: 'taskwins', force: true });
    fixTopSoon();
  });
  tb.on('closed', () => {
    if (taskbarWin === tb) taskbarWin = null;
  });
  hookTaskbar();
}

function registerTaskbar(fresh) {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  const d = screen.getPrimaryDisplay();
  const r = screen.dipToScreenRect(null, d.bounds);
  hostSend({ cmd: 'appbar', fresh: !!fresh, hwnd: hwndOf(taskbarWin), edge: 'bottom', x: r.x, y: r.y, w: r.width, h: r.height, height: Math.round(tbH() * d.scaleFactor) });
}

function hookTaskbar() {
  if (!taskbarWin || taskbarWin.isDestroyed() || !hostInfo || hookedTB === taskbarWin) return;
  hookedTB = taskbarWin;
  const num = (b) => (b && b.length >= 8 ? Number(b.readBigInt64LE(0)) : b && b.length >= 4 ? b.readInt32LE(0) : 0);
  taskbarWin.hookWindowMessage(hostInfo.appbarMsg, (wParam) => {
    if (num(wParam) === 1) registerTaskbar(); // ABN_POSCHANGED
  });
  // Explorer restarted: our strip again, and Windows' own taskbar back into auto-hide
  taskbarWin.hookWindowMessage(hostInfo.taskbarCreated, () =>
    setTimeout(() => {
      registerTaskbar(true);
      hostSend({ cmd: 'taskbarHide', on: true });
      hostSend({ cmd: 'taskpins' });
    }, 1500),
  );
}

// The pins the taskbar shows: Windows' own (less the ones unpinned in Резонанс)
// and those pinned in Резонанс, then the order the user dragged them into.
function pinsView() {
  const hide = new Set((settings.pinsHide || []).map((p) => String(p).toLowerCase()));
  const list = pinList.filter((p) => !hide.has(String(p.path || '').toLowerCase()));
  const have = new Set(list.map((p) => String(p.target || '').toLowerCase()));
  const need = [];
  for (const a of settings.pinsAdd || []) {
    const exe = String(a.path || '');
    if (!exe || have.has(exe.toLowerCase())) continue;
    have.add(exe.toLowerCase());
    if (pinIcons[exe] === undefined) need.push(exe);
    list.push({ name: a.name || path.basename(exe, path.extname(exe)), path: exe, target: exe, icon: pinIcons[exe] || '', own: true });
  }
  if (need.length) {
    for (const p of need) pinIcons[p] = ''; // asked once
    hostSend({ cmd: 'icons', paths: need });
  }
  return list;
}

function sendPins() {
  if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.webContents.send('taskpins', pinsView());
}

// a pin from the menu: an app pinned in Резонанс, or a Windows pin hidden
function setPinned(g, on) {
  const exe = g.exe || '';
  if (on) {
    if (!exe) return;
    const add = (settings.pinsAdd || []).filter((a) => a.path.toLowerCase() !== exe.toLowerCase());
    add.push({ path: exe, name: g.name || '' });
    const hide = (settings.pinsHide || []).filter((p) => !pinList.some((w) => String(w.path).toLowerCase() === p && String(w.target || '').toLowerCase() === exe.toLowerCase()));
    saveSettingsPatch({ pinsAdd: add, pinsHide: hide });
  } else {
    const add = (settings.pinsAdd || []).filter((a) => !exe || a.path.toLowerCase() !== exe.toLowerCase());
    const hide = [...(settings.pinsHide || [])];
    if (g.pinPath && !g.pinOwn && !hide.includes(g.pinPath.toLowerCase())) hide.push(g.pinPath.toLowerCase());
    saveSettingsPatch({ pinsAdd: add, pinsHide: hide });
  }
  log(`панель задач: ${on ? 'закреплено' : 'откреплено'} ${g.name || exe}`);
  sendPins();
}

// ---------- the menu of an app on the taskbar (its right click) ----------

let menuWin = null;
let menuHiddenAt = 0;
let menuFor = null; // the app the menu is for

const MENU_W = 280;

function createMenu() {
  menuWin = createShellWindow(MENU_W, 200);
  const w = menuWin;
  w.loadFile(path.join(__dirname, 'app', 'menu.html'));
  guardPage(w, 'меню', () => {
    if (menuWin === w) menuWin = null;
    if (!w.isDestroyed()) w.destroy();
  });
  w.on('blur', () => hideMenu());
  w.on('closed', () => {
    if (menuWin === w) menuWin = null;
  });
  w.once('ready-to-show', () => {
    styleShell(w);
    sendOwn();
  });
}

function appMenuItems(g) {
  const items = [{ head: true, label: g.name || 'Приложение', icon: g.icon || '' }];
  if (g.wins.length > 1) {
    for (const w of g.wins.slice(0, 8)) items.push({ id: 'win:' + w.hwnd, label: w.title || 'Окно', kind: 'window', on: !!w.active });
    items.push({ sep: true });
  }
  if (g.launch) items.push({ id: 'new', label: g.wins.length ? 'Новое окно' : 'Открыть', icon: 'plus' });
  if (g.exe || g.pinPath) items.push({ id: g.pinned ? 'unpin' : 'pin', label: g.pinned ? 'Открепить от панели задач' : 'Закрепить на панели задач', icon: g.pinned ? 'unpin' : 'pin' });
  if (g.wins.length) {
    items.push({ sep: true });
    items.push({ id: 'close', label: g.wins.length > 1 ? `Закрыть все окна (${g.wins.length})` : 'Закрыть окно', icon: 'close', danger: true });
    items.push({ id: 'kill', label: 'Завершить задачу', icon: 'kill', danger: true });
  }
  return items;
}

function showAppMenu(g, x) {
  if (menuWin && !menuWin.isDestroyed() && menuWin.isVisible() && menuFor && menuFor.key === g.key) return hideMenu();
  if (Date.now() - menuHiddenAt < 250 && menuFor && menuFor.key === g.key) return;
  if (!menuWin || menuWin.isDestroyed()) createMenu();
  menuFor = g;
  const items = appMenuItems(g);
  const height = 16 + items.reduce((h, it) => h + (it.head ? 46 : it.sep ? 9 : 38), 0);
  const wa = screen.getPrimaryDisplay().workArea;
  const left = Math.round(Math.max(wa.x + 8, Math.min(wa.x + wa.width - MENU_W - 8, (Number(x) || wa.width / 2) - MENU_W / 2)));
  menuWin.setBounds({ x: left, y: wa.y + wa.height - height - 10, width: MENU_W, height });
  menuWin.show();
  menuWin.focus();
  const w = menuWin;
  whenLoaded(w, () => !w.isDestroyed() && w.webContents.send('shell', { open: true, items }));
}

function hideMenu() {
  if (!menuWin || menuWin.isDestroyed() || !menuWin.isVisible()) return;
  menuHiddenAt = Date.now();
  menuWin.webContents.send('shell', { open: false });
  const w = menuWin;
  setTimeout(() => !w.isDestroyed() && w.hide(), 120);
}

function onMenuPick(id) {
  const g = menuFor;
  hideMenu();
  if (!g || !id) return;
  if (id.startsWith('win:')) hostSend({ cmd: 'front', hwnd: id.slice(4) });
  else if (id === 'new' && g.launch) hostSend({ cmd: 'launch', path: g.launch, args: '' });
  else if (id === 'pin') setPinned(g, true);
  else if (id === 'unpin') setPinned(g, false);
  else if (id === 'close') {
    log(`панель задач: закрыть ${g.name || ''} (окон: ${g.wins.length})`);
    for (const w of g.wins) hostSend({ cmd: 'closeWin', hwnd: w.hwnd });
  } else if (id === 'kill') {
    // the app's process (one per window: a Store app's windows can be separate apps)
    for (const w of g.wins) hostSend({ cmd: 'endTask', hwnd: w.hwnd });
  }
}

function closeTaskbar() {
  clearInterval(taskbarPoll);
  clearInterval(taskbarStatus);
  taskbarPoll = 0;
  taskbarStatus = 0;
  if (taskbarWin && !taskbarWin.isDestroyed()) {
    hostSend({ cmd: 'appbarRemove', hwnd: hwndOf(taskbarWin) });
    taskbarWin.destroy();
  }
  taskbarWin = null;
  hookedTB = null;
}

// on: our bar takes the bottom and the Windows taskbar slips into auto-hide
// (its state is saved and put back by the helper). off: everything as it was.
function enableTaskbar(on) {
  if (on) {
    log('панель задач Резонанса: включена');
    hostSend({ cmd: 'taskbarHide', on: true });
    if (!taskbarWin || taskbarWin.isDestroyed()) createTaskbar();
    clearInterval(taskbarPoll);
    clearInterval(taskbarStatus);
    // new windows and titles (the front one follows each foreground change at once)
    taskbarPoll = setInterval(() => hostSend({ cmd: 'taskwins' }), 1200);
    // Wi-Fi, volume and battery for the icons by the clock
    taskbarStatus = setInterval(() => hostSend({ cmd: 'status' }), 20000);
  } else {
    log('панель задач Резонанса: выключена');
    closeTaskbar();
    hostSend({ cmd: 'taskbarHide', on: false });
  }
}

let appsAt = 0;
function refreshApps() {
  // the list is cached; ask again at most every half minute
  if (Date.now() - appsAt < 30000 && appList.length) return;
  appsAt = Date.now();
  hostSend({ cmd: 'apps' });
}

function info() {
  return {
    version: app.getVersion(),
    os: hostInfo ? hostInfo.os : '',
    raised: hostInfo ? !!hostInfo.raised : null,
    helper: !!hostInfo,
    immersive: hostInfo ? hostInfo.immersive : '',
    guard: acGuard,
    colors: lastColors,
    colorsSaved: !!winBackup,
    walls: [...walls.values()].map((w) => ({ attached: w.attached, paused: w.paused })),
  };
}

// ---------- Windows in the colours of Резонанс ----------

let winBackup = null; // { values, applied: { accent, dark, prev } }
let pendingColors = false;
let backupFile = '';

function loadBackup() {
  backupFile = path.join(app.getPath('userData'), 'windows-colors.json');
  try {
    winBackup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  } catch {
    winBackup = null;
  }
}

function saveBackup() {
  try {
    if (winBackup) fs.writeFileSync(backupFile, JSON.stringify(winBackup, null, 2));
    else if (fs.existsSync(backupFile)) fs.unlinkSync(backupFile);
  } catch (e) {
    log('цвета Windows: ' + e.message);
  }
}

const GROUPS = {
  accent: [
    'Software\\Microsoft\\Windows\\DWM|AccentColor',
    'Software\\Microsoft\\Windows\\DWM|ColorizationColor',
    'Software\\Microsoft\\Windows\\DWM|ColorizationAfterglow',
    'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent|AccentPalette',
    'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent|AccentColorMenu',
    'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent|StartColorMenu',
    'Control Panel\\Desktop|AutoColorization',
    'Control Panel\\Colors|Hilight',
    'Control Panel\\Colors|HotTrackingColor',
    'sys|highlight',
    'sys|hotlight',
  ],
  dark: ['Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize|AppsUseLightTheme', 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize|SystemUsesLightTheme'],
  prev: ['Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize|ColorPrevalence', 'Software\\Microsoft\\Windows\\DWM|ColorPrevalence'],
};

let lastApplied = '';

function applyWinColors(force) {
  if (!hostInfo) return;
  const want = { accent: !!settings.winAccent, dark: !!settings.winDark, prev: !!settings.winPrevalence };
  const any = want.accent || want.dark || want.prev;
  if (any && !winBackup) {
    pendingColors = true;
    hostSend({ cmd: 'winColorsGet' });
    return;
  }
  pendingColors = false;
  if (!winBackup) return;
  // groups switched off: put back what was there before
  const back = {};
  for (const g of Object.keys(GROUPS)) {
    if (!want[g] && winBackup.applied[g]) for (const k of GROUPS[g]) if (winBackup.values[k]) back[k] = winBackup.values[k];
  }
  if (Object.keys(back).length) hostSend({ cmd: 'winColorsRestore', values: back });
  const pal = settings.palette === 'cover' ? settings.lastPalette : settings.palette;
  const c = colors.forPalette(pal);
  const cmd = { cmd: 'winColorsSet' };
  if (want.accent) Object.assign(cmd, { accent: c.accent, palette: c.palette, highlight: c.highlight, hot: c.hot });
  if (want.dark) cmd.dark = true;
  if (want.prev) cmd.prevalence = true;
  const sig = JSON.stringify(cmd);
  if (any && (force || sig !== lastApplied || Object.keys(back).length)) hostSend(cmd);
  lastApplied = any ? sig : '';
  winBackup.applied = want;
  if (!any) {
    winBackup = null; // next time, read Windows' colours afresh
    lastApplied = '';
  }
  saveBackup();
  broadcastSettings();
}

function restoreAllColors() {
  saveSettingsPatch({ winAccent: false, winDark: false, winPrevalence: false });
}

// ---------- settings changes ----------

function saveSettingsPatch(patch) {
  const clean = sanitize(patch);
  if ('bg' in clean && (clean.appearance || settings.appearance) === 'aesthetic') {
    clean.aestheticBg = clean.bg;
    delete clean.bg;
  }
  const prev = { ...settings };
  Object.assign(settings, clean);
  if (clean.palette && clean.palette !== 'cover') settings.lastPalette = clean.palette;
  writeSettings();
  const changed = (k) => k in clean && clean[k] !== prev[k];

  if (changed('wallpaper')) {
    if (settings.wallpaper) createWallpapers();
    else closeWallpapers();
  }
  if (changed('bar')) {
    if (settings.bar) createBar();
    else closeBar();
  }
  if (changed('island')) {
    if (settings.island) createIsland();
    else closeIsland();
  }
  if (changed('taskbar')) enableTaskbar(!!settings.taskbar);
  if (changed('taskbarClear')) {
    tbClear = null;
    updateTaskbarClear();
  }
  if (changed('autostart')) setAutostart(settings.autostart);
  if (changed('winFont')) {
    if (settings.winFont) hostSend({ cmd: 'fontsInstall', dir: fontsDir() });
    else hostSend({ cmd: 'fontsRestore' });
  }
  if (changed('shellKeys') || changed('guardGames') || changed('shellOsd') || changed('shellAltTab')) sendHooks();
  // a new height: the strip Windows keeps for it changes, make it again
  if (changed('taskbarSize') && settings.taskbar) {
    closeTaskbar();
    enableTaskbar(true);
  }
  if (changed('attachMode')) rebuild('другой способ встраивания');
  if (changed('palette') || changed('winAccent') || changed('winDark') || changed('winPrevalence')) applyWinColors();
  if (changed('palette') || changed('winCursors') || changed('appearance') || changed('cursorStyle')) applyCursors();
  if ((changed('bg') || changed('aestheticBg') || changed('appearance')) && currentBackground() === 'windows') hostSend({ cmd: 'wallpaperPath' });
  if (changed('bgImage')) bgStamp = Date.now();
  if (changed('text') && settings.text === 'lyrics' && lyricKey && !lyricData) loadLyrics(lyricKey);
  broadcastSettings();
}

function setAutostart(on) {
  if (!app.isPackaged || AESTHETIC_PREVIEW) return;
  app.setLoginItemSettings({ openAtLogin: !!on, path: process.execPath });
}

function notify(title, content) {
  if (tray) tray.displayBalloon({ title, content, iconType: 'info' });
}

async function pickImage() {
  dialogOpen = true;
  try {
    const r = await dialog.showOpenDialog({
      title: 'Свой рисунок для обоев',
      properties: ['openFile'],
      filters: [{ name: 'Картинки', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'] }],
    });
    if (r.canceled || !r.filePaths[0]) return '';
    saveSettingsPatch({ bgImage: r.filePaths[0], bg: 'image' });
    return r.filePaths[0];
  } finally {
    dialogOpen = false;
    if (panel && !panel.isDestroyed() && panel.isVisible()) panel.focus();
  }
}

// ---------- screens changing, sleep, Explorer restarts ----------

let rebuildTimer = 0;
function scheduleRebuild(why) {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => rebuild(why), 1500);
}

function rebuild(why) {
  log('перестраиваю: ' + why);
  closeWallpapers();
  if (settings.wallpaper) createWallpapers();
  if (settings.bar) {
    closeBar();
    createBar();
  }
  if (settings.island) {
    closeIsland();
    createIsland();
  }
  if (settings.taskbar) {
    closeTaskbar();
    enableTaskbar(true);
  }
}

// ---------- tray ----------

let tray = null;

function showTrayMenu() {
  tray.popUpContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть настройки Резонанса', click: () => showPanel('tray', 'home') },
    {
      label: 'Использовать Alt+Tab Windows',
      type: 'checkbox',
      checked: !settings.shellAltTab,
      click: (item) => saveSettingsPatch({ shellAltTab: !item.checked }),
    },
    { type: 'separator' },
    { label: 'Выйти из Резонанса', click: () => app.quit() },
  ]));
}

// ---------- «На телевизор» (Резонанс Connect, lib/cast.js) ----------

let castCtl = null;
let castState = { live: false, tv: '' };
function sendCastState() {
  for (const w of [quickWin, panel]) if (w && !w.isDestroyed()) w.webContents.send('cast-state', castState);
}
function toggleCast() {
  if (!castCtl) return;
  hideQuick();
  hidePanel();
  if (castCtl.isLive()) castCtl.stop();
  else castCtl.open();
}

// ---------- self-test (CI only) ----------

// Plays a soft beat with media info in a hidden window, so the build machine can
// check the whole chain (Windows media controls -> helper -> island, waves), and
// opens the island and the panel at known moments for the screenshots.
function selftest() {
  log('самопроверка: включаю звук');
  const page = `<audio id="a" loop></audio><script>
    const sr = 22050, n = sr * 30, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const W = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    W(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); W(8, 'WAVE'); W(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); W(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const t = i / sr, b = (t * 2) % 1;
      const s = Math.sin(2 * Math.PI * 55 * t) * Math.exp(-b * 8) * 0.8 + Math.sin(2 * Math.PI * 440 * t) * 0.08 * Math.exp(-((t * 4) % 1) * 6) + Math.sin(2 * Math.PI * 1320 * t) * 0.05 * Math.exp(-((t * 8) % 1) * 9);
      v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767 * 0.7, true);
    }
    const a = document.getElementById('a');
    a.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    const c = document.createElement('canvas'); c.width = c.height = 300;
    const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 300, 300);
    g.addColorStop(0, '#ff4fb4'); g.addColorStop(0.5, '#7a3cff'); g.addColorStop(1, '#2f6bff');
    x.fillStyle = g; x.fillRect(0, 0, 300, 300); x.fillStyle = 'rgba(255,255,255,.85)';
    x.beginPath(); x.arc(150, 150, 60, 0, 7); x.fill(); x.fillStyle = '#1a0f33'; x.beginPath(); x.arc(150, 150, 18, 0, 7); x.fill();
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Проверка звука', artist: 'Резонанс', album: 'Самопроверка', artwork: [{ src: c.toDataURL('image/png'), sizes: '300x300', type: 'image/png' }] });
    a.play().then(() => console.log('selftest playing')).catch((e) => console.log('selftest: ' + e.message));
  </script>`;
  const w = new BrowserWindow({ show: false, webPreferences: { autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false } });
  w.webContents.on('console-message', (e, level, message) => log('самопроверка: ' + (typeof e.message === 'string' ? e.message : message)));
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));

  const at = (sec, fn) => setTimeout(fn, sec * 1000 - 3000);
  at(9, () => island && island.webContents.send('island', { force: true }));
  at(19, () => island && island.webContents.send('island', { force: false }));
  at(21, () => {
    SELFTEST_PANEL = true;
    showPanel('bar', 'home');
  });
  at(28, () => panel && panel.webContents.send('panel', { tab: 'waves' }));
  at(34, () => panel && panel.webContents.send('panel', { tab: 'text' }));
  at(40, () => {
    SELFTEST_PANEL = false;
    hidePanel();
  });
  // as if the headphones were plugged in: everything must listen again
  at(43, () => onHost({ type: 'audio', event: 'selftest' }));
  // the Start menu and the Quick settings (opened here; CI photographs them)
  at(47, () => {
    SELFTEST_PANEL = true;
    showStart();
  });
  at(53, () => {
    if (startWin && !startWin.isDestroyed()) startWin.hide();
    showQuick();
  });
  at(59, () => {
    SELFTEST_PANEL = false;
    if (startWin && !startWin.isDestroyed()) startWin.hide();
    if (quickWin && !quickWin.isDestroyed()) quickWin.hide();
  });
}

// ---------- start ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showPanel('center'));

  app.whenReady().then(() => {
    loadSettings();
    loadBackup();
    log(`запуск ${app.getVersion()}`);
    if (settings.firstRun) {
      settings.firstRun = false;
      writeSettings();
      setAutostart(settings.autostart);
    }
    serveImages();

    // the waves hear the whole PC: system sound loopback, no picker, no screen video kept
    session.defaultSession.setDisplayMediaRequestHandler(
      (request, callback) => {
        desktopCapturer
          .getSources({ types: ['screen'] })
          .then((sources) => callback({ video: sources[0], audio: 'loopback' }))
          .catch((e) => {
            log('звук компьютера: ' + e.message);
            callback({});
          });
      },
      { useSystemPicker: false }
    );

    ipcMain.handle('settings', () => view());
    ipcMain.handle('info', () => info());
    ipcMain.handle('pick-image', () => pickImage());
    castCtl = castLib.create({
      BrowserWindow,
      session,
      desktopCapturer,
      screen,
      app,
      preload,
      log,
      onChange: (st) => {
        castState = st;
        sendCastState();
      },
    });
    ipcMain.handle('cast', (e, cmd, arg) => castCtl.handle(String(cmd || ''), arg));
    ipcMain.handle('cast-state', () => castState);
    ipcMain.on('set', (e, patch) => saveSettingsPatch(patch));
    ipcMain.on('media', (e, action, pos) => hostSend({ cmd: 'media', action, pos: typeof pos === 'number' ? Math.round(pos) : -1 }));
    ipcMain.on('panel', (e, cmd) => {
      if (cmd === 'toggle') togglePanel('bar');
      else if (cmd === 'close') hidePanel();
      else if (cmd === 'painted') panelDrawn();
    });
    // The island takes the mouse only while the pointer is on it. While it does,
    // the cursor is watched here: when a window stops letting the mouse through,
    // Windows sends it a "mouse left" at once, so the page can't trust that.
    let islandPoll = 0;
    ipcMain.on('island-mouse', (e, on) => {
      if (!island || island.isDestroyed()) return;
      island.setIgnoreMouseEvents(!on, { forward: true });
      clearInterval(islandPoll);
      if (!on) return;
      islandPoll = setInterval(() => {
        if (!island || island.isDestroyed()) return clearInterval(islandPoll);
        const p = screen.getCursorScreenPoint();
        const b = island.getBounds();
        island.webContents.send('island', { cursor: { x: p.x - b.x, y: p.y - b.y } });
      }, 120);
    });
    ipcMain.on('action', (e, name) => {
      if (name === 'quit') app.quit();
      else if (name === 'log') shell.openPath(logFile);
      else if (name === 'reattach') rebuild('встроить обои заново');
      else if (name === 'restoreColors') restoreAllColors();
      else if (name === 'applyColors') applyWinColors(true);
      else if (name === 'lyricsAgain' && lyricKey) loadLyrics(lyricKey, true);
    });
    ipcMain.on('log', (e, msg) => log('окно: ' + msg));
    ipcMain.on('shell', (e, cmd, arg) => {
      if (cmd === 'startClose') hideStart();
      else if (cmd === 'coverColors') {
        const c = arg && Array.isArray(arg.colors) ? arg.colors.map(String) : [];
        if (c.length === 3 && c.every((x) => /^#[0-9a-f]{6}$/i.test(x))) {
          coverNow = c;
          if (settings.palette === 'cover') applyCursors();
        }
      }
      else if (cmd === 'quickHeight') fitQuick(arg && arg.h);
      else if (cmd === 'quickClose') hideQuick();
      else if (cmd === 'launch') {
        hostSend({ cmd: 'launch', path: arg && arg.path, args: (arg && arg.args) || '' });
        hideStart();
      } else if (cmd === 'appsFolder') {
        hostSend({ cmd: 'appsFolder' });
        hideStart();
      } else if (cmd === 'power') hostSend({ cmd: 'power', action: arg && arg.action });
      else if (cmd === 'volume') hostSend({ cmd: 'volume', level: arg && arg.level });
      else if (cmd === 'mute') hostSend({ cmd: 'mute', on: !!(arg && arg.on) });
      else if (cmd === 'output') hostSend({ cmd: 'setOutput', id: arg && arg.id });
      else if (cmd === 'radio') hostSend({ cmd: 'radio', kind: arg && arg.kind, on: !!(arg && arg.on) });
      else if (cmd === 'status') hostSend({ cmd: 'status' });
      else if (cmd === 'media') hostSend({ cmd: 'media', action: arg && arg.action, pos: -1 });
      else if (cmd === 'settings') showPanel('center', arg && arg.tab);
      else if (cmd === 'cast') toggleCast();
      else if (cmd === 'openStart') showStart();
      else if (cmd === 'openQuick') showQuick();
      // from the taskbar (it never takes the focus, so the menus don't hear the
      // click as "focus went elsewhere": the button closes what it opened)
      else if (cmd === 'toggleStart') {
        if (startWin && !startWin.isDestroyed() && startWin.isVisible()) hideStart();
        else {
          hideQuick();
          showStart();
        }
      } else if (cmd === 'toggleQuick') {
        if (quickWin && !quickWin.isDestroyed() && quickWin.isVisible()) hideQuick();
        else {
          hideStart();
          showQuick();
        }
      } else if (cmd === 'activate') {
        hideStart();
        hideQuick();
        hostSend({ cmd: 'activate', hwnd: String((arg && arg.hwnd) || '') });
      } else if (cmd === 'showDesktop') {
        hideStart();
        hideQuick();
        log('панель задач: свернуть всё');
        hostSend({ cmd: 'showDesktop' });
      }
      else if (cmd === 'openSettingsApp') hostSend({ cmd: 'launch', path: 'ms-settings:', args: '' });
      else if (cmd === 'trayClick') {
        hideStart();
        hideQuick();
        // the card stays: the program's menu comes over it (onForeground closes it later)
        trayClickAt = Date.now();
        hostSend({ cmd: 'trayClick', id: String((arg && arg.id) || ''), button: (arg && arg.button) || 'left' });
      } else if (cmd === 'appMenu' && arg && arg.g) {
        hideTray();
        const g = arg.g;
        showAppMenu(
          {
            key: String(g.key || ''),
            name: String(g.name || ''),
            icon: String(g.icon || ''),
            exe: String(g.exe || ''),
            launch: String(g.launch || ''),
            pinPath: String(g.pinPath || ''),
            pinOwn: !!g.pinOwn,
            pinned: !!g.pinned,
            wins: (Array.isArray(g.wins) ? g.wins : []).map((w) => ({ hwnd: String(w.hwnd || ''), title: String(w.title || ''), active: !!w.active })),
          },
          arg.x,
        );
      } else if (cmd === 'switchPick' && sw) {
        // a click on a card: that window
        const i = sw.list.findIndex((w) => w.hwnd === String(arg || ''));
        if (i >= 0) sw.i = i;
        onSwitch('switchDone', 0);
      } else if (cmd === 'switchHover' && sw) {
        // the pointer over a card: it is the one to pick
        const i = sw.list.findIndex((w) => w.hwnd === String(arg || ''));
        if (i >= 0 && i !== sw.i) {
          sw.i = i;
          sendSwitch();
        }
      } else if (cmd === 'switchCancel' && sw) {
        onSwitch('switchCancel', 0);
      } else if (cmd === 'menuPick') onMenuPick(String(arg || ''));
      else if (cmd === 'menuClose') hideMenu();
      else if (cmd === 'taskOrder' && Array.isArray(arg)) saveSettingsPatch({ taskOrder: arg });
      else if (cmd === 'trayOpen') toggleTray(arg && arg.x);
      else if (cmd === 'trayClose') hideTray();
    });

    tray = new Tray(app.isPackaged ? path.join(process.resourcesPath, 'tray.ico') : path.join(__dirname, 'build', 'tray.ico'));
    tray.setToolTip('Резонанс');
    tray.on('click', () => togglePanel('tray'));
    tray.on('right-click', showTrayMenu);

    startHost();
    // the panel, Start and Quick settings are made when first opened: a window
    // made while everything is starting can stay empty on screen for good
    if (settings.wallpaper) createWallpapers();
    if (settings.bar) createBar();
    if (settings.island) createIsland();
    if (settings.taskbar) enableTaskbar(true);
    // Explorer can draw over the bar and the island for a few seconds after a
    // reboot: keep nudging them back on top, so the logo takes clicks at once
    fixTopSoon();
    for (const ms of [2500, 5000, 9000]) setTimeout(fixTop, ms);
    // The see-through windows (the island, the see-through taskbar) made while
    // everything is starting can stay empty on screen for good, though Windows
    // says they're shown — made again a moment later, they draw. So: once.
    setTimeout(() => {
      if (settings.island && island && !island.isDestroyed()) {
        log('остров: создаю заново после запуска');
        closeIsland();
        createIsland();
      }
      if (settings.taskbar && settings.taskbarClear && taskbarWin && !taskbarWin.isDestroyed()) {
        log('панель задач: создаю заново после запуска');
        closeTaskbar();
        enableTaskbar(true);
      }
      // the bar too (it once came up as an empty strip after an update), and any
      // menu opened in these first seconds
      if (settings.bar && bar && !bar.isDestroyed()) {
        log('строка: создаю заново после запуска');
        closeBar();
        createBar();
      }
      for (const [name, get, drop] of [
        ['панель', () => panel, () => (panel = null)],
        ['Пуск', () => startWin, () => (startWin = null)],
        ['быстрые настройки', () => quickWin, () => (quickWin = null)],
      ]) {
        const w = get();
        if (!w || w.isDestroyed()) continue;
        log(name + ': создаю заново после запуска');
        const was = w.isVisible();
        drop();
        w.destroy();
        if (was && name === 'панель') showPanel('bar', 'home');
      }
    }, 5000);
    if (SELFTEST) setTimeout(selftest, 3000);
    else if (settings.seen !== app.getVersion()) {
      // a new version: show the new panel once
      settings.seen = app.getVersion();
      writeSettings();
      setTimeout(() => showPanel('bar', 'home'), 6500);
    }

    screen.on('display-added', () => scheduleRebuild('новый экран'));
    screen.on('display-removed', () => scheduleRebuild('экран отключён'));
    // the bar itself changes the work area: only a real change of the screen counts
    screen.on('display-metrics-changed', (e, d, changed) => {
      if ((changed || []).some((c) => c === 'bounds' || c === 'scaleFactor' || c === 'rotation')) scheduleRebuild('экран изменился');
      else fixTopSoon();
    });
    // and now and then, in case something else moved them
    setInterval(fixTop, 5000);
    // a light safety net so the bar never stays unclickable for long (just a raise;
    // the heavier topmost re-assert happens on real foreground changes)
    setInterval(liftTop, 3000);
    // the drawing process went down (graphics driver, another live wallpaper):
    // give every page a fresh start instead of leaving empty frosted boxes
    app.on('child-process-gone', (e, d) => {
      log(`процесс ${d.type} упал: ${d.reason} (код ${d.exitCode})`);
      if (d.type === 'GPU') recoverAll('упал процесс отрисовки');
    });
    powerMonitor.on('resume', () => scheduleRebuild('после сна'));
    // the drawing can also hang without falling over (another heavy GPU app, a
    // driver hiccup): every window is then an empty frosted box and the taskbar
    // is gone. Ask the bar for a picture now and then; twice no answer — start over.
    let drawMisses = 0;
    setInterval(() => {
      if (!bar || bar.isDestroyed() || !bar.isVisible() || captionClearance || topHide.size !== 0) return (drawMisses = 0);
      let answered = false;
      const timer = setTimeout(() => {
        if (answered) return;
        if (captionClearance || topHide.size !== 0) return (drawMisses = 0);
        drawMisses++;
        log(`строка не рисуется (${drawMisses})`);
        if (drawMisses >= 2) {
          log('отрисовка зависла — перезапускаю Резонанс');
          app.relaunch();
          app.quit();
        }
      }, 5000);
      bar.webContents
        .capturePage({ x: 0, y: 0, width: 40, height: 20 })
        .then((img) => {
          answered = true;
          clearTimeout(timer);
          if (captionClearance || topHide.size !== 0) return (drawMisses = 0);
          drawMisses = img && !img.isEmpty() ? 0 : drawMisses + 1;
          if (drawMisses >= 2) {
            log('строка пустая — перезапускаю Резонанс');
            app.relaunch();
            app.quit();
          }
        })
        .catch(() => {});
    }, 20000);
  });

  app.on('window-all-closed', () => {
    // stays in the tray
  });

  let shutdownFinished = false;
  app.on('before-quit', (event) => {
    if (shutdownFinished) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    try {
      if (castCtl && castCtl.isLive()) castCtl.stop();
    } catch (err) {
      log('не удалось остановить показ: ' + err.message);
    }
    // Keep Electron alive until the helper has returned the Windows taskbar and
    // removed its keyboard hooks. Never hang the Exit button if the helper stalls.
    stopHost(host).then((stopped) => {
      if (!stopped) log('помощник не подтвердил завершение вовремя');
      shutdownFinished = true;
      app.quit();
    });
  });
}
