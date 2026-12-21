// Manages claudetop hooks and bridges across all supported AI agents on the device:
// Claude Code, Antigravity, Qwen Code, DeepSeek Harness (CLI & Desktop), and Hermes Agent.
// Existing settings, hooks, and configs are preserved; a .claudetop-backup is written before each edit.

const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const SETTINGS = path.join(HOME, '.claude', 'settings.json');
const MARKER = '--claudetop-hook';
const CLAUDE_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'Notification',
  'Stop',
  'StopFailure',
  'SessionEnd',
];

const HOOKS_DIR = path.join(__dirname, '..', 'hooks');
const DSH_PLUGIN_SRC = path.join(HOOKS_DIR, 'dsh-plugin.mjs');
const HERMES_PLUGIN_SRC = path.join(HOOKS_DIR, 'hermes-plugin');

const isOurs = (h) =>
  typeof h.command === 'string' &&
  (h.command.includes(MARKER) || (h.command.includes('claudetop') && h.command.includes('hooks/report.js')));

function readJson(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
  return text ? JSON.parse(text) : {};
}

function writeWithBackup(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.claudetop-backup');
  fs.writeFileSync(file, text, 'utf8');
}

function onPath(binNames) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return dirs.some((d) => binNames.some((b) => fs.existsSync(path.join(d, b))));
}

// ---------- Claude Code & Qwen Code (settings.json hooks) ----------
function applySettingsJsonHooks(file, command, agentTag) {
  const fullCmd = command ? `${command} ${MARKER}${agentTag ? ` --claudetop-agent=${agentTag}` : ''}` : null;
  const settings = readJson(file);
  settings.hooks = settings.hooks || {};
  for (const event of CLAUDE_EVENTS) {
    const groups = (settings.hooks[event] || [])
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) }))
      .filter((g) => g.hooks.length > 0);
    if (fullCmd) groups.push({ hooks: [{ type: 'command', command: fullCmd, timeout: 5 }] });
    if (groups.length) settings.hooks[event] = groups;
    else delete settings.hooks[event];
  }
  if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
  writeWithBackup(file, JSON.stringify(settings, null, 2) + '\n');
}

function settingsJsonInstalledCmd(file) {
  try {
    const hooks = readJson(file).hooks || {};
    for (const g of hooks.Stop || []) for (const h of g.hooks || []) if (isOurs(h)) return h.command;
  } catch {}
  return null;
}

function settingsJsonHasAll(file, expectedCmd) {
  const current = settingsJsonInstalledCmd(file);
  if (!current) return false;
  try {
    const hooks = readJson(file).hooks || {};
    const missing = CLAUDE_EVENTS.some((e) => !(hooks[e] || []).some((g) => (g.hooks || []).some(isOurs)));
    return !missing && current === expectedCmd;
  } catch {
    return false;
  }
}

