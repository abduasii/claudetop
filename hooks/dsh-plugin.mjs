// DeepSeek Harness (dsh CLI & Desktop) Cordis plugin for claudetop.
// Loaded via ~/.dsh/cordis.patch.yml; uses only Node built-ins so it runs cleanly
// in both CLI and Desktop Electron without external package dependencies.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const name = 'claudetop-bridge';

const SESSIONS_DIR = path.join(os.homedir(), '.claude', 'claudetop', 'sessions');
const CREDIT_RE = /credit balance|billing|usage limit|limit reached|rate.?limit|out of (extra )?usage|quota/i;
const TEST_RE = /\b(test|tests|jest|vitest|pytest|mocha|ava|tap|rspec|phpunit|ctest|unittest)\b|\bgo test\b|\bcargo test\b|\bnpm t\b/i;
const SHELL_TOOL_RE = /^(bash|pwsh|powershell|run_command|terminal)$/i;

let cachedChain = null;
let chainPromise = null;

function resolveProcessChain() {
  if (cachedChain) return Promise.resolve(cachedChain);
  if (chainPromise) return chainPromise;
  if (process.platform === 'linux') {
    const chain = [];
    let pid = process.pid;
    for (let i = 0; i < 25 && pid > 1; i++) {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        const procName = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'));
        const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
        chain.push(`${pid}:${procName}`);
        pid = ppid;
      } catch {
        break;
      }
    }
    cachedChain = chain;
    return Promise.resolve(cachedChain);
  }
  if (process.platform !== 'win32') {
    cachedChain = [];
    return Promise.resolve(cachedChain);
  }
  const script =
    '$m=@{}; Get-CimInstance Win32_Process | ForEach-Object { $m[[int]$_.ProcessId]=$_ };' +
    `$p=${process.pid}; $out=@();` +
    'for($i=0; $i -lt 25 -and $m.ContainsKey($p); $i++){ $x=$m[$p]; $out+="$($x.ProcessId):$($x.Name)";' +
    ' $p=[int]$x.ParentProcessId; if($p -eq 0){break} }; $out -join ","';
  chainPromise = new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
      (err, stdout) => {
        cachedChain = err ? [] : String(stdout || '').trim().split(',').filter(Boolean);
        resolve(cachedChain);
      },
    );
  });
  return chainPromise;
}

function writeRecord(file, text) {
  try {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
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
  } catch {}
}

function removeRecord(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {}
}

function sanitizeId(id) {
  return String(id || 'unknown').replace(/[^\w-]/g, '');
}

function isSubagentMeta(meta) {
  return meta && meta.origin === 'subagent';
}

function extractCommand(argsText) {
  if (!argsText) return '';
  try {
    const obj = typeof argsText === 'string' ? JSON.parse(argsText) : argsText;
    if (obj && typeof obj === 'object') {
      for (const k of ['command', 'CommandLine', 'cmd', 'script']) {
        if (typeof obj[k] === 'string') return obj[k];
      }
    }
  } catch {}
  return '';
}

