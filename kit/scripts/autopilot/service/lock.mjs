// Who acts on the owner's events, the relay or an editor chat run, never both: a lock in .autopilot/ names the holder, its pid and when it was taken.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { snapshot } from '../relay/window/processes.mjs';

export const LOCK_FILE = 'lock.json';
export const RELAY = 'relay';
export const CHAT = 'chat';
export const CHAT_LOCK_MINUTES = 120;
const PROCESS_LIST_LIMIT_MS = 30000;
const CREATED_SLACK_MS = 5000;
const FULL_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;

const lockPath = (stateDir) => join(stateDir, LOCK_FILE);

function probe(pid) {
  try {
    process.kill(pid, 0);
    return 'alive';
  } catch (error) {
    return error.code === 'EPERM' ? 'denied' : 'gone';
  }
}

export const processAlive = (pid) => probe(pid) !== 'gone';

export function readLock(stateDir) {
  try {
    return JSON.parse(readFileSync(lockPath(stateDir), 'utf8'));
  } catch {
    return null;
  }
}

/** True only when the process list shows the pid with a process created after the lock was taken; every doubt is false. */
function pidReused({ pid, at }, take) {
  if (!FULL_TIME.test(at) || Number.isNaN(Date.parse(at))) return false;
  try {
    const owner = take({ timeoutMs: PROCESS_LIST_LIMIT_MS }).find((p) => p.pid === pid);
    return Date.parse(owner?.created) > Date.parse(at) + CREATED_SLACK_MS;
  } catch {
    return false;
  }
}

function relayHolds(lock, take) {
  const state = Number.isInteger(lock.pid) ? probe(lock.pid) : 'gone';
  return state === 'denied' || (state === 'alive' && !pidReused(lock, take));
}

export function lockHeld(lock, now = Date.now(), { take = snapshot } = {}) {
  if (!lock) return false;
  if (lock.holder === RELAY) return relayHolds(lock, take);
  return now - Date.parse(lock.at) < CHAT_LOCK_MINUTES * 60 * 1000;
}

function write(stateDir, holder, pid, now) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(lockPath(stateDir), JSON.stringify({ holder, pid, at: new Date(now).toISOString() }));
}

const sameLock = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The lock as it stands once judged: one found free is read again, because another run may have taken it while the process list was read. */
function judgedLock(stateDir, inTheWay, now, take) {
  let lock = readLock(stateDir);
  while (inTheWay(lock)) {
    if (lockHeld(lock, now, { take })) return { lock, held: true };
    const current = readLock(stateDir);
    if (sameLock(current, lock)) break;
    lock = current;
  }
  return { lock, held: false };
}

/** `born` is when the process of the holder was created; the lock is never dated before it. */
export function takeLock(stateDir, holder, { pid = process.pid, now = Date.now(), born = now, take } = {}) {
  const ofAnother = (lock) => lock && (lock.holder !== holder || (holder === RELAY && lock.pid !== pid));
  const { lock, held } = judgedLock(stateDir, ofAnother, now, take);
  if (held) return { ok: false, lock };
  write(stateDir, holder, pid, Math.max(now, born));
  return { ok: true };
}

/** The lock that holds now, whoever has it, or null. */
export function heldLock(stateDir, now = Date.now(), { take } = {}) {
  const { lock, held } = judgedLock(stateDir, Boolean, now, take);
  return held ? lock : null;
}

export function renewChatLock(stateDir, now = Date.now(), { take } = {}) {
  const { lock, held } = judgedLock(stateDir, (found) => found?.holder === RELAY, now, take);
  if (held) return { ok: false, lock };
  write(stateDir, CHAT, lock?.holder === CHAT ? lock.pid : process.pid, now);
  return { ok: true };
}

export function releaseLock(stateDir, holder, pid = process.pid) {
  const lock = readLock(stateDir);
  if (lock?.holder === holder && lock.pid === pid) rmSync(lockPath(stateDir), { force: true });
}

export function releaseChatLock(stateDir) {
  if (readLock(stateDir)?.holder !== CHAT) return false;
  rmSync(lockPath(stateDir), { force: true });
  return true;
}

function chatLockText(lock, now) {
  const age = Math.max(0, Math.floor((now - Date.parse(lock.at)) / 60000));
  const lapse = new Date(Date.parse(lock.at) + CHAT_LOCK_MINUTES * 60000).toISOString();
  return `the editor chat holds the autopilot lock (pid ${lock.pid}, since ${lock.at}, ${age} min old, lapses ${lapse})`;
}

export const lockText = (lock, now = Date.now()) => (lock.holder === RELAY ? `the relay holds the autopilot lock (pid ${lock.pid}, since ${lock.at})` : chatLockText(lock, now));

/** Null while this run may act on the owner's events; a stop now when an editor chat run lost its lock to the relay. */
export function relayTookOver({ relay, stateDir, processes }) {
  if (relay) return null;
  const held = renewChatLock(stateDir, Date.now(), { take: processes?.take });
  if (held.ok) return null;
  return { ok: false, stop: 'now', reason: `Stopped: ${lockText(held.lock)}, so this chat acts on nothing more. Let the relay run, or stop it before running the autopilot in the editor chat again.` };
}
