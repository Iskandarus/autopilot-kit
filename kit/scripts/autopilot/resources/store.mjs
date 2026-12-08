// The files of the machine's shared resources: the state, changed only under a lock and replaced whole through a temp file, and the history, appended under the same lock.

import { randomBytes } from 'node:crypto';
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { alive as pidAlive } from '../process-tree/end.mjs';

export const STATE_FILE = 'resources-in-use.json';
export const HISTORY_FILE = 'resources-history.jsonl';
const LOCK_SUFFIX = '.lock';
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const LOCK_WAIT_MS = 75000;
const LOCK_STALE_MS = 10000;
const LIVE_LOCK_STALE_MS = 60000;
const NONCE = /^[0-9a-f]{16}$/;
const RETRY_MS = 3000;
const UNREADABLE_ATTEMPTS = 5;
const UNREADABLE_PAUSE_MS = 50;

export const resourcesDir = (env = process.env) => env.AUTOPILOT_RESOURCES_DIR || join(homedir(), '.claude');

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const jitter = () => 5 + Math.floor(Math.random() * 15);

/** Runs `action` again while the file system answers busy, up to a few seconds. */
function retried(action, codes = BUSY) {
  const deadline = Date.now() + RETRY_MS;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (!codes.includes(error.code) || Date.now() > deadline) throw error;
      pause(jitter());
    }
  }
}

const listeners = new Map();

/** Calls `listener` after every write of the state in `dir` by this process; returns the call that stops it. */
export function onWrite(dir, listener) {
  if (!listeners.has(dir)) listeners.set(dir, new Set());
  listeners.get(dir).add(listener);
  return () => listeners.get(dir)?.delete(listener);
}

/** Reads a lock or claim file: its identity and whether it is gone, or null when it does not exist. */
function inspectLock(file, now) {
  let text;
  let stats;
  try {
    text = readFileSync(file, 'utf8');
    stats = statSync(file);
  } catch {
    return null;
  }
  let owner = {};
  try {
    owner = JSON.parse(text) ?? {};
  } catch {}
  const age = now() - stats.mtimeMs;
  const gone = Number.isInteger(owner.pid) ? !pidAlive(owner.pid) || age > LIVE_LOCK_STALE_MS : age > LOCK_STALE_MS;
  const identity = NONCE.test(owner.nonce) ? owner.nonce : `${stats.ino}-${Math.round(stats.mtimeMs)}-${stats.size}`;
  return { identity, gone };
}

function createOwned(file, owner) {
  const fd = openSync(file, 'wx');
  try {
    writeSync(fd, JSON.stringify(owner));
  } finally {
    closeSync(fd);
  }
}

/** Removes the gone lock of `identity` when this taker wins its claim and the lock still has that identity; true when it was removed. */
function removeGoneLock(lock, identity, now) {
  const claims = [];
  for (;;) {
    const claim = `${lock}.${identity}.${claims.length}.claim`;
    try {
      createOwned(claim, { pid: process.pid });
      claims.push(claim);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST' || !inspectLock(claim, now)?.gone) return false;
      claims.push(claim);
    }
  }
  let removed = false;
  try {
    if (inspectLock(lock, now)?.identity === identity) {
      unlinkSync(lock);
      removed = true;
    }
  } catch {}
  for (const claim of removed ? claims : claims.slice(-1)) {
    try {
      unlinkSync(claim);
    } catch {}
  }
  return removed;
}

/** Takes the lock, waiting while another holds it; a gone owner's lock is removed by one taker only. */
export function takeLock(lock, { now = Date.now, wait = pause, onGone = () => {} } = {}) {
  const deadline = now() + LOCK_WAIT_MS;
  const nonce = randomBytes(8).toString('hex');
  for (;;) {
    try {
      createOwned(lock, { pid: process.pid, nonce });
      return nonce;
    } catch (error) {
      if (error.code !== 'EEXIST' && !BUSY.includes(error.code)) throw error;
    }
    const seen = inspectLock(lock, now);
    if (seen?.gone) {
      onGone();
      if (removeGoneLock(lock, seen.identity, now)) continue;
    }
    if (now() > deadline) throw new Error(`the lock ${lock} was still held after ${LOCK_WAIT_MS / 1000} s`);
    wait(jitter());
  }
}

function lockNonce(lock) {
  let text;
  try {
    text = readFileSync(lock, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    return JSON.parse(text)?.nonce;
  } catch {
    return undefined;
  }
}

export function dropLock(lock, nonce) {
  retried(() => {
    if (lockNonce(lock) !== nonce) return;
    try {
      unlinkSync(lock);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  });
}

function readText(file) {
  try {
    return retried(() => readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** The entries of the state, read again for a moment while a writer outside the lock leaves it empty or half written; an absent file is an empty state, one that stays unreadable is an error. */
function readEntries(file) {
  for (let attempt = 1; ; attempt += 1) {
    const text = readText(file);
    if (text === null) return [];
    try {
      if (text.trim() === '' && attempt < UNREADABLE_ATTEMPTS) throw new SyntaxError('empty');
      const entries = text.trim() === '' ? [] : JSON.parse(text);
      if (!Array.isArray(entries)) throw new Error(`${file} does not hold a JSON array`);
      return entries;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      if (attempt >= UNREADABLE_ATTEMPTS) throw new Error(`${file} is not JSON: ${error.message}`);
      pause(UNREADABLE_PAUSE_MS);
    }
  }
}

function writeEntries(file, entries) {
  const text = `${JSON.stringify(entries, null, 2)}\n`;
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, text);
    try {
      retried(() => renameSync(temp, file));
    } catch {
      retried(() => writeFileSync(file, text));
    }
  } finally {
    try {
      unlinkSync(temp);
    } catch {}
  }
}

/** The state and history files of `dir`. */
export function openStore(dir) {
  const stateFile = join(dir, STATE_FILE);
  const historyFile = join(dir, HISTORY_FILE);
  const lock = `${stateFile}${LOCK_SUFFIX}`;
  return {
    dir,
    stateFile,
    read: () => readEntries(stateFile),
    /** The lines of the history that parse, oldest first. */
    history() {
      const text = readText(historyFile) ?? '';
      return text.split(/\r?\n/).flatMap((row) => {
        try {
          return row.trim() ? [JSON.parse(row)] : [];
        } catch {
          return [];
        }
      });
    },
    /** Calls `change(entries)` under the lock; when it returns `{ entries, lines }`, writes the entries whole and appends the history lines. */
    update(change) {
      mkdirSync(dir, { recursive: true });
      const nonce = takeLock(lock);
      let result;
      try {
        result = change(readEntries(stateFile));
        if (result?.entries) writeEntries(stateFile, result.entries);
        if (result?.lines?.length) retried(() => appendFileSync(historyFile, result.lines.map((line) => `${JSON.stringify(line)}\n`).join('')));
      } finally {
        dropLock(lock, nonce);
      }
      if (result?.entries) for (const listener of [...(listeners.get(dir) ?? [])]) listener();
      return result;
    },
  };
}
