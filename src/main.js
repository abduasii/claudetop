// Claude Code runs this exe as a hook; do just that and get out, before any app setup.
if (process.argv.includes('--claudetop-hook')) {
  require('../hooks/report.js');
  return;
}

const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, screen } = require('electron');
const { execFile, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const hooksSetup = require('./hooks-setup');
const { createBridge } = require('./phone-bridge');
const { computePlatforms } = require('./platforms');

const isLinux = process.platform === 'linux';
const linux = isLinux ? require('./platform-linux') : null;
const hypr = isLinux ? require('./platform-hyprland') : { isHyprland: false };
const IS_HYPRLAND = hypr.isHyprland;
const IS_WSL = isLinux && /microsoft/i.test(os.release());
const USE_SHAPE = IS_WSL || IS_HYPRLAND; // see the 'shape' message
if (isLinux) app.commandLine.appendSwitch('enable-transparent-visuals');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disk-cache-size', '1');
app.commandLine.appendSwitch('media-cache-size', '1');
app.commandLine.appendSwitch('num-raster-threads', '1');
app.commandLine.appendSwitch('in-process-gpu');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=48 --optimize-for-size');
app.commandLine.appendSwitch(
  'disable-features',
  'MediaRouter,DialMediaRouteProvider,CastMediaRouteProvider,OptimizationHints,CalculateNativeWinOcclusion,Translate,BackForwardCache,SpareRendererForSitePerProcess',
);

const REPORT_JS = path.join(__dirname, '..', 'hooks', 'report.js');

// How to launch this app from outside: the installed exe/AppImage, or electron + this folder.
function appCommand(...args) {
  const extra = args.length ? ` ${args.join(' ')}` : '';
  if (!app.isPackaged) return `"${process.execPath}" "${app.getAppPath()}"${extra}`;
  if (isLinux) return `"${process.env.APPIMAGE || process.execPath}" --no-sandbox${extra}`;
  return `"${process.execPath.replace(/\\/g, '/')}"${extra}`;
}

// The installed app's hooks call back into this exe (or plain node on Linux, if it's there);
// a dev checkout uses node.
function hookCommand() {
  if (!app.isPackaged) return `node "${REPORT_JS.replace(/\\/g, '/')}"`;
  if (isLinux) return linux.hookCommand(appCommand(), REPORT_JS);
  return appCommand();
}

function startsAtLogin() {
  if (isLinux) return linux.startAtLogin();
  return app.getLoginItemSettings(loginItem()).openAtLogin;
}

function setStartsAtLogin(on) {
  if (isLinux) linux.setStartAtLogin(on, appCommand());
  else app.setLoginItemSettings({ ...loginItem(), openAtLogin: on });
}

// Setup flags used by the installer and uninstaller.
const SETUP_FLAGS = ['--install-hooks', '--uninstall-hooks', '--start-with-windows', '--no-start-with-windows'];
const hatArg = process.argv.find((a) => a.startsWith('--set-hat='));
if (SETUP_FLAGS.some((f) => process.argv.includes(f)) || hatArg) {
  const has = (f) => process.argv.includes(f);
  try {
    if (hatArg) {
      // e.g. the installer's "Turn Claude into Agent 47" box: --set-hat=agent47
      const file = path.join(app.getPath('userData'), 'config.json');
      let saved = {};
      try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
      saved.hat = hatArg.slice('--set-hat='.length);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(saved, null, 2));
    }
    if (has('--install-hooks')) hooksSetup.installHooks(hookCommand(), { allDetected: true });
    if (has('--uninstall-hooks')) hooksSetup.uninstallHooks();
    if (has('--start-with-windows')) setStartsAtLogin(true);
    if (has('--no-start-with-windows')) setStartsAtLogin(false);
  } catch {}
  app.exit(0);
  return;
}

// In a Wayland session Electron may have been told to run as a Wayland app (Hyprland's wiki
// suggests ELECTRON_OZONE_PLATFORM_HINT=auto). A Wayland app can't put its window where it
// wants or let clicks through it, so claudetop starts itself again through XWayland.
if (isLinux && process.env.WAYLAND_DISPLAY && process.env.DISPLAY) {
  const platform = app.commandLine.getSwitchValue('ozone-platform');
  const hint = app.commandLine.getSwitchValue('ozone-platform-hint') || process.env.ELECTRON_OZONE_PLATFORM_HINT || '';
  if (platform === 'wayland' || (!platform && /^(wayland|auto)$/i.test(hint))) {
    process.env.ELECTRON_OZONE_PLATFORM_HINT = 'x11';
    app.relaunch({
      execPath: process.env.APPIMAGE || process.execPath, // an AppImage's own files vanish when it exits
      args: [...process.argv.slice(1).filter((a) => !a.startsWith('--ozone-platform')), '--ozone-platform=x11'],
    });
    app.exit(0);
    return;
  }
}

const SESSIONS_DIR = path.join(os.homedir(), '.claude', 'claudetop', 'sessions');
const CONFIG_FILE = path.join(app.getPath('userData'), 'config.json');
const { createStats, duration } = require('./stats');
const stats = createStats(path.join(app.getPath('userData'), 'stats.json'));
const STRIP_HEIGHT = 230;
const STALE_MS = 24 * 60 * 60 * 1000;

let win = null;
let tray = null;
let config = {
  mode: 'walk',
  fixedX: null,
  displayId: null,
  lockIn: false,
  panicWhenDone: false,
  roam: false, // wander over every monitor instead of staying on the chosen one
  walkOnWindows: false, // the whole screen, standing on top of windows (not maximized ones)
  spiderWalk: false, // walk round all four edges of the display like a spider
  hat: 'none', // 'none' | 'hard' | 'propeller' | 'miner' | 'agent47'
  dance: 'apps', // 'off' | 'apps' (music apps only) | 'any' (anything playing, browsers too)
  tv: true, // sit down and watch a little TV while you watch videos
  jealous: true, // cry when you open another AI
  hitmanAuto: true, // turn into Agent 47 while a Hitman game is running
  sounds: true, // a jingle when work is done, a ping when Claude Code needs you
  dnd: false, // do not disturb, switched on by hand
  dndCalls: true, // do not disturb while an app uses the microphone (calls, streams)
  birthday: null, // "MM-DD"
  soundsSnoozedUntil: 0, // "Snooze sounds for an hour"
  lastX: null, // where Claude was standing (walk mode), so it starts there next time
  gameMode: true, // hide on a fullscreen game's screen, play along on the others
  seasonal: true, // snow in winter, a pumpkin at Halloween...
  setupDone: false, // Linux: the first-launch question has been asked (Windows asks in the installer)
  phones: [], // paired Android phones: [{ id, name, tokenHash, added }]
  pcId: null, // tells this PC apart when a phone goes looking for it again
  preview: null,
};
let focus = { pid: 0, name: '', title: '' };
let media = { playing: false, app: '', artist: '', title: '' };
let focusWatcher = null;
let spanAll = false; // window stretched along every monitor's floor (panic run)
let fullScreen = false; // window covering every monitor entirely (lock-in moves)
let windowsSeen = []; // every window on screen, front to back, as DIP rects with an id
let lockInJob = null; // { hwnd, fallback } while a lock-in animation plays
const CMD_FILE = path.join(os.tmpdir(), 'claudetop-cmd.txt');

// Lock-in mode: browser tabs whose title matches this get closed.
const BLOCKLIST =
  '\\b(porn\\w*|xxx|nsfw|hentai|nhentai|e-hentai|rule ?34|onlyfans|fansly|xvideos|xnxx|xhamster|redtube|' +
  'youporn|spankbang|eporner|hqporner|brazzers|motherless|chaturbate|stripchat|bongacams|livejasmin|' +
  'camsoda|myfreecams|cam4)(?![a-z0-9])'; // not \b, so "NSFW_GIF" still counts
