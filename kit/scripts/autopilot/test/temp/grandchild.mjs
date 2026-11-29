import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const POLL_MS = 25;

const GONE_BOUND_MS = 10000;

export const realSleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function grandchildPid(folder) {
  const file = join(folder, 'grandchild.pid');
  return existsSync(file) ? Number(readFileSync(file, 'utf8')) : null;
}

export function endGrandchild(folder, { kill = process.kill, boundMs = GONE_BOUND_MS, now = Date.now, sleep = realSleep } = {}) {
  const pid = grandchildPid(folder);
  if (!pid || !alive(pid)) return;
  try {
    kill(pid);
  } catch {}
  const deadline = now() + boundMs;
  while (alive(pid)) {
    if (now() >= deadline) throw new Error(`the grandchild ${pid} was still alive ${boundMs} ms after the kill`);
    sleep(POLL_MS);
  }
}
