import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const POLL_MS = 25;

const GONE_BOUND_MS = 10000;

export const WAIT_BOUND_MS = 120000;

export const realSleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function alive(pid) {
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

/** A clock that moves 25 ms per sleep whatever the wall time, so a slow machine lengthens a wait and never changes how many polls it makes; `fast` skips the real sleep. */
export function countedClock({ fast = false } = {}) {
  let time = 0;
  const sleeps = [];
  return { sleeps, total: () => time, now: () => time, sleep: (ms) => { sleeps.push(ms); time += ms; if (!fast) realSleep(ms); } };
}

export function endGrandchild(folder, { kill = process.kill, boundMs = GONE_BOUND_MS, ...clock } = {}) {
  const { now, sleep } = { ...countedClock(), ...clock };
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

function poll(done, { boundMs, now, sleep }) {
  const deadline = now() + boundMs;
  while (!done()) {
    if (now() >= deadline) return false;
    sleep(POLL_MS);
  }
  return true;
}

export function waitForFile(file, { ownerPid = null, boundMs = WAIT_BOUND_MS, now = Date.now, sleep = realSleep, isAlive = alive } = {}) {
  const ownerGone = () => ownerPid !== null && !isAlive(ownerPid);
  const settled = poll(() => existsSync(file) || ownerGone(), { boundMs, now, sleep });
  assert.ok(existsSync(file), settled ? `${file} was not written; its owner pid ${ownerPid} exited first` : `${file} was written`);
}

export function waitUntilGone(pid, { boundMs = WAIT_BOUND_MS, isAlive = alive, ...clock } = {}) {
  const { now, sleep } = { ...countedClock(), ...clock };
  assert.ok(poll(() => !isAlive(pid), { boundMs, now, sleep }), `the process ${pid} was still alive ${boundMs} ms of waiting later`);
}
