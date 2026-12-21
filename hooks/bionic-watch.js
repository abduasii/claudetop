#!/usr/bin/env node
// Watches LM Studio Bionic's local ng-sessions.sqlite databases (read-only) while
// Bionic.exe is running and writes ~/.claude/claudetop/sessions/bionic-<id>.json.
// Requires Node >= 22.5 (node:sqlite). Exits cleanly if unsupported.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  process.exit(0);
}

const HOME = os.homedir();
const SESSIONS_DIR = process.env.CLAUDETOP_SESSIONS_DIR || path.join(HOME, '.claude', 'claudetop', 'sessions');
const BIONIC_PROJECTS = process.env.CLAUDETOP_BIONIC_PROJECTS || path.join(HOME, '.lmstudio', 'apps', 'bionic', 'projects');
const STALE_MS = 60 * 60 * 1000;
const STARTUP_ACTIVE_WINDOW_MS = 10 * 60 * 1000;
const CREDIT_RE = /credit balance|billing|usage limit|limit reached|rate.?limit|out of (extra )?usage|quota|credits_required/i;
const TEST_RE = /\b(test|tests|jest|vitest|pytest|mocha|ava|tap|rspec|phpunit|ctest|unittest)\b|\bgo test\b|\bcargo test\b|\bnpm t\b/i;
const SHELL_TOOL_RE = /^(shell_command|shellCommand|run_python|runPython|bash|powershell|pwsh)$/i;

const startedAt = Date.now();
const lastMtimes = new Map(); // dbPath -> mtime signature
const activeFiles = new Map(); // sessionId -> { file, payloadJson, lastUpdated }

function sanitizeId(id) {
  return String(id || 'unknown').replace(/[^\w-]/g, '');
}

function writeRecord(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  for (let i = 0; i < 15; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch {
      try {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      } catch {}
    }
  }
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(file, text);
}

function cleanupAllSessions() {
  for (const [id, info] of activeFiles) {
    try { fs.rmSync(info.file, { force: true }); } catch {}
    activeFiles.delete(id);
  }
}

function findBionicPids() {
  if (process.env.CLAUDETOP_BIONIC_FAKE_PID) {
    return [`${process.env.CLAUDETOP_BIONIC_FAKE_PID}:Bionic.exe`];
  }
  if (process.platform !== 'win32') return [];
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Bionic.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      timeout: 2500,
      windowsHide: true,
    });
    const chain = [];
    for (const line of out.split(/\r?\n/)) {
      const m = /^"([^"]+)","(\d+)"/.exec(line.trim());
      if (m && /bionic/i.test(m[1])) chain.push(`${m[2]}:${m[1]}`);
    }
    return chain;
  } catch {
    return [];
  }
}

function dbSignature(dbPath) {
  let sig = '';
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const st = fs.statSync(dbPath + suffix);
      sig += `${st.mtimeMs}:${st.size};`;
    } catch {}
  }
  return sig;
}

function readProjectName(projDir) {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(projDir, 'project.json'), 'utf8'));
    if (meta && meta.name && meta.name !== 'No Project') return meta.name;
  } catch {}
  return '';
}

function extractShellCommand(part) {
  const args = part && (part.arguments || part.args || part.input);
  if (!args) return '';
  if (typeof args === 'string') return args;
  if (typeof args === 'object') {
    for (const k of ['command', 'CommandLine', 'cmd', 'code', 'script']) {
      if (typeof args[k] === 'string') return args[k];
    }
  }
  return JSON.stringify(args);
}

function resultFailed(part) {
  const res = part && part.result;
  if (!res) return false;
  const text = typeof res === 'string' ? res : JSON.stringify(res);
  if (/Exit code:\s*[1-9]\d*/i.test(text)) return true;
  try {
    const arr = Array.isArray(res) ? res : [];
    for (const item of arr) {
      if (item && typeof item.text === 'string') {
        if (/Exit code:\s*[1-9]\d*/i.test(item.text)) return true;
        const parsed = JSON.parse(item.text);
        if (parsed && parsed.error) return true;
      }
    }
  } catch {}
  return false;
}