export function apply(ctx) {
  // Warm up the process chain asynchronously so event handlers remain instant.
  resolveProcessChain().catch(() => {});

  const states = new Map(); // sessionId -> tracking record

  function getEntry(id, cwd) {
    let entry = states.get(id);
    if (!entry) {
      entry = {
        agent: 'dsh',
        state: 'idle',
        event: 'SessionStart',
        cwd: cwd || process.cwd(),
        tool: '',
        at: Date.now(),
        taskStart: Date.now(),
        prompts: 0,
        errorStreak: 0,
        testsFailed: false,
        rageAt: null,
        callTests: new Map(),
      };
      states.set(id, entry);
    } else if (cwd && !entry.cwd) {
      entry.cwd = cwd;
    }
    return entry;
  }

  function flush(id, entry) {
    const file = path.join(SESSIONS_DIR, `dsh-${sanitizeId(id)}.json`);
    const payload = {
      agent: 'dsh',
      state: entry.state,
      event: entry.event,
      cwd: entry.cwd || '',
      tool: entry.tool || '',
      at: entry.at,
      chain: cachedChain || [],
      taskStart: entry.taskStart,
      prompts: entry.prompts,
      errorStreak: entry.errorStreak,
      testsFailed: entry.testsFailed,
    };
    if (entry.rageAt) payload.rageAt = entry.rageAt;
    if (entry.resetAt) payload.resetAt = entry.resetAt;
    if (!cachedChain) {
      resolveProcessChain().then((chain) => {
        if (chain.length && states.has(id)) {
          payload.chain = chain;
          writeRecord(file, JSON.stringify(payload));
        }
      });
    }
    writeRecord(file, JSON.stringify(payload));
  }

  ctx.on('agent/created', ({ agent }) => {
    if (!agent || isSubagentMeta(agent.session?.meta)) return;
    const entry = getEntry(agent.id, agent.session?.meta?.cwd);
    entry.state = 'idle';
    entry.event = 'SessionStart';
    entry.at = Date.now();
    flush(agent.id, entry);
  });

  ctx.on('session/event', (session, event) => {
    if (!session || isSubagentMeta(session.meta) || !event) return;
    const id = session.id;
    const entry = getEntry(id, session.meta?.cwd);
    const now = Date.now();
    entry.at = now;
    const data = event.data || {};

    switch (event.type) {
      case 'turn/start':
        entry.state = 'working';
        entry.event = 'UserPromptSubmit';
        entry.tool = '';
        entry.taskStart = now;
        entry.prompts = 0;
        entry.errorStreak = 0;
        entry.testsFailed = false;
        entry.rageAt = null;
        delete entry.resetAt;
        entry.callTests.clear();
        flush(id, entry);
        break;

      case 'tool/call': {
        entry.state = 'working';
        entry.event = 'PreToolUse';
        entry.tool = data.name || '';
        const isTest = SHELL_TOOL_RE.test(entry.tool) && TEST_RE.test(extractCommand(data.arguments));
        if (data.callId) entry.callTests.set(data.callId, isTest);
        flush(id, entry);
        break;
      }

      case 'tool/result': {
        entry.state = 'working';
        const callId = data.message?.toolCallId || data.message?.callId;
        const isTest = callId ? !!entry.callTests.get(callId) : false;
        if (callId) entry.callTests.delete(callId);
        const failed = !!data.error || !!data.message?.isError;
        if (failed) {
          entry.event = 'PostToolUseFailure';
          entry.errorStreak++;
          if (entry.errorStreak % 3 === 0) entry.rageAt = now;
          if (isTest) entry.testsFailed = true;
        } else {
          entry.event = 'PostToolUse';
          entry.errorStreak = 0;
          if (isTest) entry.testsFailed = false;
        }
        flush(id, entry);
        break;
      }

      case 'approval/asked':
        entry.state = 'waiting';
        entry.event = 'Notification';
        entry.tool = data.toolName || entry.tool;
        entry.prompts++;
        flush(id, entry);
        break;

      case 'approval/decided':
        if (entry.state === 'waiting') {
          entry.state = 'working';
          entry.event = 'PreToolUse';
          flush(id, entry);
        }
        break;

      case 'turn/end': {
        const reason = data.reason || {};
        if (reason.kind === 'error') {
          const errText = JSON.stringify(reason.error || '');
          entry.state = CREDIT_RE.test(errText) ? 'nocredit' : 'error';
          entry.event = 'StopFailure';
        } else {
          entry.state = 'done';
          entry.event = 'Stop';
        }
        entry.tool = '';
        flush(id, entry);
        break;
      }
    }
  });

  ctx.on('user-questions/request', async (request, next) => {
    const id = request?.agent?.id;
    const isSub = isSubagentMeta(request?.agent?.session?.meta);
    if (id && !isSub) {
      const entry = getEntry(id, request.agent?.session?.meta?.cwd);
      entry.state = 'waiting';
      entry.event = 'Notification';
      entry.prompts++;
      entry.at = Date.now();
      flush(id, entry);
    }
    try {
      return await next();
    } finally {
      if (id && !isSub) {
        const entry = states.get(id);
        if (entry && entry.state === 'waiting') {
          entry.state = 'working';
          entry.event = 'PostToolUse';
          entry.at = Date.now();
          flush(id, entry);
        }
      }
    }
  });

  ctx.on('agent/status', ({ agent, status }) => {
    if (!agent || isSubagentMeta(agent.session?.meta)) return;
    const entry = getEntry(agent.id, agent.session?.meta?.cwd);
    if (status === 'running' && entry.state !== 'working' && entry.state !== 'waiting') {
      entry.state = 'working';
      entry.event = 'UserPromptSubmit';
      entry.at = Date.now();
      flush(agent.id, entry);
    } else if (status === 'idle' && (entry.state === 'working' || entry.state === 'waiting')) {
      entry.state = 'done';
      entry.event = 'Stop';
      entry.tool = '';
      entry.at = Date.now();
      flush(agent.id, entry);
    }
  });

  ctx.on('agent/disposed', ({ agent }) => {
    if (!agent) return;
    const entry = states.get(agent.id);
    states.delete(agent.id);
    // Keep finished/error states briefly so one-shot CLI runs still celebrate completion.
    if (!entry || entry.state === 'idle' || entry.state === 'working' || entry.state === 'waiting') {
      removeRecord(path.join(SESSIONS_DIR, `dsh-${sanitizeId(agent.id)}.json`));
    }
  });
}
