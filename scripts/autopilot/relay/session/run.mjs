// One headless autopilot session: its command line, the prompt on its stdin, its stream written to the logs, and the closing line it ends with.

import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveLimits } from '../../parallel/limits.mjs';
import { runFolder } from '../../run/journal.mjs';
import { mcpArgs } from '../mcp/servers.mjs';
import { modelArgs } from './model.mjs';
import { RATE_LIMIT_EVENT, limitHit, rateLimitsOf } from './limits.mjs';

export const SETTINGS = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'settings.json');
const STATUSES = ['batch_done', 'nothing_left', 'stopped'];
const STDERR_TAIL = 2000;
const EXIT_GRACE_MS = 2000;

export const RELAY_ENV = 'AUTOPILOT_RELAY';
export const WAIT_CEILING_ENV = 'CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS';
const BACKGROUND_STOPPED = /Background tasks still running (.*?) after the last turn [(](.*?)[)]; stopping them/;

export const batchWord = (batch) => (batch ? ` batch=${batch}` : '');

export const startPrompt = (batch) => `/autopilot${batchWord(batch)} start`;

export const continuePrompt = (batch, journal) => `/autopilot${batchWord(batch)} continue from the journal ${journal}`;

export function sessionArgs(id, model = null, settings = SETTINGS, mcp = []) {
  return ['-p', '--session-id', id, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'auto', '--settings', settings, ...modelArgs(model), ...mcp];
}

export const sessionEnv = (env = {}) => ({ ...process.env, ...env, [WAIT_CEILING_ENV]: '0' });

const count = (value) => Number.isInteger(value) && value >= 0;

const validClosing = (value) => (STATUSES.includes(value?.status) && count(value.handedOver) && count(value.agentsRunning) ? value : null);

export function closingLine(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim().replace(/^`+|`+$/g, ''));
  return lines.map((line) => (line.startsWith('{') ? validClosing(parsedLine(line)) : null)).findLast(Boolean) ?? null;
}

export function lastClosingLine(results) {
  for (const entry of results.toReversed()) {
    const value = closingLine(entry?.result);
    if (value) return value;
  }
  return null;
}

function parsedLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function stopTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

function endedByClaude(result, stderr) {
  const stopped = stderr.match(BACKGROUND_STOPPED);
  const reason = `it ended without the closing line: claude -p ended the session (terminal_reason ${result.terminal_reason ?? 'unknown'})`;
  return stopped ? `${reason}; claude -p stopped the background tasks still running after ${stopped[1]}: ${stopped[2]}` : reason;
}

function whyCut(code, closing, idleMs, stderr, result, allStderr) {
  if (idleMs !== null) return `it wrote no output for ${Math.round(idleMs / 60000)} minutes and was stopped`;
  if (code !== 0) return `it exited with code ${code}${closing ? '' : ' and no closing line'}${stderr ? ` (${stderr})` : ''}`;
  if (!closing && result && !result.is_error) return endedByClaude(result, allStderr);
  if (!closing) return 'it ended without the closing line';
  if (closing.agentsRunning > 0) return `it ended with ${closing.agentsRunning} agents still running`;
  return null;
}

export const REAL_CLOCK = { now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (handle) => clearTimeout(handle) };

export function runSession({ root, claude: [command, ...prefix], idleMs, clock = REAL_CLOCK, env = {}, onEvent = () => {}, onSpawn = () => {}, onProblem = (text) => process.stderr.write(`${text}\n`), model = null, settings = SETTINGS }, id, prompt) {
  const { args: mcp, problem } = mcpArgs(root);
  if (problem) onProblem(`autopilot relay: session ${id} starts with every MCP server of the machine: ${problem}`);
  const logs = join(runFolder(root), 'logs');
  mkdirSync(logs, { recursive: true });
  const stream = createWriteStream(join(logs, `session-${id}.jsonl`));
  return new Promise((resolve) => {
    const child = spawn(command, [...prefix, ...sessionArgs(id, model, settings, mcp)], { cwd: root, env: sessionEnv(env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    onSpawn(child);
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    let result = null;
    const results = [];
    let limits = null;
    const noteLimits = (info) => {
      limits = info ?? limits;
      const windows = rateLimitsOf(info);
      if (Object.keys(windows).length > 0) saveLimits(windows);
    };
    let pending = '';
    let stderr = '';
    let cutAfterIdleMs = null;
    let done = false;
    let exited = false;
    let lastOutputAt = clock.now();
    let timer = null;
    let graceTimer = null;
    const watch = (waitMs) => {
      timer = clock.setTimer(() => {
        if (exited || done) return;
        const quiet = clock.now() - lastOutputAt;
        if (quiet < idleMs) return watch(idleMs - quiet);
        cutAfterIdleMs = idleMs;
        stopTree(child);
      }, waitMs);
    };
    watch(idleMs);
    const read = (line) => {
      const entry = parsedLine(line);
      if (entry?.type === 'result') {
        result = entry;
        results.push(entry);
      }
      if (entry?.type === RATE_LIMIT_EVENT) noteLimits(entry.rate_limit_info);
      if (entry) onEvent(entry);
    };
    child.stdout.on('data', (chunk) => {
      lastOutputAt = clock.now();
      stream.write(chunk);
      const lines = `${pending}${chunk}`.split('\n');
      pending = lines.pop();
      lines.forEach(read);
    });
    child.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-STDERR_TAIL); });
    const finish = (code) => {
      if (done) return;
      done = true;
      clock.clearTimer(timer);
      clock.clearTimer(graceTimer);
      if (pending.trim()) read(pending);
      const closing = lastClosingLine(results);
      const tail = stderr.trim().split(/\r?\n/).at(-1)?.slice(0, 200) ?? '';
      const why = whyCut(code, closing, cutAfterIdleMs, tail, result, stderr);
      child.stdout.destroy();
      child.stderr.destroy();
      stream.end(() => resolve({ id, prompt, code, closing, cut: why !== null, why, limitHit: limitHit(limits, result) }));
    };
    child.on('error', (error) => { stderr = error.message; finish(-1); });
    child.on('exit', (code, signal) => {
      exited = true;
      clock.clearTimer(timer);
      graceTimer = clock.setTimer(() => finish(code ?? signal), EXIT_GRACE_MS);
    });
    child.on('close', (code, signal) => finish(code ?? signal));
  });
}