function analyzeSession(db, row, projectName, chain, now) {
  let sj = {};
  try { sj = JSON.parse(row.session_json || '{}'); } catch {}
  if (sj.isArchived || sj.subSessionType) return null;
  if (!row.committed_head_entry_id) return null;

  const updated = Number(row.updated_timestamp) || 0;
  if (now - updated > STALE_MS) return null;

  // Walk backwards from committed_head_entry_id to the start of the latest user turn (capped at 60).
  const getEntry = db.prepare('SELECT id, previous_id, entry_json FROM chat_entries WHERE id = ?');
  const turnEntries = [];
  let curId = row.committed_head_entry_id;
  const seen = new Set();
  for (let i = 0; i < 60 && curId && !seen.has(curId); i++) {
    seen.add(curId);
    const r = getEntry.get(curId);
    if (!r) break;
    let obj;
    try { obj = JSON.parse(r.entry_json); } catch { break; }
    turnEntries.push(obj);
    if (obj.type === 'message' && obj.message && obj.message.role === 'user') break;
    curId = r.previous_id || obj.previousId;
  }
  if (!turnEntries.length) return null;
  turnEntries.reverse();

  let taskStart = updated;
  let prompts = 0;
  let errorStreak = 0;
  let testsFailed = false;
  let rageAt = null;
  let tool = '';
  let pendingElicitations = 0;
  let turnEnded = false;
  let interrupted = false;
  let fatalError = null;
  const callTests = new Map();

  for (const e of turnEntries) {
    if (e.type === 'message' && e.message) {
      if (e.message.role === 'user') {
        taskStart = Number(e.createdTimestamp) || updated;
        prompts = 0;
        errorStreak = 0;
        testsFailed = false;
        rageAt = null;
        pendingElicitations = 0;
        turnEnded = false;
        interrupted = false;
        fatalError = null;
        tool = '';
      } else if (e.message.role === 'assistant') {
        for (const p of e.message.parts || []) {
          if (p && p.type === 'toolCallRequest') {
            tool = p.name || tool;
            const isTest = SHELL_TOOL_RE.test(tool) && TEST_RE.test(extractShellCommand(p));
            if (p.uniqueToolCallId) callTests.set(p.uniqueToolCallId, isTest);
          }
        }
      } else if (e.message.role === 'tool') {
        for (const p of e.message.parts || []) {
          if (p && p.type === 'toolCallResult') {
            const isTest = p.uniqueToolCallId ? !!callTests.get(p.uniqueToolCallId) : false;
            if (resultFailed(p)) {
              errorStreak++;
              if (errorStreak % 3 === 0) rageAt = Number(e.createdTimestamp) || updated;
              if (isTest) testsFailed = true;
            } else {
              errorStreak = 0;
              if (isTest) testsFailed = false;
            }
          }
        }
      }
    } else if (e.type === 'elicitationRequest') {
      pendingElicitations++;
      prompts++;
      tool = (e.source && e.source.toolId) || tool;
    } else if (e.type === 'elicitationResponse') {
      pendingElicitations = Math.max(0, pendingElicitations - 1);
    } else if ((e.type === 'forkPoint' && e.forkPoint === 'assistantTurnEnd') || e.type === 'turnSummary') {
      turnEnded = true;
    } else if (e.type === 'interrupted') {
      interrupted = true;
    } else if (e.type === 'error') {
      fatalError = e;
    }
  }

  let state;
  let event;
  let resetAt = null;
  if (fatalError) {
    const errText = JSON.stringify(fatalError);
    const noCred = fatalError.errorCode === 'credits_required' || CREDIT_RE.test(errText);
    state = noCred ? 'nocredit' : 'error';
    event = 'StopFailure';
    tool = '';
  } else if (pendingElicitations > 0) {
    state = 'waiting';
    event = 'PermissionRequest';
  } else if (turnEnded || interrupted) {
    // Only report finished historical turns if updated since start (or very recently with unread).
    const activeBefore = activeFiles.has(row.session_id);
    if (!activeBefore && updated < startedAt && !(row.has_unread && now - updated < STARTUP_ACTIVE_WINDOW_MS)) {
      return null;
    }
    state = 'done';
    event = 'Stop';
    tool = '';
  } else {
    if (now - updated > STARTUP_ACTIVE_WINDOW_MS && updated < startedAt) return null;
    state = sj.hasUserPausedDrive ? 'waiting' : 'working';
    event = tool ? 'PreToolUse' : 'UserPromptSubmit';
  }

  const cwd = (sj.sessionParams && sj.sessionParams.working_directory) || projectName || 'Bionic';
  const rec = {
    agent: 'bionic',
    state,
    event,
    cwd,
    tool: tool || '',
    at: updated || now,
    chain,
    taskStart,
    prompts,
    errorStreak,
    testsFailed,
  };
  if (rageAt) rec.rageAt = rageAt;
  if (resetAt) rec.resetAt = resetAt;
  return rec;
}