// Process names (on Linux, matched as prefixes: "firefox-bin", "vivaldi-bin", "chromium-browse").
const BROWSERS = [
  'chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'librewolf', 'waterfox',
  'zen', 'floorp', 'chromium', 'thorium', 'yandex', 'iexplore',
];
const VIDEO_PLAYERS = /^(vlc|mpv|mpvnet|mpc-hc|mpc-hc64|mpc-be|mpc-be64|potplayermini64|potplayermini|wmplayer|ffplay|smplayer|celluloid|kmplayer|microsoft\.media\.player|zunevideo)(\.exe)?$/i;
const LOCK_IN_LINES = [
  'Lock in.',
  'Bro. Lock in.',
  'Not today. Lock in.',
  'Eyes on the code.',
  'Closed that for you. Lock in.',
  "We're shipping today. Lock in.",
  'Nope. Back to work.',
  'I saw that. Lock in.',
  'Focus mode: ON.',
  'Your future self says thanks.',
  'Touch grass later. Lock in now.',
  'That tab is gone. You are welcome.',
];

// ---------- config ----------
function loadConfig() {
  try {
    config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) };
  } catch {}
  config.preview = null; // previews never survive a restart
  if (typeof config.hat === 'boolean') config.hat = config.hat ? 'hard' : 'none'; // 0.1.3 had an on/off hat
}

function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    const { preview, ...saved } = config;
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(saved, null, 2));
  } catch {}
}

// While Hitman runs, Claude is Agent 47, whatever hat is saved; it changes back afterwards.
let hitmanRunning = false;
let hitmanSince = 0;
let micInUse = false; // some app is using the microphone: probably a call
function shownConfig() {
  const hitman = config.hitmanAuto && hitmanRunning && config.hat !== 'agent47';
  return {
    ...config,
    hat: hitman ? 'agent47' : config.hat,
    hitmanActive: hitman,
    hitmanRunning,
    hitmanSince,
    micInUse,
    mixedDpi: hasMixedDpi(),
    connectedAgents: hooksSetup.connectedAgentIds(),
  };
}

function setHitman(running) {
  if (running === hitmanRunning) return;
  hitmanRunning = running;
  hitmanSince = running ? Date.now() : 0;
  if (running) countStat('hitman');
  pushConfig();
}

function setMic(inUse) {
  if (inUse === micInUse) return;
  micInUse = inUse;
  pushConfig();
}

// ---------- stats and achievements ----------
function countStat(key, amount = 1) {
  const unlocked = stats.add(key, amount);
  for (const a of unlocked) if (win) win.webContents.send('achievement', a);
  updateRecap();
  if (unlocked.length) rebuildMenus();
}

function recapText() {
  const t = stats.todayStats();
  if (!t.tasks && !t.workMs) return 'Today: nothing yet';
  const silent = t.silent ? `, ${t.silent} without a prompt` : '';
  return `Today: ${t.tasks} task${t.tasks === 1 ? '' : 's'}, ${duration(t.workMs)} of work${silent}`;
}

let lastRecap = '';
function updateRecap() {
  const text = recapText();
  if (text === lastRecap) return;
  lastRecap = text;
  if (tray) tray.setToolTip(`claudetop\n${text}`);
  rebuildMenus();
}

ipcMain.on('stat', (_e, key, amount) => countStat(String(key), Number(amount) || 1));

function pushConfig() {
  if (win) win.webContents.send('config', shownConfig());
  rebuildMenus();
}

// ---------- session files ----------
function readSessions() {
  const sessions = [];
  let files = [];
  try {
    files = fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith('.json'));
  } catch {
    return sessions;
  }
  const now = Date.now();
  for (const f of files) {
    const full = path.join(SESSIONS_DIR, f);
    try {
      const rec = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (now - rec.at > STALE_MS) {
        fs.rmSync(full, { force: true });
        continue;
      }
      sessions.push({ id: f.slice(0, -5), ...rec });
    } catch {}
  }
  return sessions;
}

let lastSessions = [];
let lastSessionsJson = '';
function pushSessions() {
  lastSessions = readSessions();
  const json = JSON.stringify(lastSessions);
  if (json === lastSessionsJson) return;
  lastSessionsJson = json;
  if (win) win.webContents.send('sessions', lastSessions);
  if (bridge) bridge.update();
}

function watchSessions() {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  let pending = null;
  try {
    fs.watch(SESSIONS_DIR, () => {
      clearTimeout(pending);
      pending = setTimeout(pushSessions, 80);
    });
  } catch {}
  setInterval(pushSessions, 5000); // fallback in case a watch event is missed
}

// ---------- foreground window ----------
// Linux: xprop/playerctl polling in-process (platform-linux.js).
function watchFocusLinux() {
  focusWatcher = linux.startWatcher({
    lockIn: config.lockIn,
    blocklist: BLOCKLIST,
    browsers: BROWSERS,
    onFocus: (f) => {
      focus = f;
      if (win) win.webContents.send('focus', focus);
      phoneFocusChanged();
      updateGame();
    },
    onMedia: (m) => {
      media = m;
      if (win) win.webContents.send('media', media);
    },
    onLockIn: (id, windowRect, tabRect) => startLockIn(id, parseRect(windowRect), parseRect(tabRect)),
    onHitman: setHitman,
    onMic: setMic,
    onWindows: walksOnWindows() ? setWindows : null,
    getDisplays: () => screen.getAllDisplays(),
    ownPid: process.pid,
  });
}

// Windows: prefer a precompiled tiny .NET native watcher (~19 MB RAM, 0.1% CPU), falling back
// to PowerShell if csc.exe / WinMetadata is unavailable.
function attachWatcherLines(watcher) {
  focusWatcher = watcher;
  let buffered = '';
  watcher.stdout.setEncoding('utf8');
  watcher.stdout.on('data', (chunk) => {
    buffered += chunk;
    const lines = buffered.split(/\r?\n/);
    buffered = lines.pop();
    let focusChanged = false;
    for (const line of lines) {
      if (!line) continue;
      if (line.startsWith('TASKBAR\t')) {
        parseAutoHideTaskbar(line.slice(8));
        continue;
      }
      if (line.startsWith('LOCKIN\t')) {
        const [, hwnd, windowRect, tabRect] = line.split('\t');
        startLockIn(hwnd, parseRect(windowRect), parseRect(tabRect));
        continue;
      }
      if (line.startsWith('WINDOWS\t')) {
        setWindows(
          line.slice(8).split(';').filter(Boolean).map((w) => {
            const [id, l, t, r, b, stand] = w.split(',');
            return { id, ...parseRect([l, t, r, b].join(',')), stand: stand !== '0' };
          }).filter((w) => w.width)
        );
        continue;
      }
      if (line.startsWith('MIC\t')) {
        setMic(line.split('\t')[1] === '1');
        continue;
      }
      if (line.startsWith('HITMAN\t')) {
        setHitman(line.split('\t')[1] === '1');
        continue;
      }
      if (line.startsWith('BIONIC\t')) {
        setBionic(line.split('\t')[1] === '1');
        continue;
      }
      if (line.startsWith('MEDIA\t')) {
        const [, playing, app, artist, title, album, type] = line.split('\t');
        media = { playing: playing === '1', app: app || '', artist: artist || '', title: title || '', album: album || '', type: type || '' };
        if (win) win.webContents.send('media', media);
        continue;
      }
      const [pid, name, title, rect] = line.split('\t');
      focus = { pid: Number(pid), name: name || '', title: title || '', rect: rect || '' };
      focusChanged = true;
    }
    if (focusChanged) {
      if (win) win.webContents.send('focus', focus);
      if (!hiddenForGame && win && /^explorer$/i.test(focus.name || '')) {
        win.setAlwaysOnTop(true, 'screen-saver');
      }
      phoneFocusChanged();
      updateGame();
    }
  });
  watcher.on('exit', () => {
    if (focusWatcher !== watcher) return; // replaced on purpose
    focusWatcher = null;
    setTimeout(watchFocus, 2000);
  });
}

