#!/usr/bin/env node
// Universal AI agent hook reporter for claudetop.
// Reads a hook JSON payload from stdin (Claude Code, Qwen Code, Antigravity, etc.)
// and writes ~/.claude/claudetop/sessions/<id>.json.
// Never throws and always exits 0 so it never blocks the host agent.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const DIR = path.join(os.homedir(), '.claude', 'claudetop', 'sessions');
const CREDIT_RE = /credit balance|billing|usage limit|limit reached|rate.?limit|out of (extra )?usage|quota/i;
const TEST_RE = /\b(test|tests|jest|vitest|pytest|mocha|ava|tap|rspec|phpunit|ctest|unittest)\b|\bgo test\b|\bcargo test\b|\bnpm t\b/i;
const SHELL_TOOL_RE = /^(Bash|PowerShell|run_command|shell|bash|pwsh)$/i;

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function argAgent() {
  for (const a of process.argv) {
    if (a.startsWith('--claudetop-agent=')) return a.slice('--claudetop-agent='.length).trim().toLowerCase();
  }
  return '';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// When does the limit lift? Returns ms since epoch, or null.
function resetTime(text, now = Date.now()) {
  const epoch = text.match(/\|(\d{10})\b/);
  if (epoch) return Number(epoch[1]) * 1000;
  const rel = text.match(/resets?\s+in\s+(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?/i);
  if (rel && (rel[1] || rel[2])) return now + ((Number(rel[1]) || 0) * 60 + (Number(rel[2]) || 0)) * 60 * 1000;
  const at = text.match(/resets?\s+(?:at\s+)?(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!at) return null;
  let hour = Number(at[3]) % (at[5] ? 12 : 24);
  if (at[5] && at[5].toLowerCase() === 'pm') hour += 12;
  const d = new Date(now);
  d.setHours(hour, Number(at[4]) || 0, 0, 0);
  const month = at[1] ? MONTHS.indexOf(at[1].toLowerCase()) : -1;
  if (month >= 0) {
    d.setMonth(month, Number(at[2]));
    if (d.getTime() <= now - 24 * 60 * 60 * 1000) d.setFullYear(d.getFullYear() + 1);
  } else if (d.getTime() <= now) {
    d.setDate(d.getDate() + 1);
  }
  return d.getTime();
}

// Look at the tail of the transcript for an API error about credits / limits.
function transcriptNoCreditError(transcriptPath) {
  if (!transcriptPath) return null;
  try {
    const fd = fs.openSync(transcriptPath, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 64 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').trim().split('\n').slice(-6);
    for (const line of lines.reverse()) {
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (entry.type === 'user') return null;
      if (entry.isApiErrorMessage || entry.error) {
        const text = JSON.stringify(entry);
        return CREDIT_RE.test(text) ? text : null;
      }
    }
  } catch {}
  return null;
}

let creditError = null;

// Process ancestor chain ("pid:name") so claudetop can match foreground windows and jump to sessions.
function processChain() {
  if (process.platform === 'linux') return linuxProcessChain();
  if (process.platform !== 'win32') return [];
  const script =
    '$m=@{}; Get-CimInstance Win32_Process | ForEach-Object { $m[[int]$_.ProcessId]=$_ };' +
    `$p=${process.pid}; $out=@();` +
    'for($i=0; $i -lt 25 -and $m.ContainsKey($p); $i++){ $x=$m[$p]; $out+="$($x.ProcessId):$($x.Name)";' +
    ' $p=[int]$x.ParentProcessId; if($p -eq 0){break} }; $out -join ","';
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
    });
    return (r.stdout || '').trim().split(',').filter(Boolean);
  } catch {
    return [];
  }
}

function linuxProcessChain() {
  const chain = [];
  let pid = process.pid;
  for (let i = 0; i < 25 && pid > 1; i++) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const name = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'));
      const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      chain.push(`${pid}:${name}`);
      pid = ppid;
    } catch {
      break;
    }
  }
  return chain;
}

function isAntigravityPayload(input, agent) {
  return agent === 'antigravity' || (typeof input.hookEventName === 'string' && !input.hook_event_name);
}

function normalizeEvent(input, agent) {
  if (isAntigravityPayload(input, agent)) {
    const rawEvent = input.hookEventName || '';
    const toolCall = input.toolCall && typeof input.toolCall === 'object' ? input.toolCall : {};
    const toolName = toolCall.name || '';
    const toolArgs = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {};
    const cwd = input.cwd || (Array.isArray(input.workspacePaths) ? input.workspacePaths[0] : '') || '';
    const id = input.conversationId || input.session_id || 'unknown';
    return {
      isAntigravity: true,
      agent: agent || 'antigravity',
      event: rawEvent,
      id,
      cwd,
      toolName,
      toolInput: toolArgs,
      error: input.error || '',
      terminationReason: input.terminationReason || '',
      invocationNum: input.invocationNum,
      transcriptPath: input.transcriptPath || '',
      isInterrupt: input.terminationReason === 'USER_CANCELED',
      notificationType: '',
    };
  }
  return {
    isAntigravity: false,
    agent: agent || 'claude',
    event: input.hook_event_name || '',
    id: input.session_id || 'unknown',
    cwd: input.cwd || '',
    toolName: input.tool_name || '',
    toolInput: input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {},
    error: input.error || '',
    terminationReason: '',
    invocationNum: null,
    transcriptPath: input.transcript_path || '',
    isInterrupt: !!input.is_interrupt,
    notificationType: input.notification_type || '',
  };
}

