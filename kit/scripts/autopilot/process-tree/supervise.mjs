// Runs one command as the root of its own process tree, ends the whole tree when its time runs out, and prints the outcome as JSON.
// Started by run.mjs with the command as JSON in its first argument; the command runs in this process's folder and environment.

import { spawn, spawnSync } from 'node:child_process';

const onWindows = process.platform === 'win32';

let child = null;
let exited = false;

/** Ends `pid` and every process under it: on Windows its tree, elsewhere its process group. */
function endTree(pid) {
  if (!pid) return;
  if (onWindows) {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {}
}

/** Ends the tree of a check that has not exited; the pid of one that has may already belong to another process. */
function endRunningTree() {
  if (child && !exited) endTree(child.pid);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    endRunningTree();
    process.exit(1);
  });
}

const { command, args, timeoutMs, settleMs } = JSON.parse(process.argv[2]);


const output = { stdout: '', stderr: '' };
let timedOut = false;
let durationMs = null;
let finished = false;
let timer = null;

child = spawn(command, args, { shell: onWindows, detached: !onWindows, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const started = Date.now();
if (Number.isFinite(timeoutMs)) timer = setTimeout(stop, timeoutMs);

for (const name of ['stdout', 'stderr']) {
  child[name].setEncoding('utf8');
  child[name].on('data', (chunk) => {
    output[name] += chunk;
  });
}

function finish(status, note) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  const stderr = `${output.stderr}${note ? `${note}\n` : ''}`;
  const outcome = { status, timedOut, durationMs: durationMs ?? Date.now() - started, stdout: output.stdout, stderr };
  process.stdout.write(JSON.stringify(outcome), () => process.exit(0));
}

function stopReading(status, note) {
  child.stdout.destroy();
  child.stderr.destroy();
  finish(status, note);
}

function stop() {
  if (exited) return;
  timedOut = true;
  durationMs = Math.max(Date.now() - started, timeoutMs);
  endTree(child.pid);
  setTimeout(() => stopReading(null), settleMs);
}

function heldOpen(status) {
  stopReading(status, `the output was still held open after the check exited, by a process it started; reading stopped ${settleMs} ms after the exit`);
}

child.on('error', (error) => finish(null, error.message));
child.on('exit', (code) => {
  exited = true;
  if (timedOut) return;
  clearTimeout(timer);
  durationMs = Date.now() - started;
  setTimeout(() => heldOpen(code), settleMs);
});
child.on('close', (code) => finish(timedOut ? null : code));