function spawnNativeFocusExe(exePath) {
  const args = [
    config.lockIn ? '1' : '0',
    BLOCKLIST,
    BROWSERS.join(','),
    CMD_FILE,
    walksOnWindows() ? '1' : '0',
    String(process.pid),
    config.dance !== 'off' || config.tv !== false ? '1' : '0',
  ];
  const watcher = spawn(exePath, args, { windowsHide: true });
  attachWatcherLines(watcher);
}

function spawnPowerShellWatcher() {
  const rawScript = fs.readFileSync(path.join(__dirname, 'focus-watch.ps1'), 'utf8');
  const csStart = rawScript.indexOf('@"\n');
  const csEnd = rawScript.indexOf('\n"@');
  const csHash = crypto
    .createHash('sha1')
    .update(csStart >= 0 && csEnd > csStart ? rawScript.slice(csStart, csEnd) : rawScript)
    .digest('hex')
    .slice(0, 12);
  const helperDll = path.join(app.getPath('userData'), `fw-${csHash}.dll`).replace(/'/g, "''");
  const needMedia = config.dance !== 'off' || config.tv !== false;
  // Passed inline so it works from inside the packaged app archive.
  const script = rawScript
    .replace('__LOCKIN__', config.lockIn ? '1' : '0')
    .replace('__BLOCKLIST__', BLOCKLIST)
    .replace('__BROWSERS__', BROWSERS.join(','))
    .replace('__CMDFILE__', CMD_FILE)
    .replace('__WINDOWS__', walksOnWindows() ? '1' : '0')
    .replace('__OWNPID__', String(process.pid))
    .replace('__HELPERDLL__', helperDll)
    .replace('__MEDIA__', needMedia ? '1' : '0');
  const bootstrap = '[Console]::InputEncoding = [Text.Encoding]::UTF8; & ([ScriptBlock]::Create([Console]::In.ReadToEnd()))';
  const watcher = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(bootstrap, 'utf16le').toString('base64')],
    { windowsHide: true }
  );
  watcher.stdin.on('error', () => {});
  watcher.stdin.end(script);
  attachWatcherLines(watcher);
}

let compilingNativeWatcher = false;
function watchFocus() {
  if (app.isQuitting) return;
  if (isLinux) return watchFocusLinux();
  if (process.platform !== 'win32') return;
  const csSrcPath = path.join(__dirname, 'focus-watch.cs');
  const windir = process.env.SystemRoot || 'C:\\Windows';
  const fx = path.join(windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const csc = path.join(fx, 'csc.exe');
  const winmdMedia = path.join(windir, 'System32', 'WinMetadata', 'Windows.Media.winmd');
  const winmdFound = path.join(windir, 'System32', 'WinMetadata', 'Windows.Foundation.winmd');
  if (fs.existsSync(csSrcPath) && fs.existsSync(csc) && fs.existsSync(winmdMedia) && fs.existsSync(winmdFound)) {
    const csCode = fs.readFileSync(csSrcPath, 'utf8');
    const hash = crypto.createHash('sha1').update(csCode).digest('hex').slice(0, 12);
    const ud = app.getPath('userData');
    const exePath = path.join(ud, `fw-exe-${hash}.exe`);
    if (fs.existsSync(exePath)) {
      spawnNativeFocusExe(exePath);
      return;
    }
    if (!compilingNativeWatcher) {
      compilingNativeWatcher = true;
      try {
        for (const f of fs.readdirSync(ud)) {
          if (/^fw-(?:exe-)?[0-9a-f]+\.(?:exe|dll|cs)$/i.test(f)) fs.rmSync(path.join(ud, f), { force: true });
        }
      } catch {}
      const tmpCs = path.join(ud, `fw-${hash}.cs`);
      fs.writeFileSync(tmpCs, csCode, 'utf8');
      execFile(
        csc,
        [
          '/nologo',
          '/optimize+',
          '/target:exe',
          `/out:${exePath}`,
          `/lib:${fx}`,
          '/r:Accessibility.dll',
          '/r:System.Runtime.dll',
          `/r:${winmdMedia}`,
          `/r:${winmdFound}`,
          tmpCs,
        ],
        { windowsHide: true },
        (err) => {
          compilingNativeWatcher = false;
          try { fs.rmSync(tmpCs, { force: true }); } catch {}
          if (app.isQuitting || focusWatcher) return;
          if (!err && fs.existsSync(exePath)) spawnNativeFocusExe(exePath);
          else spawnPowerShellWatcher();
        }
      );
      return;
    }
  }
  spawnPowerShellWatcher();
}

// ---------- game mode ----------
// A window covering a whole monitor is a game (or a fullscreen video). The page decides what to
// do: hide if Claude is on that monitor, otherwise grab a controller and play along.
const NOT_GAMES = /^(explorer|claudetop|electron|searchhost|searchapp|shellexperiencehost|startmenuexperiencehost|lockapp|textinputhost|gnome-shell|plasmashell|xfdesktop|nautilus|desktop)$/i;
let lastGame = '';

function updateGame() {
  let game = { active: false };
  const rect = parseRect(focus.rect);
  if (config.gameMode && rect && !NOT_GAMES.test(focus.name || '')) {
    const d = screen.getDisplayMatching(rect);
    const b = d.bounds;
    const covers = rect.x <= b.x + 2 && rect.y <= b.y + 2 && rect.x + rect.width >= b.x + b.width - 2 && rect.y + rect.height >= b.y + b.height - 2;
    if (covers) {
      const proc = (focus.name || '').toLowerCase();
      const browser = BROWSERS.some((n) => proc.startsWith(n));
      const videoApp = browser || VIDEO_PLAYERS.test(proc);
      game = { active: true, name: focus.name, title: focus.title, browser, videoApp, bounds: b };
    }
  }
  const key = JSON.stringify(game);
  if (key === lastGame) return;
  lastGame = key;
  if (win) win.webContents.send('game', game);
}

// Click on Claude: bring up the terminal (or editor) that session runs in. The hook recorded
// the session's process chain; the first of those processes with a window is the one.
const NOT_HOSTS = /^(explorer|svchost|services|wininit|winlogon|sihost|systemd|init|login|sshd|gnome-session-b|gnome-shell|kdeinit5|plasmashell)(\.exe)?$/i;
ipcMain.on('jump-to', (_e, chain, agent) => {
  const pids = (chain || [])
    .map((entry) => {
      const [pid, ...name] = String(entry).split(':');
      return { pid: Number(pid), name: name.join(':') };
    })
    .filter((p) => p.pid > 0 && !NOT_HOSTS.test(p.name))
    .map((p) => p.pid);
  if (isLinux) {
    if (focusWatcher) focusWatcher.focusPids(pids);
    return;
  }
  const suffix = agent ? `\t${String(agent).replace(/[\r\n\t]/g, '')}` : '';
  try { fs.writeFileSync(CMD_FILE, `focus ${pids.join(',')}${suffix}`); } catch {}
});

// Game mode on Claude's screen: get out of the way entirely.
let hiddenForGame = false;
ipcMain.on('set-hidden', (_e, hidden) => {
  if (!win || hidden === hiddenForGame) return;
  hiddenForGame = hidden;
  if (hidden) win.hide();
  else {
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
  }
});

// ---------- lock-in ----------
// "l,t,r,b" in physical pixels -> a DIP rect in screen coordinates (or null).
function parseRect(s) {
  const n = String(s || '').split(',').map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v)) || n[2] <= n[0] || n[3] <= n[1]) return null;
  const rect = { x: n[0], y: n[1], width: n[2] - n[0], height: n[3] - n[1] };
  return process.platform === 'win32' ? screen.screenToDipRect(null, rect) : rect;
}

