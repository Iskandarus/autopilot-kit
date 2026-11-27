// Runs one command as the root of its own process tree, ends the whole tree when its time runs out, and prints the outcome as JSON.
// Started by run.mjs with the command as JSON in its first argument; the command runs in this process's folder and environment.

import { spawn, spawnSync } from 'node:child_process';

const onWindows = process.platform === 'win32';
const SETTLE_MS = 5000;

const { command, args, timeoutMs } = JSON.parse(process.argv[2]);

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

const output = { stdout: '', stderr: '' };
let timedOut = false;
let durationMs = null;
let finished = false;
let timer = null;

const child = spawn(command, args, { shell: onWindows, detached: !onWindows, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const started = Date.now();
if (Number.isFinite(timeoutMs)) timer = setTimeout(stop, timeoutMs);

for (const name of ['stdout', 'stderr']) {
  child[name].setEncoding('utf8');
  child[name].on('data', (chunk) => {
    output[name] += chunk;
  });
}

function finish(status, error) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  const stderr = error ? `${output.stderr}${error.message}\n` : output.stderr;
  const outcome = { status, timedOut, durationMs: durationMs ?? Date.now() - started, stdout: output.stdout, stderr };
  process.stdout.write(JSON.stringify(outcome), () => process.exit(0));
}

function stop() {
  timedOut = true;
  durationMs = Math.max(Date.now() - started, timeoutMs);
  endTree(child.pid);
  setTimeout(() => {
    child.stdout.destroy();
    child.stderr.destroy();
    finish(null);
  }, SETTLE_MS);
}

child.on('error', (error) => finish(null, error));
child.on('close', (code) => finish(timedOut ? null : code));

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    endTree(child.pid);
    process.exit(1);
  });
}
