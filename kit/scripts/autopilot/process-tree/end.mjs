// Ends a process tree, finds and ends the tree of a check whose supervisor is gone, from the pid file the supervisor wrote,
// and finds and ends the processes still holding the output of a check whose root has exited.

import { spawnSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { brief, endProcesses, snapshot, treeOf } from '../relay/window/processes.mjs';

const onWindows = process.platform === 'win32';
const POLL_MS = 25;
export const GONE_BOUND_MS = 10000;
const CLOCK_SLACK_MS = 1000;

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
  const left = pollUntilGone(() => (probe(pid) ? [pid] : []), { now, sleep });
  return { pid, stillRunning: left.length > 0 };
}

function pollUntilGone(running, { now, sleep }) {
  const deadline = now() + GONE_BOUND_MS;
  let left = running();
  while (left.length > 0 && now() < deadline) {
    sleep(POLL_MS);
    left = running();
  }
  return left;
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

/** The live processes born under the exited root `{ pid, started }`, with their trees, told apart from a later owner of its pid by creation time. */
export function holdersOf(list, root) {
  const reuser = list.find((p) => p.pid === root.pid && Date.parse(p.created) > root.started + CLOCK_SLACK_MS);
  const bornUnderRoot = (p) => p.ppid === root.pid && Date.parse(p.created) >= root.started - CLOCK_SLACK_MS && (!reuser || p.created < reuser.created);
  const held = new Map();
  for (const child of list.filter(bornUnderRoot)) for (const p of treeOf(list, child)) held.set(`${p.pid}@${p.created}`, p);
  return brief([...held.values()]);
}

/** The processes that may hold the output of the exited root: on Windows those born under it, elsewhere its process group while it has a member. */
export function findHolders(root, { take = snapshot, groupAlive = (pid) => alive(-pid) } = {}) {
  if (!onWindows) return groupAlive(root.pid) ? [{ pid: root.pid, group: true }] : [];
  return holdersOf(take(), root);
}

/** Ends the holders: on Windows each found again by pid and creation time with its tree, elsewhere their process group. */
export function endHolders(holders) {
  if (!onWindows) {
    for (const { pid } of holders) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {}
    }
    return;
  }
  try {
    endProcesses(holders);
  } catch {
    spawnSync('taskkill', ['/F', ...holders.flatMap(({ pid }) => ['/pid', String(pid)])], { stdio: 'ignore', windowsHide: true });
  }
}

export const holderAlive = (holder) => alive(holder.group ? -holder.pid : holder.pid);

/** Ends the holders and waits for them to go; the holders still running at the bound. */
export function endAndAwaitHolders(holders, { kill = endHolders, now = Date.now, sleep = realSleep, probe = holderAlive } = {}) {
  kill(holders);
  return pollUntilGone(() => holders.filter((holder) => probe(holder)), { now, sleep });
}