function stateFor(norm, input) {
  if (norm.isAntigravity) {
    switch (norm.event) {
      case 'SessionStart':
        return 'idle';
      case 'PreInvocation':
      case 'PostInvocation':
      case 'PreToolUse':
      case 'PostToolUse':
        return 'working';
      case 'Stop': {
        if (norm.terminationReason === 'ERROR' || norm.error) {
          creditError = String(norm.error || norm.terminationReason || '');
          return CREDIT_RE.test(creditError) ? 'nocredit' : 'error';
        }
        return 'done';
      }
      default:
        return null;
    }
  }
  switch (norm.event) {
    case 'UserPromptSubmit':
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'SubagentStart':
      return 'working';
    case 'PermissionRequest':
      return 'waiting';
    case 'Notification':
      return norm.notificationType === 'idle_prompt' ? null : 'waiting';
    case 'Stop':
      creditError = transcriptNoCreditError(norm.transcriptPath);
      return creditError ? 'nocredit' : 'done';
    case 'StopFailure':
      creditError = JSON.stringify(input);
      return CREDIT_RE.test(creditError) ? 'nocredit' : 'error';
    case 'SessionStart':
      return 'idle';
    default:
      return null;
  }
}

function extractCommand(toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return '';
  for (const k of ['command', 'CommandLine', 'cmd']) {
    if (typeof toolInput[k] === 'string') return toolInput[k];
  }
  return '';
}

function taskStats(norm, previous, now) {
  const event = norm.event;
  let newTask = event === 'UserPromptSubmit';
  if (norm.isAntigravity && event === 'PreInvocation') {
    newTask = norm.invocationNum === 0 || !previous.state || ['idle', 'done', 'error', 'nocredit'].includes(previous.state);
  }
  const stats = {
    taskStart: newTask ? now : previous.taskStart || now,
    prompts: newTask ? 0 : previous.prompts || 0,
    errorStreak: newTask ? 0 : previous.errorStreak || 0,
    testsFailed: newTask ? false : !!previous.testsFailed,
  };
  if (previous.rageAt && !newTask) stats.rageAt = previous.rageAt;
  if ((event === 'Notification' && norm.notificationType === 'permission_prompt') || event === 'PermissionRequest') {
    stats.prompts++;
  }
  const command = extractCommand(norm.toolInput);
  const isTest = SHELL_TOOL_RE.test(norm.toolName || '') && TEST_RE.test(command);
  const isFailure = event === 'PostToolUseFailure' || (norm.isAntigravity && event === 'PostToolUse' && !!norm.error);
  if (event === 'PostToolUse' && !isFailure) {
    stats.errorStreak = 0;
    if (isTest) stats.testsFailed = false;
  }
  if (isFailure && !norm.isInterrupt) {
    stats.errorStreak++;
    if (stats.errorStreak % 3 === 0) stats.rageAt = now;
    if (isTest) stats.testsFailed = true;
  }
  return stats;
}

function main() {
  const rawAgent = argAgent();
  let input;
  try {
    input = JSON.parse(readStdin().replace(/^\uFEFF/, '').trim() || '{}');
  } catch {
    if (rawAgent === 'antigravity') process.stdout.write('{}');
    return;
  }

  const norm = normalizeEvent(input, rawAgent);
  if (norm.isAntigravity) {
    // Antigravity expects a valid JSON object on stdout for every hook event.
    process.stdout.write('{}');
  }

  if (!norm.event) return;

  const cleanId = String(norm.id || 'unknown').replace(/[^\w-]/g, '');
  const fileId = norm.agent === 'claude' ? cleanId : `${norm.agent}-${cleanId}`;
  const file = path.join(DIR, fileId + '.json');
  fs.mkdirSync(DIR, { recursive: true });

  if (norm.event === 'SessionEnd') {
    fs.rmSync(file, { force: true });
    return;
  }

  const state = stateFor(norm, input);
  if (!state) return;

  let previous = {};
  try { previous = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}

  const record = {
    agent: norm.agent,
    state,
    event: norm.event,
    cwd: norm.cwd || previous.cwd || '',
    tool: norm.toolName || '',
    at: Date.now(),
    chain: previous.chain && previous.chain.length ? previous.chain : processChain(),
  };
  if (state === 'nocredit') {
    const resetAt = resetTime(creditError || '');
    if (resetAt) record.resetAt = resetAt;
  }
  Object.assign(record, taskStats(norm, previous, record.at));
  writeRecord(file, JSON.stringify(record));
}

function writeRecord(file, text) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, text);
  for (let i = 0; i < 20; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(file, text);
}

if (!process.env.CLAUDETOP_HOOK_TEST) {
  try { main(); } catch (e) { if (process.env.CLAUDETOP_DEBUG) console.error(e); }
  process.exit(0);
}

module.exports = { resetTime, normalizeEvent, stateFor };