// The helper found an NSFW tab: cover every screen so Claude can get to it, and let the
// page play its move. The page says when to close the tab and when it's finished.
function startLockIn(hwnd, windowRect, tabRect) {
  if (lockInJob || !win) return;
  const message = LOCK_IN_LINES[Math.floor(Math.random() * LOCK_IN_LINES.length)];
  // Safety nets: the tab closes within 8s even if the animation never asks; the window only
  // goes back to normal if the page never reports back (fetching a hat can take a while).
  lockInJob = {
    hwnd,
    closed: false,
    closeFallback: setTimeout(closeLockedTab, 8000),
    fallback: setTimeout(finishLockIn, 45000),
  };
  fullScreen = true;
  placeWindow();
  win.webContents.send('lockin', { message, windowRect, tabRect });
}

function closeLockedTab() {
  if (!lockInJob || lockInJob.closed) return;
  lockInJob.closed = true;
  if (isLinux) {
    if (focusWatcher) focusWatcher.closeTab(lockInJob.hwnd);
    return;
  }
  try { fs.writeFileSync(CMD_FILE, `close ${lockInJob.hwnd}`); } catch {}
}

function finishLockIn() {
  if (!lockInJob) return;
  closeLockedTab(); // never leave the tab open, even if the animation broke
  clearTimeout(lockInJob.closeFallback);
  clearTimeout(lockInJob.fallback);
  lockInJob = null;
  fullScreen = false;
  if (win) placeWindow();
}

// The helper bakes in the lock-in setting, so swap it for a fresh one.
function restartFocusWatcher() {
  const old = focusWatcher;
  focusWatcher = null;
  if (old) (isLinux ? old.stop() : old.kill());
  watchFocus();
}

// ---------- window ----------
// The chosen monitor, or the primary one if it's unplugged or none was chosen.
function targetDisplay() {
  return screen.getAllDisplays().find((d) => d.id === config.displayId) || screen.getPrimaryDisplay();
}

// A strip along the bottom of the chosen monitor, or across all of them during a panic run.
// The renderer gets each monitor's floor so Claude stands on the right taskbar everywhere, and
// on the screen's bottom edge where there's no taskbar.
// Under WSL, Linux sees the whole screen but the Windows taskbar is drawn on top of it,
// so stand on the taskbar instead of behind it.
const WSL_TASKBAR = isLinux && /microsoft/i.test(os.release()) ? 48 : 0;

// Windows auto-hide taskbar state per display id: keeps the screen edge trigger strip clear
// (and prevents QUNS_BUSY fullscreen suppression) while sliding claudetop's floor with the bar.
let autoHideTaskbars = null; // null = docked, Map<displayId, { edge, winArea, workArea }> when auto-hide

function edgeGapDip(d) {
  return Math.max(2, Math.ceil(3 / (d.scaleFactor || 1)));
}

function findDisplayForMonitor(ml, mt, mr, mb, isPrimary) {
  const primary = screen.getPrimaryDisplay();
  if (isPrimary) return primary;
  const mw = mr - ml;
  const mh = mb - mt;
  const all = screen.getAllDisplays();
  const nonPrimary = all.length > 1 ? all.filter((x) => x.id !== primary.id) : all;
  const center = screen.screenToDipPoint({ x: Math.round((ml + mr) / 2), y: Math.round((mt + mb) / 2) });
  const sizeMatches = nonPrimary.filter(
    (x) => Math.abs(Math.round(x.bounds.width * x.scaleFactor) - mw) <= 2 &&
      Math.abs(Math.round(x.bounds.height * x.scaleFactor) - mh) <= 2,
  );
  const pool = sizeMatches.length ? sizeMatches : nonPrimary;
  if (pool.length === 1) return pool[0];
  let best = pool[0] || primary;
  let bestDist = Infinity;
  for (const x of pool) {
    const cx = x.bounds.x + x.bounds.width / 2;
    const cy = x.bounds.y + x.bounds.height / 2;
    const dist = (cx - center.x) ** 2 + (cy - center.y) ** 2;
    if (dist < bestDist) { bestDist = dist; best = x; }
  }
  return best;
}

function parseAutoHideTaskbar(payload) {
  if (payload === '0') {
    if (autoHideTaskbars === null) return;
    autoHideTaskbars = null;
    if (win) placeWindow();
    return;
  }
  // focus-watch emits "1\t<trayRect>|<monRect>|<isPrimary>;..." and watchFocus strips only "TASKBAR\t".
  if (payload.startsWith('1\t')) payload = payload.slice(2);
  const next = new Map();
  let metaChanged = autoHideTaskbars === null;
  let becameShown = false;
  for (const item of payload.split(';').filter(Boolean)) {
    const [trayPart, monPart, priPart] = item.split('|');
    if (!trayPart || !monPart) continue;
    const [tl, tt, tr, tb] = trayPart.split(',').map(Number);
    const [ml, mt, mr, mb] = monPart.split(',').map(Number);
    const mw = mr - ml;
    const mh = mb - mt;
    if (![tl, tt, tr, tb, ml, mt, mr, mb].every(Number.isFinite) || mw <= 0 || mh <= 0 || tr <= tl || tb <= tt) continue;
    const d = findDisplayForMonitor(ml, mt, mr, mb, priPart === '1');
    if (!d) continue;
    const b = d.bounds;
    const sx = b.width / mw;
    const sy = b.height / mh;
    const t = {
      x: b.x + (tl - ml) * sx,
      y: b.y + (tt - mt) * sy,
      width: (tr - tl) * sx,
      height: (tb - tt) * sy,
    };
    const gap = edgeGapDip(d);
    const right = b.x + b.width;
    const bottom = b.y + b.height;
    let edge = 'bottom';
    const workArea = { ...b };
    const winArea = { ...b };
    if (t.width >= t.height) {
      if (t.y + t.height / 2 >= b.y + b.height / 2) {
        edge = 'bottom';
        winArea.height = Math.max(1, b.height - gap);
        const visTop = Math.min(bottom - gap, Math.max(b.y, Math.round(t.y)));
        workArea.height = Math.max(1, visTop - b.y);
      } else {
        edge = 'top';
        winArea.y = b.y + gap;
        winArea.height = Math.max(1, b.height - gap);
        const visBot = Math.max(b.y + gap, Math.min(bottom, Math.round(t.y + t.height)));
        workArea.y = visBot;
        workArea.height = Math.max(1, bottom - visBot);
      }
    } else if (t.x + t.width / 2 < b.x + b.width / 2) {
      edge = 'left';
      winArea.x = b.x + gap;
      winArea.width = Math.max(1, b.width - gap);
      const visRight = Math.max(b.x + gap, Math.min(right, Math.round(t.x + t.width)));
      workArea.x = visRight;
      workArea.width = Math.max(1, right - visRight);
    } else {
      edge = 'right';
      winArea.width = Math.max(1, b.width - gap);
      const visLeft = Math.min(right - gap, Math.max(b.x, Math.round(t.x)));
      workArea.width = Math.max(1, visLeft - b.x);
    }
    const shown =
      workArea.x > winArea.x ||
      workArea.y > winArea.y ||
      workArea.width < winArea.width ||
      workArea.height < winArea.height;
    const prev = autoHideTaskbars ? autoHideTaskbars.get(d.id) : null;
    if (!prev || prev.edge !== edge || prev.winArea.x !== winArea.x || prev.winArea.y !== winArea.y ||
        prev.winArea.width !== winArea.width || prev.winArea.height !== winArea.height) {
      metaChanged = true;
    }
    if (shown && (!prev || !prev.shown)) becameShown = true;
    next.set(d.id, { edge, winArea, workArea, shown });
  }
  if (autoHideTaskbars && autoHideTaskbars.size !== next.size) metaChanged = true;
  autoHideTaskbars = next;
  if (!win) return;
  if (metaChanged) placeWindow();
  else sendLayout();
  if ((becameShown || metaChanged) && !hiddenForGame) win.setAlwaysOnTop(true, 'screen-saver');
}

