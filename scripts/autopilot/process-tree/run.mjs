// Runs a command to its end or its time limit, and on the limit, or when a process it started holds its output after it exits, ends that tree before it answers.
// The async form runs the same supervisor as a child process, so the event loop stays free while the command runs.

import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { endedLine } from './names.mjs';
import { endLeft } from './table/left.mjs';
import { readLimitRecord } from './table/limit-record.mjs';
import { endOrphan } from './table/orphan.mjs';
import { awaitGone, endAndAwaitHolders, GONE_BOUND_MS } from './end.mjs';

const SUPERVISOR = fileURLToPath(new URL('./supervise.mjs', import.meta.url));
const SUPERVISOR_MARGIN_MS = 60 * 1000;
export const SETTLE_MS = 2000;
export const KEEP_BYTES = 64 * 1024 * 1024;

function launchSupervisor(request, options) {
  return spawnSync(process.execPath, [SUPERVISOR, JSON.stringify(request)], options);
}

/** Runs the supervisor as a child process, which an abort of `over` asks through its standard input to end the command. */
function launchSupervisorAsync(request, { over = null, ...options }) {
  return new Promise((resolve) => {
    const askToStop = () => child.stdin?.end('stop');
    const child = execFile(process.execPath, [SUPERVISOR, JSON.stringify({ ...request, stopsOnInput: over !== null })], options, (error, stdout, stderr) => {
      over?.removeEventListener('abort', askToStop);
      const status = error ? (Number.isInteger(error.code) ? error.code : null) : 0;
      resolve({ status, stdout: stdout ?? '', stderr: stderr ?? '', ...(error && status === null ? { error } : {}) });
    });
    child.stdin?.on('error', () => {});
    if (over?.aborted) askToStop();
    else over?.addEventListener('abort', askToStop, { once: true });
  });
}

function survivorLine(waited) {
  return waited?.stillRunning ? `the check with pid ${waited.pid} was still running after its tree was ended\n` : '';
}

const textOfCut = (result) => ({ stdout: result.stdout ?? '', stderr: `${result.stderr ?? ''}${result.error ? `${result.error.message}\n` : ''}` });

function unanswered(result, orphan) {
  const { stdout, stderr } = textOfCut(result);
  return { ok: false, status: result.status, timedOut: Boolean(orphan), stdout, stderr: `${stderr}${orphan?.note ?? ''}` };
}

const named = (holders) => holders.map(({ pid, group }) => (group ? `process group ${pid}` : `pid ${pid}`)).join(', ');

/** Ends the processes still holding the output after the check exited; the exit code decides unless one is left running. */
function endHeldOpen({ heldOpen, ...outcome }, waits) {
  const stderr = outcome.stderr ?? '';
  if (heldOpen.holders.length === 0) return { ...outcome, ok: false, stderr: `${stderr}no process holding the output open was found under the check with pid ${heldOpen.root}, so none was ended\n` };
  const { unended, left } = endAndAwaitHolders(heldOpen.holders, waits);
  if (unended.length > 0) return { ...outcome, ok: false, stderr: `${stderr}${unended.map((holder) => `the tree of ${named([holder])}, which held the output open, could not be ended: ${holder.reason}\n`).join('')}` };
  if (left.length > 0) return { ...outcome, ok: false, stderr: `${stderr}the output was still held open by ${named(left)} ${GONE_BOUND_MS / 1000} s after its tree was ended\n` };
  return { ...outcome, ok: outcome.status === 0, stderr: `${stderr}the tree of ${named(heldOpen.holders)}, which held the output open, was ended\n` };
}

/** Ends what a check that exited by itself at its limit left running, and names it in the answer. */
function endLeftRunning({ gone, unlisted: unread, ...outcome }, waits) {
  const { ended, unlisted, note } = endLeft({ ...gone, unlisted: unread }, waits);
  return { ok: false, ...outcome, ended, ...(unlisted ? { unlisted } : {}), stderr: `${outcome.stderr ?? ''}${endedLine(ended, unlisted)}${note}` };
}

const endedAtLimit = (outcome, note) => ({ ok: false, ...outcome, stderr: `${outcome.stderr ?? ''}${endedLine(outcome.ended, outcome.unlisted)}${note}` });

/** The answer of a supervisor cut after its end at the limit: a timeout with what the `record` of that end says, once what was left is ended. */
function cutAtLimit(result, record, pidFile, waits) {
  const outcome = { status: null, timedOut: true, ...textOfCut(result), ...record };
  if (outcome.gone) return endLeftRunning(outcome, waits);
  const orphan = endOrphan(pidFile, waits);
  return endedAtLimit(outcome, orphan ? orphan.note : survivorLine(awaitGone(pidFile, waits)));
}

function answerOf(result, pidFile, waits) {
  let outcome;
  try {
    outcome = JSON.parse(result.stdout);
  } catch {
    const record = readLimitRecord(pidFile);
    return record ? cutAtLimit(result, record, pidFile, waits) : unanswered(result, endOrphan(pidFile, waits));
  }
  if (outcome.timedOut && outcome.gone) return endLeftRunning(outcome, waits);
  if (outcome.timedOut) return endedAtLimit(outcome, survivorLine(awaitGone(pidFile, waits)));
  if (outcome.heldOpen) return endHeldOpen(outcome, waits);
  return { ok: outcome.status === 0, ...outcome };
}

function pidPlace() {
  const folder = mkdtempSync(join(tmpdir(), 'autopilot-check-pid-'));
  return { folder, file: join(folder, 'check.json'), remove: () => rmSync(folder, { recursive: true, force: true }) };
}

const requestOf = (command, args, { timeoutMs, priority }, pidFile) => ({ command, args, timeoutMs, settleMs: SETTLE_MS, keepBytes: KEEP_BYTES, pidFile, priority });

const launchOptionsOf = ({ cwd, env, timeoutMs }) => ({
  cwd,
  env,
  encoding: 'utf8',
  timeout: Number.isFinite(timeoutMs) ? timeoutMs + SUPERVISOR_MARGIN_MS : undefined,
  maxBuffer: 8 * KEEP_BYTES,
  windowsHide: true,
});

/** The answer of shell.mjs's `run`, with `durationMs`; no process of the command is left when it answers a timeout. */
export function runEndingTree(command, args, options = {}, { launch = launchSupervisor, ...waits } = {}) {
  const pid = pidPlace();
  try {
    return answerOf(launch(requestOf(command, args, options, pid.file), launchOptionsOf(options)), pid.file, waits);
  } finally {
    pid.remove();
  }
}

/** The answer of `runEndingTree` as a promise, its supervisor running as a child process meanwhile; an abort of `options.signal` ends the command's tree at once and loses its output, and one of `options.over` is a time limit reached: answered as one, unless the command has exited by then. */
export async function runEndingTreeAsync(command, args, options = {}, { launch = launchSupervisorAsync, ...waits } = {}) {
  const pid = pidPlace();
  try {
    return answerOf(await launch(requestOf(command, args, options, pid.file), { ...launchOptionsOf(options), ...(options.signal ? { signal: options.signal } : {}), ...(options.over ? { over: options.over } : {}) }), pid.file, waits);
  } finally {
    pid.remove();
  }
}
