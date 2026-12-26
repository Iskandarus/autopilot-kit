// Runs one command as the root of its own process tree, ends the whole tree when its time runs out, and prints the outcome as JSON.
// Started by run.mjs with the command as JSON in its first argument; the command runs in this process's folder and environment.
// With `stopsOnInput`, anything written to its standard input ends the tree as its time limit does; a closed one ends nothing.

import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { endTree, findHolders, writeCheckFile } from './end.mjs';
import { endNamingTree } from './names.mjs';
import { recordLimit } from './table/limit-record.mjs';
import { startPlan } from './start.mjs';

const onWindows = process.platform === 'win32';

let child = null;
let exited = false;

/** Ends the tree of the check while it has not exited. */
function endRunningTree() {
  if (child && !exited) endTree(child.pid);
}

process.on('uncaughtException', (error) => {
  endRunningTree();
  process.stderr.write(`the supervisor of the check failed: ${error.stack ?? error}\n`, () => process.exit(1));
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    endRunningTree();
    process.exit(1);
  });
}

const { command, args, timeoutMs, settleMs, keepBytes, pidFile, priority, stopsOnInput } = JSON.parse(process.argv[2]);

/** The last `keepBytes` of a stream, and how many bytes before them were cut. */
function tail() {
  return { chunks: [], bytes: 0, cut: 0 };
}

function keep(kept, chunk) {
  kept.chunks.push(chunk);
  kept.bytes += chunk.length;
  while (kept.bytes - kept.chunks[0].length >= keepBytes) {
    const dropped = kept.chunks.shift();
    kept.bytes -= dropped.length;
    kept.cut += dropped.length;
  }
  const over = kept.bytes - keepBytes;
  if (over <= 0) return;
  kept.chunks[0] = kept.chunks[0].subarray(over);
  kept.bytes -= over;
  kept.cut += over;
}

function textOf(kept, name) {
  const buffer = Buffer.concat(kept.chunks);
  let start = 0;
  while (kept.cut > 0 && start < 3 && (buffer[start] & 0xc0) === 0x80) start += 1;
  const text = buffer.subarray(start).toString('utf8');
  return kept.cut > 0 ? `[the first ${kept.cut} bytes of ${name} were cut, the last ${keepBytes} are kept]\n${text}` : text;
}

const output = { stdout: tail(), stderr: tail() };
let timedOut = false;
let durationMs = null;
let finished = false;
let timer = null;
let launched = null;
let started = null;
let priorityRefused = null;
let named = {};

/** Lowers this supervisor before the check starts, so the check and what it starts inherit the priority; a refusal is answered with the outcome. */
function lowerSelf() {
  if (priority !== 'belowNormal') return;
  try {
    setPriority(process.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch (error) {
    priorityRefused = error.code ?? error.name;
  }
}

function finish(status, note, heldOpen) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  const stderr = `${textOf(output.stderr, 'stderr')}${note ? `${note}\n` : ''}`;
  const outcome = { status, timedOut, durationMs: durationMs ?? Date.now() - started, stdout: textOf(output.stdout, 'stdout'), stderr, ...(heldOpen ? { heldOpen } : {}), ...named, ...(priorityRefused ? { priorityRefused } : {}) };
  process.stdout.write(JSON.stringify(outcome), () => process.exit(0));
}

function stopReading(status, note, heldOpen) {
  child.stdout.destroy();
  child.stderr.destroy();
  finish(status, note, heldOpen);
}

/** Ends the tree of a check still running, records what that end answered and answers the check as timed out, after its own limit or, when `asked` to stop, after the time it really ran. */
function stop({ asked = false } = {}) {
  if (exited || finished || timedOut) return;
  timedOut = true;
  const ranMs = Date.now() - started;
  durationMs = asked ? ranMs : Math.max(ranMs, timeoutMs);
  named = endNamingTree(child.pid, { launched, started });
  if (pidFile) recordLimit(pidFile, { durationMs, ...named });
  setTimeout(endAgainAndAnswer, settleMs);
}

/** Ends the tree a second time while the check still runs, its pid still held by this supervisor, then answers it as timed out. */
function endAgainAndAnswer() {
  endRunningTree();
  stopReading(null);
}

function stopWhenAsked() {
  process.stdin.on('error', () => {});
  process.stdin.once('data', () => stop({ asked: true }));
}

function heldOpen(status) {
  if (finished) return;
  let holders = [];
  let unlisted = '';
  try {
    holders = findHolders({ pid: child.pid, launched, started });
  } catch (error) {
    unlisted = `; the processes holding it could not be listed: ${String(error.message).split('\n')[0]}`;
  }
  stopReading(status, `the output was still held open after the check exited, by a process it started; reading stopped ${settleMs} ms after the exit${unlisted}`, { root: child.pid, holders });
}

function startCheck(plan) {
  launched = Date.now();
  child = spawn(plan.file, plan.args, { ...plan.options, detached: !onWindows, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  started = Date.now();
  if (pidFile) writeCheckFile(pidFile, { pid: child.pid, launched, started });
  if (Number.isFinite(timeoutMs)) timer = setTimeout(stop, timeoutMs);
  if (stopsOnInput) stopWhenAsked();
  for (const name of ['stdout', 'stderr']) child[name].on('data', (chunk) => keep(output[name], chunk));
  child.on('error', (error) => finish(null, error.message));
  child.on('exit', (code) => {
    exited = true;
    if (pidFile) writeCheckFile(pidFile, { pid: child.pid, ended: true });
    if (timedOut) return;
    clearTimeout(timer);
    durationMs = Date.now() - started;
    setTimeout(() => heldOpen(code), settleMs);
  });
  child.on('close', (code) => finish(timedOut ? null : code));
}

lowerSelf();
const plan = startPlan(command, args);
if (plan.refused) {
  started = Date.now();
  finish(null, plan.refused);
} else {
  startCheck(plan);
}