// The part of a monitor that isn't taskbar or panel. Electron can't see Hyprland's bars
// (waybar...), so there Hyprland says how much room they take.
function areaOf(d) {
  if (IS_HYPRLAND) {
    const r = hypr.reservedFor(d.id);
    return { x: d.bounds.x + r.l, y: d.bounds.y + r.t, width: d.bounds.width - r.l - r.r, height: d.bounds.height - r.t - r.b };
  }
  if (autoHideTaskbars && autoHideTaskbars.has(d.id)) return autoHideTaskbars.get(d.id).workArea;
  return d.workArea;
}

// Fixed window bounds per display: matches areaOf except on auto-hide taskbars, where the window
// stops just short of the trigger edge so we never resize mid-animation.
function windowAreaOf(d) {
  if (IS_HYPRLAND) return areaOf(d);
  if (autoHideTaskbars && autoHideTaskbars.has(d.id)) return autoHideTaskbars.get(d.id).winArea;
  if (process.platform === 'win32' && d.workArea.height === d.bounds.height && d.workArea.width === d.bounds.width &&
      (!autoHideTaskbars || autoHideTaskbars.size === 0)) {
    return { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: Math.max(1, d.bounds.height - edgeGapDip(d)) };
  }
  return d.workArea;
}

const floorOf = (d) => areaOf(d).y + areaOf(d).height - WSL_TASKBAR;
const windowFloorOf = (d) => windowAreaOf(d).y + windowAreaOf(d).height - WSL_TASKBAR;

// Walking on windows needs to know where they are: Windows' helper, Hyprland, or xprop.
const canSeeWindows = () =>
  process.platform === 'win32' || (isLinux && !IS_WSL && (IS_HYPRLAND || (linux.available.xprop && linux.available.xwininfo)));
const walksOnWindows = () => !!config.walkOnWindows && canSeeWindows();

function hasMixedDpi() {
  const all = screen.getAllDisplays();
  return new Set(all.map((d) => d.scaleFactor)).size > 1;
}

// A single Windows HWND can only use one DPI scale factor at a time, so only span across
// monitors sharing the home display's scale factor when mixed DPI is present.
function compatibleDisplays(home, wantAll) {
  const all = screen.getAllDisplays();
  if (!wantAll) return [home];
  if (process.platform === 'win32') {
    const same = all.filter((d) => d.scaleFactor === home.scaleFactor);
    return same.length ? same : [home];
  }
  return all;
}

let winBounds = null;
function applyWinBounds(bounds, tries = 4) {
  if (!win) return;
  win.setBounds(bounds);
  if (process.platform !== 'win32' || tries <= 0) return;
  const got = win.getBounds();
  if (got.x !== bounds.x || got.y !== bounds.y || got.width !== bounds.width || got.height !== bounds.height) {
    setTimeout(() => {
      if (win && winBounds === bounds) applyWinBounds(bounds, tries - 1);
    }, 40);
  }
}

function placeWindow() {
  const home = targetDisplay();
  const displays = compatibleDisplays(home, spanAll || fullScreen);
  const winAreas = displays.map(windowAreaOf);
  const left = Math.min(...winAreas.map((a) => a.x));
  const right = Math.max(...winAreas.map((a) => a.x + a.width));
  const bottom = Math.max(...displays.map(windowFloorOf));
  // Keep 1px off the very top on Windows so a tall overlay never matches exact monitor bounds (QUNS_BUSY).
  const minTop = Math.min(...displays.map((d) => d.bounds.y)) + (process.platform === 'win32' ? 1 : 0);
  const anyAutoHide = !!(autoHideTaskbars && autoHideTaskbars.size > 0);
  const tall = fullScreen || walksOnWindows() || !!config.spiderWalk;
  const top = tall
    ? Math.max(minTop, Math.min(...winAreas.map((a) => a.y)))
    : Math.max(minTop, Math.min(...displays.map(windowFloorOf)) - STRIP_HEIGHT - (anyAutoHide ? 64 : 0));
  winBounds = { x: left, y: top, width: right - left, height: bottom - top };
  applyWinBounds(winBounds);
  if (IS_HYPRLAND) placeOnHyprland();
  sendLayout();
}

function sendLayout() {
  if (!win || !winBounds) return;
  const home = targetDisplay();
  const displays = compatibleDisplays(home, spanAll || fullScreen);
  const left = winBounds.x;
  const top = winBounds.y;
  const bottom = winBounds.y + winBounds.height;
  const segment = (d) => ({
    left: areaOf(d).x - left,
    right: areaOf(d).x + areaOf(d).width - left,
    ground: Math.max(0, bottom - floorOf(d)),
    ceil: Math.max(0, areaOf(d).y - top),
  });
  const all = compatibleDisplays(home, true);
  win.webContents.send('layout', {
    winX: left,
    winY: top,
    home: segment(home),
    segments: displays.map(segment),
    // the reachable desktop within the window's DPI group
    desktop: {
      left: Math.min(...all.map((d) => areaOf(d).x)) - left,
      right: Math.max(...all.map((d) => areaOf(d).x + areaOf(d).width)) - left,
    },
  });
  sendPlatforms();
}

// Hyprland tiles new windows and ignores where they ask to go: float it, pin it to every
// workspace and move it there through Hyprland. Until the window has appeared, keep trying.
let hyprTries = 0;
let hyprBusy = false;
async function placeOnHyprland() {
  if (hyprBusy || !win || !winBounds) return;
  hyprBusy = true;
  const bounds = winBounds;
  let found = false;
  try {
    found = await hypr.placeOwnWindow(bounds, screen.getAllDisplays(), process.pid);
  } catch {}
  hyprBusy = false;
  if (bounds !== winBounds) return placeOnHyprland(); // it moved again meanwhile
  if (!found && hyprTries++ < 40) setTimeout(placeOnHyprland, 250);
  if (found) hyprTries = 0;
}

// Bars can start after claudetop (both at login): check what they take now and then.
let lastReserved = '';
async function watchHyprlandBars() {
  try {
    const key = JSON.stringify(await hypr.refreshReserved(screen.getAllDisplays()));
    if (key !== lastReserved) {
      lastReserved = key;
      if (win) placeWindow();
    }
  } catch {}
  setTimeout(watchHyprlandBars, 3000);
}

// ---------- walking on windows ----------
// The page gets the top edge of every window it can stand on (the parts no window in front
// covers) and every window's outline, so it can tell a ledge from a wall (src/platforms.js).
let lastPlatforms = '';

function setWindows(list) {
  windowsSeen = list;
  sendPlatforms();
}

function sendPlatforms() {
  if (!win || !winBounds) return;
  const list = walksOnWindows() ? windowsSeen : [];
  const { platforms, walls } = computePlatforms(list, winBounds, (x, y) => {
    const d = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) });
    return { area: areaOf(d), floor: floorOf(d) };
  });
  const key = JSON.stringify([platforms, walls]);
  if (key === lastPlatforms) return;
  lastPlatforms = key;
  win.webContents.send('platforms', { platforms, walls });
}

