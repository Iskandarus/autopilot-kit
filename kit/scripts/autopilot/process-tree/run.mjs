// Runs a command to its end or its time limit, and on the limit ends its whole process tree before it answers.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SUPERVISOR = fileURLToPath(new URL('./supervise.mjs', import.meta.url));
const SUPERVISOR_MARGIN_MS = 60 * 1000;
export const SETTLE_MS = 2000;
export const KEEP_BYTES = 64 * 1024 * 1024;

function unreadable(result) {
  return {
    ok: false,
    status: result.status,
    timedOut: result.error?.code === 'ETIMEDOUT',
    stdout: result.stdout ?? '',
    stderr: `${result.stderr ?? ''}${result.error ? `${result.error.message}\n` : ''}`,
  };
}

/** The answer of shell.mjs's `run`, with `durationMs`; no process of the command is left when it answers a timeout. */
export function runEndingTree(command, args, { cwd, env, timeoutMs, keepBytes = KEEP_BYTES } = {}) {
  const result = spawnSync(process.execPath, [SUPERVISOR, JSON.stringify({ command, args, timeoutMs, settleMs: SETTLE_MS, keepBytes })], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: Number.isFinite(timeoutMs) ? timeoutMs + SUPERVISOR_MARGIN_MS : undefined,
    maxBuffer: 8 * KEEP_BYTES,
    windowsHide: true,
  });
  let outcome;
  try {
    outcome = JSON.parse(result.stdout);
  } catch {
    return unreadable(result);
  }
  return { ok: !outcome.timedOut && outcome.status === 0, ...outcome };
}