// Qwen Code runs hook commands under Git Bash on Windows, which prefers POSIX /c/... paths.
function bashCommand(command) {
  if (process.platform !== 'win32') return command;
  return command.replace(/(^|["\s])([A-Za-z]):\//g, (_m, prefix, drive) => `${prefix}/${drive.toLowerCase()}/`);
}

// ---------- Antigravity (~/.gemini/config/hooks.json) ----------
const AGY_DIR = path.join(HOME, '.gemini', 'config');
const AGY_HOOKS = path.join(AGY_DIR, 'hooks.json');
const AGY_KEY = 'claudetop';

function agyCommand(command) {
  return `${command} ${MARKER} --claudetop-agent=antigravity`;
}

function buildAgyEntry(cmd) {
  const handler = { type: 'command', command: cmd, timeout: 5 };
  return {
    SessionStart: [handler],
    PreInvocation: [handler],
    PostInvocation: [handler],
    PreToolUse: [{ matcher: '*', hooks: [handler] }],
    PostToolUse: [{ matcher: '*', hooks: [handler] }],
    Stop: [handler],
  };
}

function applyAgyHooks(command) {
  const data = readJson(AGY_HOOKS);
  if (command) {
    data[AGY_KEY] = buildAgyEntry(agyCommand(command));
  } else {
    delete data[AGY_KEY];
  }
  writeWithBackup(AGY_HOOKS, JSON.stringify(data, null, 2) + '\n');
}

function agyInstalled() {
  try {
    const data = readJson(AGY_HOOKS);
    return !!(data[AGY_KEY] && Array.isArray(data[AGY_KEY].Stop) && data[AGY_KEY].Stop.some(isOurs));
  } catch {
    return false;
  }
}

function agyNeedsRefresh(command) {
  if (!agyInstalled()) return false;
  try {
    const data = readJson(AGY_HOOKS);
    const entry = data[AGY_KEY];
    const expected = agyCommand(command);
    const keys = ['SessionStart', 'PreInvocation', 'PostInvocation', 'PreToolUse', 'PostToolUse', 'Stop'];
    if (keys.some((k) => !Array.isArray(entry[k]) || !entry[k].length)) return true;
    return entry.Stop[0]?.command !== expected;
  } catch {
    return false;
  }
}

// ---------- DeepSeek Harness (~/.dsh/cordis.patch.yml + ~/.dsh/claudetop-dsh-plugin.mjs) ----------
const DSH_HOME = process.env.DSH_HOME || path.join(HOME, '.dsh');
const DSH_PATCH = path.join(DSH_HOME, 'cordis.patch.yml');
const DSH_PLUGIN_DEST = path.join(DSH_HOME, 'claudetop-dsh-plugin.mjs');
const DSH_START = '# claudetop-bridge-start';
const DSH_END = '# claudetop-bridge-end';
const DSH_BLOCK = [
  DSH_START,
  '- insert:',
  '    - id: claudetop-bridge',
  '      name: ./claudetop-dsh-plugin.mjs',
  DSH_END,
].join('\n');

function stripDshBlock(text) {
  const re = new RegExp(`\\r?\\n?${DSH_START}[\\s\\S]*?${DSH_END}\\r?\\n?`, 'g');
  return text.replace(re, '\n');
}

function applyDshHooks(install) {
  fs.mkdirSync(DSH_HOME, { recursive: true });
  if (install) {
    fs.copyFileSync(DSH_PLUGIN_SRC, DSH_PLUGIN_DEST);
    let current = fs.existsSync(DSH_PATCH) ? fs.readFileSync(DSH_PATCH, 'utf8') : '[]\n';
    const stripped = stripDshBlock(current).trimEnd();
    // Handle empty YAML array literal ("[]") cleanly.
    const bodyOnly = stripped.replace(/^\s*#.*$/gm, '').trim();
    const next = !bodyOnly || bodyOnly === '[]'
      ? `${DSH_BLOCK}\n`
      : `${stripped}\n${DSH_BLOCK}\n`;
    if (next !== current) writeWithBackup(DSH_PATCH, next);
  } else {
    if (fs.existsSync(DSH_PATCH)) {
      const current = fs.readFileSync(DSH_PATCH, 'utf8');
      const stripped = stripDshBlock(current).trim();
      const bodyOnly = stripped.replace(/^\s*#.*$/gm, '').trim();
      const next = !bodyOnly ? '[]\n' : `${stripped}\n`;
      if (next !== current) writeWithBackup(DSH_PATCH, next);
    }
    fs.rmSync(DSH_PLUGIN_DEST, { force: true });
  }
}

function dshInstalled() {
  try {
    if (!fs.existsSync(DSH_PATCH) || !fs.existsSync(DSH_PLUGIN_DEST)) return false;
    return fs.readFileSync(DSH_PATCH, 'utf8').includes('claudetop-bridge');
  } catch {
    return false;
  }
}

function syncDshPluginIfNeeded() {
  if (!dshInstalled()) return;
  try {
    const src = fs.readFileSync(DSH_PLUGIN_SRC, 'utf8');
    const dst = fs.readFileSync(DSH_PLUGIN_DEST, 'utf8');
    if (src !== dst) fs.writeFileSync(DSH_PLUGIN_DEST, src, 'utf8');
  } catch {}
}

// ---------- Hermes Agent (<HERMES_HOME>/plugins/claudetop + config.yaml) ----------
function resolveHermesHome() {
  if (process.env.HERMES_HOME) return process.env.HERMES_HOME;
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
    return path.join(local, 'hermes');
  }
  return path.join(HOME, '.hermes');
}

function hermesPaths() {
  const home = resolveHermesHome();
  return {
    home,
    config: path.join(home, 'config.yaml'),
    pluginDir: path.join(home, 'plugins', 'claudetop'),
  };
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dest, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function updateHermesConfig(configPath, enable) {
  let raw = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : '';
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw ? raw.split(/\r?\n/) : [];

  // Locate top-level `plugins:` section.
  let pluginsIdx = lines.findIndex((l) => /^plugins\s*:/.test(l));
  let pluginsEnd = lines.length;
  if (pluginsIdx >= 0) {
    for (let i = pluginsIdx + 1; i < lines.length; i++) {
      if (/^[A-Za-z0-9_.-]+\s*:/.test(lines[i])) {
        pluginsEnd = i;
        break;
      }
    }
  }

  if (enable) {
    if (pluginsIdx < 0) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      lines.push('plugins:', '  enabled:', '    - claudetop');
    } else {
      let enabledIdx = -1;
      for (let i = pluginsIdx + 1; i < pluginsEnd; i++) {
        if (/^\s+enabled\s*:/.test(lines[i])) {
          enabledIdx = i;
          break;
        }
      }
      if (enabledIdx < 0) {
        lines.splice(pluginsIdx + 1, 0, '  enabled:', '    - claudetop');
      } else {
        const line = lines[enabledIdx];
        const inline = /^\s+enabled\s*:\s*\[(.*)\]\s*(?:#.*)?$/.exec(line);
        if (inline) {
          const items = inline[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
          if (!items.includes('claudetop')) {
            items.push('claudetop');
            const indent = line.match(/^(\s*)/)[1];
            lines[enabledIdx] = `${indent}enabled: [${items.join(', ')}]`;
          }
        } else {
          const indent = line.match(/^(\s*)/)[1];
          let already = false;
          let insertAt = enabledIdx + 1;
          for (let i = enabledIdx + 1; i < pluginsEnd; i++) {
            const cur = lines[i];
            if (!cur.trim() || /^\s*#/.test(cur)) continue;
            const curIndent = cur.match(/^(\s*)/)[1].length;
            if (curIndent <= indent.length && !/^\s*-\s/.test(cur)) break;
            if (/^\s*-\s*['"]?claudetop['"]?\s*(?:#.*)?$/.test(cur)) already = true;
            insertAt = i + 1;
          }
          if (!already) lines.splice(insertAt, 0, `${indent}  - claudetop`);
        }
      }
    }
  } else if (pluginsIdx >= 0) {
    for (let i = pluginsIdx + 1; i < pluginsEnd; i++) {
      const inline = /^(\s+enabled\s*:\s*)\[(.*)\](\s*(?:#.*)?)$/.exec(lines[i]);
      if (inline) {
        const items = inline[2]
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s && s.replace(/^['"]|['"]$/g, '') !== 'claudetop');
        lines[i] = `${inline[1]}[${items.join(', ')}]${inline[3]}`;
        break;
      }
      if (/^\s+-\s*['"]?claudetop['"]?\s*(?:#.*)?$/.test(lines[i])) {
        lines.splice(i, 1);
        i--;
        pluginsEnd--;
      }
    }
  }

  const next = lines.join(eol).replace(/\n*$/, eol);
  if (next !== raw) writeWithBackup(configPath, next);
}

function applyHermesHooks(install) {
  const { home, config, pluginDir } = hermesPaths();
  fs.mkdirSync(home, { recursive: true });
  if (install) {
    copyDir(HERMES_PLUGIN_SRC, pluginDir);
    updateHermesConfig(config, true);
  } else {
    updateHermesConfig(config, false);
    fs.rmSync(pluginDir, { recursive: true, force: true });
  }
}

function hermesInstalled() {
  try {
    const { config, pluginDir } = hermesPaths();
    if (!fs.existsSync(path.join(pluginDir, '__init__.py')) || !fs.existsSync(config)) return false;
    const raw = fs.readFileSync(config, 'utf8');
    return /^\s*-\s*['"]?claudetop['"]?\s*(?:#.*)?$/m.test(raw) || /^\s+enabled\s*:\s*\[[^\]]*\bclaudetop\b[^\]]*\]/m.test(raw);
  } catch {
    return false;
  }
}

function syncHermesPluginIfNeeded() {
  if (!hermesInstalled()) return;
  try {
    const { pluginDir } = hermesPaths();
    for (const file of ['plugin.yaml', '__init__.py']) {
      const s = fs.readFileSync(path.join(HERMES_PLUGIN_SRC, file), 'utf8');
      const d = path.join(pluginDir, file);
      if (!fs.existsSync(d) || fs.readFileSync(d, 'utf8') !== s) fs.writeFileSync(d, s, 'utf8');
    }
  } catch {}
}

// ---------- Bionic (LM Studio Bionic ng-sessions SQLite watcher) ----------
const BIONIC_HOME = path.join(HOME, '.lmstudio', 'apps', 'bionic');
const CLAUDETOP_DIR = path.join(HOME, '.claude', 'claudetop');
const BIONIC_BRIDGE_CFG = path.join(CLAUDETOP_DIR, 'bionic.json');
const BIONIC_WATCH_SRC = path.join(HOOKS_DIR, 'bionic-watch.js');
const BIONIC_WATCH_DEST = path.join(CLAUDETOP_DIR, 'bionic-watch.js');

function bionicExePath() {
  const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  return path.join(local, 'Programs', 'Bionic', 'Bionic.exe');
}

function applyBionicHooks(install) {
  if (install) {
    fs.mkdirSync(CLAUDETOP_DIR, { recursive: true });
    fs.copyFileSync(BIONIC_WATCH_SRC, BIONIC_WATCH_DEST);
    fs.writeFileSync(BIONIC_BRIDGE_CFG, JSON.stringify({ enabled: true }, null, 2) + '\n', 'utf8');
  } else {
    try { fs.rmSync(BIONIC_BRIDGE_CFG, { force: true }); } catch {}
    try { fs.rmSync(BIONIC_WATCH_DEST, { force: true }); } catch {}
    try {
      const sessDir = path.join(CLAUDETOP_DIR, 'sessions');
      for (const f of fs.readdirSync(sessDir)) {
        if (f.startsWith('bionic-') && f.endsWith('.json')) fs.rmSync(path.join(sessDir, f), { force: true });
      }
    } catch {}
  }
}

function bionicInstalled() {
  try {
    return fs.existsSync(BIONIC_WATCH_DEST) && readJson(BIONIC_BRIDGE_CFG).enabled === true;
  } catch {
    return false;
  }
}

function syncBionicIfNeeded() {
  if (!bionicInstalled()) return;
  try {
    const s = fs.readFileSync(BIONIC_WATCH_SRC, 'utf8');
    if (!fs.existsSync(BIONIC_WATCH_DEST) || fs.readFileSync(BIONIC_WATCH_DEST, 'utf8') !== s) {
      fs.writeFileSync(BIONIC_WATCH_DEST, s, 'utf8');
    }
  } catch {}
}

// ---------- Agent registry ----------
const QWEN_SETTINGS = path.join(HOME, '.qwen', 'settings.json');
const AGENTS = [
  {
    id: 'claude',
    label: 'Claude Code',
    detect: () => fs.existsSync(path.join(HOME, '.claude')) || onPath(['claude', 'claude.exe']),
    isInstalled: () => {
      try {
        const hooks = readJson(SETTINGS).hooks || {};
        return (hooks.Stop || []).some((g) => (g.hooks || []).some(isOurs));
      } catch {
        return false;
      }
    },
    install: (cmd) => applySettingsJsonHooks(SETTINGS, cmd, ''),
    uninstall: () => applySettingsJsonHooks(SETTINGS, null, ''),
    refresh: (cmd) => {
      const expected = `${cmd} ${MARKER}`;
      if (settingsJsonInstalledCmd(SETTINGS) && !settingsJsonHasAll(SETTINGS, expected)) {
        applySettingsJsonHooks(SETTINGS, cmd, '');
      }
    },
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    detect: () => {
      const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
      return (
        fs.existsSync(path.join(HOME, '.gemini')) ||
        fs.existsSync(path.join(local, 'Programs', 'antigravity', 'Antigravity.exe')) ||
        onPath(['agy', 'agy.exe'])
      );
    },
    isInstalled: () => agyInstalled(),
    install: (cmd) => applyAgyHooks(cmd),
    uninstall: () => applyAgyHooks(null),
    refresh: (cmd) => {
      if (agyNeedsRefresh(cmd)) applyAgyHooks(cmd);
    },
  },
  {
    id: 'qwen',
    label: 'Qwen Code',
    detect: () => fs.existsSync(path.join(HOME, '.qwen')) || onPath(['qwen', 'qwen.exe']),
    isInstalled: () => !!settingsJsonInstalledCmd(QWEN_SETTINGS),
    install: (cmd) => applySettingsJsonHooks(QWEN_SETTINGS, bashCommand(cmd), 'qwen'),
    uninstall: () => applySettingsJsonHooks(QWEN_SETTINGS, null, 'qwen'),
    refresh: (cmd) => {
      const qCmd = bashCommand(cmd);
      const expected = `${qCmd} ${MARKER} --claudetop-agent=qwen`;
      if (settingsJsonInstalledCmd(QWEN_SETTINGS) && !settingsJsonHasAll(QWEN_SETTINGS, expected)) {
        applySettingsJsonHooks(QWEN_SETTINGS, qCmd, 'qwen');
      }
    },
  },
  {
    id: 'dsh',
    label: 'DeepSeek Harness',
    detect: () => {
      const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
      return (
        fs.existsSync(DSH_HOME) ||
        fs.existsSync(path.join(local, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe')) ||
        onPath(['dsh', 'dsh.cmd', 'dsh.exe'])
      );
    },
    isInstalled: () => dshInstalled(),
    install: () => applyDshHooks(true),
    uninstall: () => applyDshHooks(false),
    refresh: () => syncDshPluginIfNeeded(),
  },
  {
    id: 'hermes',
    label: 'Hermes Agent',
    detect: () => {
      const { home } = hermesPaths();
      return fs.existsSync(home) || fs.existsSync(path.join(home, 'bin', 'hermes.exe')) || onPath(['hermes', 'hermes.exe']);
    },
    isInstalled: () => hermesInstalled(),
    install: () => applyHermesHooks(true),
    uninstall: () => applyHermesHooks(false),
    refresh: () => syncHermesPluginIfNeeded(),
  },
  {
    id: 'bionic',
    label: 'Bionic',
    detect: () => fs.existsSync(BIONIC_HOME) || fs.existsSync(bionicExePath()),
    isInstalled: () => bionicInstalled(),
    install: () => applyBionicHooks(true),
    uninstall: () => applyBionicHooks(false),
    refresh: () => syncBionicIfNeeded(),
  },
];

function agentStatusList() {
  return AGENTS.map((a) => ({
    id: a.id,
    label: a.label,
    detected: a.detect(),
    installed: a.isInstalled(),
  }));
}

function connectedAgentIds() {
  return AGENTS.filter((a) => a.isInstalled()).map((a) => a.id);
}

function installAgentHooks(id, command) {
  const a = AGENTS.find((x) => x.id === id);
  if (a) a.install(command);
}

function uninstallAgentHooks(id) {
  const a = AGENTS.find((x) => x.id === id);
  if (a) a.uninstall();
}

function installHooks(command, { allDetected = false } = {}) {
  if (!allDetected) {
    AGENTS[0].install(command);
    return;
  }
  for (const a of AGENTS) {
    if (a.detect()) {
      try { a.install(command); } catch {}
    }
  }
}

function uninstallHooks({ all = true } = {}) {
  if (!all) {
    AGENTS[0].uninstall();
    return;
  }
  for (const a of AGENTS) {
    if (a.isInstalled()) {
      try { a.uninstall(); } catch {}
    }
  }
}

function hooksInstalled() {
  return AGENTS.some((a) => a.isInstalled());
}

function refreshHooks(command) {
  for (const a of AGENTS) {
    try { a.refresh(command); } catch {}
  }
}

module.exports = {
  SETTINGS,
  MARKER,
  AGENTS,
  agentStatusList,
  connectedAgentIds,
  installAgentHooks,
  uninstallAgentHooks,
  installHooks,
  uninstallHooks,
  hooksInstalled,
  refreshHooks,
  BIONIC_WATCH_DEST,
};
