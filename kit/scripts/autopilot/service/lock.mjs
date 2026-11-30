// Who acts on the owner's events, the relay or an editor chat run, never both: a lock in .autopilot/ names the holder, its pid and when it was taken.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const LOCK_FILE = 'lock.json';
export const RELAY = 'relay';
export const CHAT = 'chat';
export const CHAT_LOCK_MINUTES = 120;

const lockPath = (stateDir) => join(stateDir, LOCK_FILE);

export function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function readLock(stateDir) {
  try {
    return JSON.parse(readFileSync(lockPath(stateDir), 'utf8'));
  } catch {
    return null;
  }
}

export function lockHeld(lock, now = Date.now()) {
  if (!lock) return false;
  if (lock.holder === RELAY) return Number.isInteger(lock.pid) && processAlive(lock.pid);
  return now - Date.parse(lock.at) < CHAT_LOCK_MINUTES * 60 * 1000;
}

function write(stateDir, holder, pid, now) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(lockPath(stateDir), JSON.stringify({ holder, pid, at: new Date(now).toISOString() }));
}

export function takeLock(stateDir, holder, { pid = process.pid, now = Date.now() } = {}) {
  const lock = readLock(stateDir);
  const other = lock && (lock.holder !== holder || (holder === RELAY && lock.pid !== pid));
  if (other && lockHeld(lock, now)) return { ok: false, lock };
  write(stateDir, holder, pid, now);
  return { ok: true };
}

export function renewChatLock(stateDir, now = Date.now()) {
  const lock = readLock(stateDir);
  if (lock?.holder === RELAY && lockHeld(lock, now)) return { ok: false, lock };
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
export function relayTookOver({ relay, stateDir }) {
  if (relay) return null;
  const held = renewChatLock(stateDir);
  if (held.ok) return null;
  return { ok: false, stop: 'now', reason: `Stopped: ${lockText(held.lock)}, so this chat acts on nothing more. Let the relay run, or stop it before running the autopilot in the editor chat again.` };
}
