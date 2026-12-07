// Ends a process tree, and finds and ends the tree of a check whose supervisor is gone, from the pid file the supervisor wrote.

import { spawnSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const onWindows = process.platform === 'win32';
const POLL_MS = 25;
const GONE_BOUND_MS = 10000;

const realSleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Ends `pid` and every process under it: on Windows its tree, elsewhere its process group. */
export function endTree(pid) {
  if (!pid) return;
  if (onWindows) {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {}
}

/** Writes the pid file whole or not at all, so a reader never sees half of it. */
export function writeCheckFile(file, content) {
  const part = `${file}.part`;
  writeFileSync(part, JSON.stringify(content));
  renameSync(part, file);
}

function checkPid(file) {
  try {
    const { pid, ended } = JSON.parse(readFileSync(file, 'utf8'));
    return { pid: Number.isInteger(pid) && pid > 0 ? pid : null, ended: Boolean(ended) };
  } catch {
    return { pid: null, ended: false };
  }
}

function runningPid(file) {
  const { pid, ended } = checkPid(file);
  return ended ? null : pid;
}

/** Ends the tree of the root named in the pid file, ended or not, and waits for its pid to go; null when the file names none, else whether the pid is still running at the bound. */
export function endAndAwaitGone(file, { kill = endTree, now = Date.now, sleep = realSleep, probe = alive } = {}) {
  const { pid } = checkPid(file);
  if (!pid) return null;
  kill(pid);
  const deadline = now() + GONE_BOUND_MS;
  let stillRunning = probe(pid);
  while (stillRunning && now() < deadline) {
    sleep(POLL_MS);
    stillRunning = probe(pid);
  }
  return { pid, stillRunning };
}

export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Ends the tree of the check named in the pid file when it is not marked ended and waits for its pid to go; null when it ended none, else whether the pid is still running at the bound. */
export function endOrphan(file, { kill = endTree, now = Date.now, sleep = realSleep } = {}) {
  const pid = runningPid(file);
  if (!pid) return null;
  kill(pid);
  const deadline = now() + GONE_BOUND_MS;
  do {
    sleep(POLL_MS);
  } while (alive(pid) && now() < deadline);
  return { pid, stillRunning: alive(pid) };
}