function setWalkOnWindows(on) {
  config.walkOnWindows = on;
  saveConfig();
  if (!on) windowsSeen = [];
  restartFocusWatcher(); // the helper only lists windows while this is on
  pushConfig();
  if (win) placeWindow();
}

function createWindow() {
  win = new BrowserWindow({
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      autoplayPolicy: 'no-user-gesture-required', // the jingles play without a click first
      spellcheck: false,
      backgroundThrottling: true,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  if (USE_SHAPE) win.setShape([{ x: 0, y: 0, width: 1, height: 1 }]); // until the page reports its shapes
  else win.setIgnoreMouseEvents(true, { forward: true });
  placeWindow();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => {
    lastPlatforms = '';
    placeWindow(); // resend the layout now that the page can hear it
    pushConfig();
    win.webContents.send('focus', focus);
    win.webContents.send('media', media);
    lastGame = '';
    if (hiddenForGame) {
      hiddenForGame = false; // the page starts out visible and will say if it wants hiding
      win.showInactive();
    }
    updateGame();
    pushSessions();
  });

  const onDisplaysChanged = () => {
    placeWindow();
    pushConfig();
  };
  screen.on('display-metrics-changed', onDisplaysChanged);
  screen.on('display-added', onDisplaysChanged);
  screen.on('display-removed', onDisplaysChanged);
}

// ---------- phone (the Android app) ----------
// Paired phones follow the sessions over the local network (src/phone-bridge.js).
let bridge = null;
const AGENT_TITLE = /^[^\p{L}\p{N}\s]\s|claude|antigravity|qwen|deepseek|\bdsh\b|hermes|bionic/iu;
const AGENT_PROCS = /^(claude|antigravity|agy|deepseek\s*harness|qwen|hermes|bionic)(\.exe)?$/i;

// The phone needs the window in front only to tell whether you've seen a "done", so other
// windows' titles stay on this PC.
function phoneFocus() {
  const showTitle = AGENT_TITLE.test(focus.title || '') || AGENT_PROCS.test(focus.name || '');
  const f = { pid: focus.pid, name: focus.name, title: showTitle ? focus.title : '' };
  if (focus.available === false) f.available = false;
  return f;
}

let phoneFocusTimer = null;
function phoneFocusChanged() {
  if (!bridge || phoneFocusTimer) return;
  phoneFocusTimer = setTimeout(() => {
    phoneFocusTimer = null;
    bridge.update();
  }, 250);
}

function startBridge() {
  if (!config.pcId) {
    config.pcId = require('crypto').randomBytes(8).toString('hex');
    saveConfig();
  }
  bridge = createBridge({
    pcId: config.pcId,
    phones: () => config.phones || [],
    setPhones: (list) => {
      config.phones = list;
      saveConfig();
      rebuildMenus();
    },
    snapshot: () => ({ sessions: lastSessions, focus: phoneFocus() }),
    onPaired: (phone) => {
      if (pairAbort) pairAbort.abort();
      dialog.showMessageBox({ type: 'info', title: 'claudetop', message: `Paired with ${phone.name}`, detail: 'The little Claude on your phone now follows your AI agents on this PC.' });
    },
  });
  bridge.refresh();
}

let pairAbort = null;
async function pairPhone() {
  if (pairAbort) return;
  const { code, addresses, port, name } = bridge.startPairing();
  pairAbort = new AbortController();
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const where = addresses.length ? addresses.map((a) => `${a}:${port}`).join(', ') : 'no network found';
  const firewall = process.platform === 'win32' ? '\n\nIf Windows asks, allow claudetop on private networks.' : '';
  await dialog.showMessageBox({
    type: 'info',
    title: 'claudetop',
    message: `Pair a phone: ${spaced}`,
    detail:
      `1. Install claudetop on your Android phone (from the claudetop website).\n` +
      `2. Open it, tap "${name}" and enter ${spaced}.\n\n` +
      `The phone needs to be on the same Wi-Fi as this PC. If it can't find the PC, type in ${where}.` +
      firewall,
    buttons: ['Cancel'],
    signal: pairAbort.signal,
  });
  pairAbort = null;
  bridge.stopPairing();
}

function forgetPhone(id) {
  config.phones = (config.phones || []).filter((p) => p.id !== id);
  saveConfig();
  bridge.refresh();
  rebuildMenus();
}

function phoneMenu() {
  const phones = config.phones || [];
  return [
    { label: 'Pair a phone…', click: pairPhone },
    ...(phones.length ? [{ type: 'separator' }] : []),
    ...phones.map((p) => ({
      label: p.name,
      submenu: [{ label: 'Forget this phone', click: () => forgetPhone(p.id) }],
    })),
  ];
}

// ---------- menus ----------
const PREVIEWS = [
  ['working', 'Working'],
  ['waiting', 'Needs you'],
  ['done', 'Done'],
  ['nocredit', 'Out of credits'],
  ['recharged', 'Tokens are back'],
  ['resting', 'Resting'],
];

function menuTemplate() {
  return [
    { label: 'claudetop', enabled: false },
    { label: recapText(), enabled: false },
    ...(stats.record() ? [{ label: `Record: ${stats.record()} task${stats.record() === 1 ? '' : 's'} in a day`, enabled: false }] : []),
    {
      label: `Achievements (${stats.achievements().filter((a) => a.unlocked).length}/${stats.achievements().length})`,
      submenu: stats.achievements().map((a) => ({
        label: a.unlocked ? `🏆 ${a.name}${a.description ? ` – ${a.description}` : ''}` : a.description ? `🔒 ${a.name} – ${a.description}` : '🔒 ???',
        enabled: false,
      })),
    },
    { type: 'separator' },
    {
      label: 'Walk around',
      type: 'radio',
      checked: config.mode === 'walk',
      click: () => setMode('walk'),
    },
    {
      label: 'Stay in place (drag to move)',
      type: 'radio',
      checked: config.mode === 'fixed',
      click: () => setMode('fixed'),
    },
    {
      label: 'Show on screen',
      submenu: displayMenu(),
    },
    {
      label: 'Roam across all screens',
      type: 'checkbox',
      checked: config.roam,
      enabled: screen.getAllDisplays().length > 1,
      click: (item) => setFlag('roam', item.checked),
    },
    {
      label: 'Walk on top of windows (uses the whole screen)',
      type: 'checkbox',
      checked: walksOnWindows(),
      enabled: canSeeWindows(),
      click: (item) => setWalkOnWindows(item.checked),
    },
    {
      label: 'Walk on all four edges (spider)',
      type: 'checkbox',
      checked: !!config.spiderWalk,
      click: (item) => {
        config.spiderWalk = item.checked;
        saveConfig();
        pushConfig();
        if (win) placeWindow();
      },
    },
    { type: 'separator' },
    {
      label: 'Panic when done (runs across all screens)',
      type: 'checkbox',
      checked: config.panicWhenDone,
      click: (item) => setFlag('panicWhenDone', item.checked),
    },
    {
      label: 'Hat',
      submenu: [
        ['none', 'No hat'],
        ['hard', 'Hard hat'],
        ['propeller', 'Propeller beanie'],
        ['miner', 'Miner hat (digs instead of walking)'],
        ['cowboy', 'Cowboy hat (rides a horse)'],
        ['wizard', 'Wizard hat (teleports)'],
        ['pirate', 'Pirate hat (sails a boat)'],
        ['astronaut', 'Astronaut helmet (low gravity)'],
        ['ninja', 'Ninja headband (dashes)'],
        ['crown', 'Crown (royal walk)'],
        ['chef', 'Chef hat (rolls on a meatball)'],
        ['agent47', 'Agent 47 (suit, red tie, barcode)'],
      ].map(([id, label]) => ({
        label,
        type: 'radio',
        checked: config.hat === id,
        click: () => setFlag('hat', id),
      })),
    },
    {
      label: 'Dance to music',
      submenu: [
        ['off', 'Off'],
        ['apps', 'Music apps only (Spotify, etc.)'],
        ['any', 'Anything playing (incl. browser videos)'],
      ].map(([id, label]) => ({
        label,
        type: 'radio',
        checked: config.dance === id,
        click: () => setFlag('dance', id),
      })),
    },
    {
      label: 'Watch TV when you watch videos',
      type: 'checkbox',
      checked: config.tv,
      click: (item) => setFlag('tv', item.checked),
    },
    {
      label: 'Sounds',
      type: 'checkbox',
      checked: config.sounds,
      click: (item) => setFlag('sounds', item.checked),
    },
    snoozeItem(),
    {
      label: 'Do not disturb',
      type: 'checkbox',
      checked: config.dnd,
      click: (item) => setFlag('dnd', item.checked),
    },
    {
      label: 'Quiet during calls (microphone in use)',
      type: 'checkbox',
      checked: config.dndCalls,
      click: (item) => setFlag('dndCalls', item.checked),
    },
    {
      label: 'Your birthday',
      submenu: birthdayMenu(),
    },
    {
      label: 'Become Agent 47 while Hitman runs',
      type: 'checkbox',
      checked: config.hitmanAuto,
      click: (item) => setFlag('hitmanAuto', item.checked),
    },
    {
      label: 'Game mode (hide during fullscreen games)',
      type: 'checkbox',
      checked: config.gameMode,
      click: (item) => {
        setFlag('gameMode', item.checked);
        updateGame();
      },
    },
    {
      label: 'Seasonal surprises',
      type: 'checkbox',
      checked: config.seasonal,
      click: (item) => setFlag('seasonal', item.checked),
    },
    {
      label: 'Cry when you open another AI',
      type: 'checkbox',
      checked: config.jealous,
      click: (item) => setFlag('jealous', item.checked),
    },
    { type: 'separator' },
    {
      label: 'Preview state',
      submenu: [
        {
          label: 'Live (follow AI agents)',
          type: 'radio',
          checked: !config.preview,
          click: () => setPreview(null),
        },
        ...PREVIEWS.map(([id, label]) => ({
          label,
          type: 'radio',
          checked: config.preview === id,
          click: () => setPreview(id),
        })),
      ],
    },
    {
      label: 'Lock-in mode (closes NSFW tabs)',
      type: 'checkbox',
      checked: config.lockIn,
      click: (item) => {
        config.lockIn = item.checked;
        saveConfig();
        restartFocusWatcher();
        pushConfig();
      },
    },
    {
      label: 'Connected agents',
      submenu: [
        ...hooksSetup.agentStatusList().map((a) => ({
          label: `${a.label}${a.detected ? '' : ' (not detected)'}`,
          type: 'checkbox',
          checked: a.installed,
          enabled: a.detected || a.installed,
          click: (item) => {
            try {
              if (item.checked) hooksSetup.installAgentHooks(a.id, hookCommand());
              else hooksSetup.uninstallAgentHooks(a.id);
            } catch {}
            syncBionicWatcher();
            pushConfig();
          },
        })),
        { type: 'separator' },
        {
          label: 'Connect all detected agents',
          click: () => {
            try { hooksSetup.installHooks(hookCommand(), { allDetected: true }); } catch {}
            syncBionicWatcher();
            pushConfig();
          },
        },
      ],
    },
    {
      label: (config.phones || []).length ? `Android phone (${config.phones.length} paired)` : 'Android phone',
      submenu: phoneMenu(),
    },
    {
      label: isLinux ? 'Start at login' : 'Start with Windows',
      type: 'checkbox',
      checked: startsAtLogin(),
      click: (item) => setStartsAtLogin(item.checked),
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ];
}

// Unpackaged, the login item must launch electron.exe *with* this app's folder.
function loginItem() {
  return app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function birthdayMenu() {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    { label: 'Not set', type: 'radio', checked: !config.birthday, click: () => setFlag('birthday', null) },
    ...MONTHS.map((name, m) => ({
      label: name,
      submenu: Array.from({ length: new Date(2024, m + 1, 0).getDate() }, (_, i) => {
        const value = `${pad(m + 1)}-${pad(i + 1)}`;
        return { label: `${name} ${i + 1}`, type: 'radio', checked: config.birthday === value, click: () => setFlag('birthday', value) };
      }),
    })),
  ];
}

// "Snooze sounds for an hour", or how long they're still snoozed for.
let snoozeTimer = null;
function snoozeItem() {
  const until = config.soundsSnoozedUntil || 0;
  if (until > Date.now()) {
    const time = new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return { label: `Sounds snoozed until ${time} (wake them)`, click: () => snoozeSounds(0) };
  }
  return { label: 'Snooze sounds for an hour', enabled: config.sounds !== false, click: () => snoozeSounds(60 * 60 * 1000) };
}

function snoozeSounds(ms) {
  config.soundsSnoozedUntil = ms ? Date.now() + ms : 0;
  saveConfig();
  pushConfig();
  clearTimeout(snoozeTimer);
  if (ms) snoozeTimer = setTimeout(rebuildMenus, ms + 1000); // the tray menu changes back by itself
}

// Scroll over Claude to try on the next or previous hat.
const HAT_ORDER = ['none', 'hard', 'propeller', 'miner', 'cowboy', 'wizard', 'pirate', 'astronaut', 'ninja', 'crown', 'chef', 'agent47'];
ipcMain.on('cycle-hat', (_e, step) => {
  const i = Math.max(0, HAT_ORDER.indexOf(config.hat));
  setFlag('hat', HAT_ORDER[(i + (step > 0 ? 1 : -1) + HAT_ORDER.length) % HAT_ORDER.length]);
});

ipcMain.on('set-last-x', (_e, x) => {
  config.lastX = Math.round(x);
  saveConfig();
});

function rebuildMenus() {
  if (tray) tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

function setMode(mode) {
  config.mode = mode;
  saveConfig();
  pushConfig();
}

function setFlag(key, value) {
  config[key] = value;
  saveConfig();
  if (key === 'dance' || key === 'tv') {
    if (key === 'dance' && value === 'off' && config.tv === false || key === 'tv' && !value && config.dance === 'off') {
      media = { playing: false, app: '', artist: '', title: '' };
      if (win) win.webContents.send('media', media);
    }
    restartFocusWatcher();
  }
  pushConfig();
}

function displayMenu() {
  const primaryId = screen.getPrimaryDisplay().id;
  const current = targetDisplay().id;
  // Number monitors left to right, like Windows does visually.
  const displays = [...screen.getAllDisplays()].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  return displays.map((d, i) => ({
    label: `Screen ${i + 1} (${d.size.width}×${d.size.height}${d.id === primaryId ? ', main' : ''})`,
    type: 'radio',
    checked: d.id === current,
    click: () => setDisplay(d.id),
  }));
}

// Claude walks over to the new screen: the page widens its window across all screens, walks,
// then narrows it to the new one. If it's already wide (panic run), just update the layout.
function setDisplay(id) {
  config.displayId = id;
  config.fixedX = null; // a spot on one screen means nothing on another
  saveConfig();
  if (spanAll || fullScreen || hasMixedDpi()) placeWindow();
  pushConfig();
}

function setPreview(state) {
  config.preview = state;
  pushConfig();
}

// 16x16 pixel-art Claude for the tray.
function trayIcon() {
  const art = [
    '................',
    '................',
    '................',
    '...##########...',
    '...##########...',
    '...##k####k##...',
    '...##k####k##...',
    '.##############.',
    '.##############.',
    '...##########...',
    '...##########...',
    '....#.#..#.#....',
    '....#.#..#.#....',
    '................',
    '................',
    '................',
  ];
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  art.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      const c = row[x];
      const i = (y * size + x) * 4;
      if (c === '#') buf.set([0x57, 0x77, 0xd9, 0xff], i); // BGRA of #D97757
      else if (c === 'k') buf.set([0x1a, 0x1a, 0x1a, 0xff], i);
    }
  });
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

// ---------- ipc ----------
// Clicks pass through the window except on Claude. Windows forwards mouse movement to the page
// so it can tell when the pointer reaches Claude; Linux can't, so there the main process
// watches the cursor and compares it with where the page says Claude is.
let claudeRect = null; // screen coordinates, Linux only
let pageWantsMouse = false; // hovering or dragging
let mouseEnabled = false;

ipcMain.on('set-ignore-mouse', (_e, ignore) => {
  pageWantsMouse = !ignore;
  if (win && !isLinux) win.setIgnoreMouseEvents(ignore, { forward: true });
});

// WSL (WSLg) hides click-through windows completely, and under Hyprland Electron can't follow
// the mouse over Wayland apps. There, the window is instead cut down to the shapes the page
// reports (Claude, its bubble, flying hats, the TV...), so the rest of the screen stays
// clickable.
let lastShape = '';
ipcMain.on('shape', (_e, rects) => {
  if (!win || !USE_SHAPE) return;
  const shape = rects.map((r) => ({
    x: Math.max(0, Math.floor(r.x)), y: Math.max(0, Math.floor(r.y)),
    width: Math.ceil(r.w), height: Math.ceil(r.h),
  })).filter((r) => r.width > 0 && r.height > 0);
  const key = JSON.stringify(shape);
  if (key === lastShape) return;
  lastShape = key;
  win.setShape(shape.length ? shape : [{ x: 0, y: 0, width: 1, height: 1 }]);
});

ipcMain.on('claude-rect', (_e, rect) => {
  claudeRect = rect;
});

function watchCursorLinux() {
  if (USE_SHAPE) return; // the window shape does the job there
  setInterval(() => {
    if (!win || !claudeRect) return;
    const p = screen.getCursorScreenPoint();
    // Claude plus any extra Claudes for other sessions.
    const rects = Array.isArray(claudeRect) ? claudeRect : [claudeRect];
    const over = rects.some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
    const want = over || pageWantsMouse;
    if (want !== mouseEnabled) {
      mouseEnabled = want;
      win.setIgnoreMouseEvents(!want);
    }
  }, 50);
}

// Linux has no installer wizard, so the first launch asks what the Windows installer asks.
async function firstRunLinux() {
  if (!isLinux || config.setupDone) return;
  const hint = linux.installHint();
  const detail = [
    'claudetop installs hooks/plugins for detected coding agents (Claude Code, Antigravity, Qwen Code, DeepSeek Harness, Hermes) so it can see what they are doing. ' +
      'You can toggle individual agents later from its right-click menu.',
    hint ? `\nSome features need tools that aren't installed. ${hint}` : '',
  ].join('');
  const { response, checkboxChecked } = await dialog.showMessageBox({
    type: 'question',
    title: 'claudetop',
    message: 'Connect claudetop to your AI coding agents?',
    detail,
    buttons: ['Connect', 'Not now'],
    defaultId: 0,
    cancelId: 1,
    checkboxLabel: 'Turn Claude into Agent 47 (suit, red tie, barcode)',
  });
  if (response === 0) {
    try { hooksSetup.installHooks(hookCommand(), { allDetected: true }); } catch {}
  }
  if (checkboxChecked) config.hat = 'agent47';
  config.setupDone = true;
  saveConfig();
  pushConfig();
}

ipcMain.on('lockin-close', closeLockedTab);
ipcMain.on('lockin-done', finishLockIn);

ipcMain.on('set-span', (_e, span) => {
  spanAll = !!span;
  if (win) placeWindow();
});

ipcMain.on('set-fixed-x', (_e, x) => {
  config.fixedX = Math.round(x);
  saveConfig();
});

ipcMain.on('show-menu', () => {
  Menu.buildFromTemplate(menuTemplate()).popup({ window: win });
});

// ---------- Bionic SQLite watcher (external Node >=22 with node:sqlite) ----------
let bionicWatcher = null;
let bionicRetry = null;
let bionicRunning = false;

function cleanupBionicSessions() {
  try {
    for (const f of fs.readdirSync(SESSIONS_DIR)) {
      if (/^bionic-.*\.json$/i.test(f)) fs.rmSync(path.join(SESSIONS_DIR, f), { force: true });
    }
  } catch {}
}

function setBionic(running) {
  if (running === bionicRunning) return;
  bionicRunning = running;
  if (!running) cleanupBionicSessions();
  syncBionicWatcher();
}

function resolveNodeExe() {
  const winDefault = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe');
  if (process.platform === 'win32' && fs.existsSync(winDefault)) return winDefault;
  return 'node';
}

function syncBionicWatcher() {
  clearTimeout(bionicRetry);
  const enabled =
    !app.isQuitting &&
    (process.platform !== 'win32' || bionicRunning) &&
    hooksSetup.connectedAgentIds().includes('bionic') &&
    fs.existsSync(hooksSetup.BIONIC_WATCH_DEST);
  if (!enabled) {
    if (bionicWatcher) {
      const old = bionicWatcher;
      bionicWatcher = null;
      try { old.kill(); } catch {}
    }
    return;
  }
  if (bionicWatcher) return;
  try {
    const child = spawn(resolveNodeExe(), [hooksSetup.BIONIC_WATCH_DEST], { windowsHide: true, stdio: 'ignore' });
    bionicWatcher = child;
    child.on('error', () => {
      if (bionicWatcher === child) bionicWatcher = null;
    });
    child.on('exit', () => {
      if (bionicWatcher !== child) return;
      bionicWatcher = null;
      if (!app.isQuitting && (process.platform !== 'win32' || bionicRunning) && hooksSetup.connectedAgentIds().includes('bionic')) {
        bionicRetry = setTimeout(syncBionicWatcher, 5000);
      }
    });
  } catch {}
}

function pruneStartupCaches() {
  const ud = app.getPath('userData');
  for (const dir of ['GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Code Cache', 'Cache']) {
    try { fs.rmSync(path.join(ud, dir), { recursive: true, force: true }); } catch {}
  }
}

// ---------- lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    pruneStartupCaches();
    loadConfig();
    if (app.isPackaged) {
      try { hooksSetup.refreshHooks(hookCommand()); } catch {}
    }
    startBridge();
    createWindow();
    const snoozeLeft = (config.soundsSnoozedUntil || 0) - Date.now();
    if (snoozeLeft > 0) snoozeTimer = setTimeout(rebuildMenus, snoozeLeft + 1000);
    cleanupBionicSessions();
    watchSessions();
    watchFocus();
    syncBionicWatcher();
    tray = new Tray(trayIcon());
    tray.setToolTip(`claudetop\n${recapText()}`);
    tray.on('click', () => tray.popUpContextMenu());
    rebuildMenus();
    if (isLinux) {
      watchCursorLinux();
      firstRunLinux();
    }
    if (IS_HYPRLAND) watchHyprlandBars();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    app.isQuitting = true;
    clearTimeout(bionicRetry);
    if (bionicWatcher) { try { bionicWatcher.kill(); } catch {} bionicWatcher = null; }
    if (focusWatcher) (isLinux ? focusWatcher.stop() : focusWatcher.kill());
    if (bridge) bridge.stop();
  });
}
