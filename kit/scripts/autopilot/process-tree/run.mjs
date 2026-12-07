// Runs a command to its end or its time limit, and on the limit ends its whole process tree before it answers.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { endAndAwaitGone, endOrphan } from './end.mjs';

const SUPERVISOR = fileURLToPath(new URL('./supervise.mjs', import.meta.url));
const SUPERVISOR_MARGIN_MS = 60 * 1000;
export const SETTLE_MS = 2000;
export const KEEP_BYTES = 64 * 1024 * 1024;

function launchSupervisor(request, options) {
  return spawnSync(process.execPath, [SUPERVISOR, JSON.stringify(request)], options);
}

function unanswered(result, ended) {
  const survivor = ended?.stillRunning ? `the check with pid ${ended.pid} was still running after its tree was ended\n` : '';
  return {
    ok: false,
    status: result.status,
    timedOut: Boolean(ended),
    stdout: result.stdout ?? '',
    stderr: `${result.stderr ?? ''}${result.error ? `${result.error.message}\n` : ''}${survivor}`,
  };
}

/** The answer of shell.mjs's `run`, with `durationMs`; no process of the command is left when it answers a timeout. */
export function runEndingTree(command, args, { cwd, env, timeoutMs } = {}, { launch = launchSupervisor, ...waits } = {}) {
  const pidFolder = mkdtempSync(join(tmpdir(), 'autopilot-check-pid-'));
  const pidFile = join(pidFolder, 'check.json');
  try {
    const result = launch({ command, args, timeoutMs, settleMs: SETTLE_MS, keepBytes: KEEP_BYTES, pidFile }, {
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
      return unanswered(result, endOrphan(pidFile, waits));
    }
    if (outcome.timedOut) {
      const ended = endAndAwaitGone(pidFile, waits);
      const survivor = ended?.stillRunning ? `the check with pid ${ended.pid} was still running after its tree was ended
` : '';
      return { ok: false, ...outcome, stderr: `${outcome.stderr ?? ''}${survivor}` };
    }
    return { ok: outcome.status === 0, ...outcome };
  } finally {
    rmSync(pidFolder, { recursive: true, force: true });
  }
}