function pollOnce(force = false) {
  const pids = findBionicPids();
  if (!pids.length) {
    cleanupAllSessions();
    lastMtimes.clear();
    return false;
  }

  if (!fs.existsSync(BIONIC_PROJECTS)) return true;
  const now = Date.now();
  const seenSessions = new Set();

  let projDirs = [];
  try {
    projDirs = fs.readdirSync(BIONIC_PROJECTS, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return true;
  }

  for (const dirEnt of projDirs) {
    const projDir = path.join(BIONIC_PROJECTS, dirEnt.name);
    const dbPath = path.join(projDir, '.internal', 'ng-sessions.sqlite');
    if (!fs.existsSync(dbPath)) continue;

    const sig = dbSignature(dbPath);
    if (!force && lastMtimes.get(dbPath) === sig) {
      // Keep track of already emitted sessions belonging to this unchanged DB.
      for (const [sid, info] of activeFiles) {
        if (info.dbPath === dbPath) seenSessions.add(sid);
      }
      continue;
    }

    let db;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true, timeout: 250 });
      const rows = db
        .prepare(
          'SELECT session_id, session_name, committed_head_entry_id, session_json, updated_timestamp, has_unread ' +
            'FROM sessions WHERE is_transient = 0 AND parent_session_id IS NULL AND updated_timestamp > ? ' +
            'ORDER BY updated_timestamp DESC LIMIT 12',
        )
        .all(now - STALE_MS);
      const projectName = readProjectName(projDir);
      for (const row of rows) {
        const rec = analyzeSession(db, row, projectName, pids, now);
        if (!rec) continue;
        seenSessions.add(row.session_id);
        const file = path.join(SESSIONS_DIR, `bionic-${sanitizeId(row.session_id)}.json`);
        const json = JSON.stringify(rec);
        const prev = activeFiles.get(row.session_id);
        if (!prev || prev.payloadJson !== json) {
          writeRecord(file, json);
        }
        activeFiles.set(row.session_id, { dbPath, file, payloadJson: json, lastUpdated: rec.at });
      }
      lastMtimes.set(dbPath, sig);
    } catch {
      // Database may be checkpointing; retry on next tick.
      for (const [sid, info] of activeFiles) {
        if (info.dbPath === dbPath) seenSessions.add(sid);
      }
    } finally {
      if (db) try { db.close(); } catch {}
    }
  }

  for (const [sid, info] of activeFiles) {
    if (!seenSessions.has(sid)) {
      try { fs.rmSync(info.file, { force: true }); } catch {}
      activeFiles.delete(sid);
    }
  }
  return true;
}

if (process.argv.includes('--once')) {
  pollOnce(true);
  process.exit(0);
}

let timer = null;
function loop() {
  let running = false;
  try { running = pollOnce(); } catch {}
  timer = setTimeout(loop, running ? 400 : 2500);
}

function shutdown() {
  clearTimeout(timer);
  cleanupAllSessions();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

loop();
